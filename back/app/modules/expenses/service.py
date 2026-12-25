from datetime import date

from sqlalchemy import func
from sqlmodel import Session, select

from app.core.dates import today_in_colombia
from app.core.errors import BusinessError, NotFoundError
from app.core.logger import logger
from app.modules.expense_types.models import ExpenseType
from app.modules.expenses.models import Expense, ExpensePayment
from app.modules.expenses.schemas import ExpenseCreate, ExpenseRead
from app.modules.third_parties.models import ThirdParty
from app.modules.third_parties.service import active_third_parties

# Largos de las columnas `gastos.numero_documento` y `gastos.descripcion`: si uno cambia, el otro tambien.
MAX_NUMBER_LENGTH = 30
MAX_DESCRIPTION_LENGTH = 255
# Valores validos de `gastos.condicion` (sin enum: los valida el backend)
VALID_CONDITIONS = {"contado", "credito"}
# El pago de contado no pide medio de pago, igual que el de una compra de contado
SIN_REGISTRAR = "Sin registrar"


def _validate_creditor(session: Session, tercero_id: int, empresa_id: int) -> None:
    # active_third_parties(): un acreedor eliminado se trata como inexistente en un gasto nuevo
    tercero = session.exec(
        active_third_parties().where(
            ThirdParty.id == tercero_id, ThirdParty.empresa_id == empresa_id
        )
    ).first()
    if not tercero:
        raise NotFoundError("Acreedor", tercero_id)
    if tercero.tipo != "acreedor":
        raise BusinessError("El tercero del gasto debe ser un acreedor")
    if not tercero.activo:
        raise BusinessError(f"El acreedor {tercero.nombre} esta inactivo")


def _validate_condition(condicion: str, fecha_vencimiento: date | None, fecha_gasto: date) -> None:
    """Contado o credito, y a credito un vencimiento obligatorio que no sea anterior a la fecha del
    gasto (puede ser una fecha ya pasada: el gasto nace vencido). Copiada de la compra (10e)."""
    if condicion not in VALID_CONDITIONS:
        raise BusinessError(f"Condicion invalida: {condicion}")
    if condicion == "credito" and fecha_vencimiento is None:
        raise BusinessError("La fecha de vencimiento es obligatoria en un gasto a credito")
    if condicion == "credito" and fecha_vencimiento < fecha_gasto:
        raise BusinessError("La fecha de vencimiento no puede ser anterior a la fecha del gasto")


def _validate_expense_type(session: Session, tipo_gasto_id: int, empresa_id: int) -> None:
    tipo = session.get(ExpenseType, tipo_gasto_id)
    if not tipo or tipo.empresa_id != empresa_id:
        raise NotFoundError("Tipo de gasto", tipo_gasto_id)


def _validate_number_not_repeated(
    session: Session, empresa_id: int, tercero_id: int, numero_documento: str
) -> None:
    """Un acreedor no repite numero de factura; dos acreedores distintos si pueden. Se compara
    sin distinguir mayusculas: "FE-100" y "fe-100" son la misma factura."""
    repetido = session.exec(
        select(Expense.id).where(
            Expense.empresa_id == empresa_id,
            Expense.tercero_id == tercero_id,
            func.lower(Expense.numero_documento) == numero_documento.lower(),
        )
    ).first()
    if repetido:
        raise BusinessError(f"Ya registraste la factura {numero_documento} de este acreedor")


def active_expenses():
    """El `select` de los gastos que NO estan eliminados. Es el unico filtro de borrado logico de
    los gastos: la lista parte de aqui. La validacion del numero de factura no lo usa: el numero
    de un gasto eliminado sigue ocupado, como en compras."""
    return select(Expense).where(Expense.deleted_at.is_(None))


def _read_many(session: Session, expenses: list[Expense]) -> list[ExpenseRead]:
    """Arma la respuesta de varios gastos con dos consultas fijas, no dos por gasto: los tipos y
    los acreedores de todos se leen de una vez con `IN (...)`."""
    if not expenses:
        return []
    tipos = {
        tipo.id: tipo.nombre
        for tipo in session.exec(
            select(ExpenseType).where(ExpenseType.id.in_({e.tipo_gasto_id for e in expenses}))
        ).all()
    }
    # Sin el filtro de eliminados: un gasto viejo conserva el nombre de su acreedor (historia 2o)
    acreedores = {
        tercero.id: tercero.nombre
        for tercero in session.exec(
            select(ThirdParty).where(ThirdParty.id.in_({e.tercero_id for e in expenses}))
        ).all()
    }
    return [
        ExpenseRead.model_validate(
            expense,
            update={
                "tipo_gasto_nombre": tipos[expense.tipo_gasto_id],
                "tercero_nombre": acreedores[expense.tercero_id],
            },
        )
        for expense in expenses
    ]


def list_expenses(session: Session, empresa_id: int) -> list[ExpenseRead]:
    # La fecha mas reciente primero; con la misma fecha, el ultimo registrado (historia 10b)
    expenses = session.exec(
        active_expenses()
        .where(Expense.empresa_id == empresa_id)
        .order_by(Expense.fecha.desc(), Expense.id.desc())
    ).all()
    return _read_many(session, list(expenses))


def create_expense(session: Session, empresa_id: int, data: ExpenseCreate) -> ExpenseRead:
    logger.debug(f"Creando gasto {data.numero_documento}")
    numero_documento = data.numero_documento.strip()
    descripcion = data.descripcion.strip()
    if not numero_documento:
        raise BusinessError("El numero de factura es obligatorio")
    if len(numero_documento) > MAX_NUMBER_LENGTH:
        raise BusinessError(
            f"El numero de factura no puede tener mas de {MAX_NUMBER_LENGTH} caracteres"
        )
    if not descripcion:
        raise BusinessError("La descripcion del gasto es obligatoria")
    if len(descripcion) > MAX_DESCRIPTION_LENGTH:
        raise BusinessError(
            f"La descripcion del gasto no puede tener mas de {MAX_DESCRIPTION_LENGTH} caracteres"
        )
    if data.monto <= 0:
        raise BusinessError("El monto del gasto debe ser mayor que 0")
    if data.fecha > today_in_colombia():
        raise BusinessError("La fecha del gasto no puede ser posterior a hoy")
    _validate_condition(data.condicion, data.fecha_vencimiento, data.fecha)
    _validate_expense_type(session, data.tipo_gasto_id, empresa_id)
    _validate_creditor(session, data.tercero_id, empresa_id)
    _validate_number_not_repeated(session, empresa_id, data.tercero_id, numero_documento)

    expense = Expense(
        empresa_id=empresa_id,
        tipo_gasto_id=data.tipo_gasto_id,
        tercero_id=data.tercero_id,
        numero_documento=numero_documento,
        descripcion=descripcion,
        monto=data.monto,
        fecha=data.fecha,
        condicion=data.condicion,
        # De contado vence el mismo dia de la factura; a credito, la fecha que se escribio
        fecha_vencimiento=data.fecha_vencimiento if data.condicion == "credito" else data.fecha,
    )
    session.add(expense)
    session.flush()
    if data.condicion == "contado":
        # Nace pagado: sin este pago, la deuda y el flujo de caja lo verian pendiente.
        # A credito no hay pago: queda debiendo el monto completo.
        session.add(
            ExpensePayment(
                empresa_id=empresa_id,
                gasto_id=expense.id,
                monto=expense.monto,
                fecha=expense.fecha,
                nota="Pago de contado",
                medio=SIN_REGISTRAR,
            )
        )
    session.commit()
    session.refresh(expense)
    logger.info(f"Gasto creado | id={expense.id}")
    return _read_many(session, [expense])[0]
