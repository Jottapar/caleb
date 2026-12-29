from collections import defaultdict
from datetime import date
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.core.database import save_or_raise
from app.core.dates import today_in_colombia
from uuid import uuid4

from app.core.errors import BusinessError, NotFoundError
from app.core.validators import validate_no_thousands_separator
from app.core.images import (
    MAX_FILE_SIZE,
    company_folder,
    delete_unused_file,
    prepare_image,
)
from app.core.storage import Storage
from app.modules.companies.models import Company
from app.core.logger import logger
from app.core.mixins import utc_now
from app.modules.expense_types.models import ExpenseType
from app.modules.expenses.models import Expense, ExpensePayment
from app.modules.expenses.schemas import (
    ExpenseCreate,
    ExpensePayableRead,
    ExpensePaymentCreate,
    ExpensePaymentRead,
    ExpenseRead,
    ExpenseUpdate,
)
from app.modules.third_parties.models import ThirdParty, ThirdPartyBankAccount
from app.modules.banks.service import is_active_bank
from app.modules.third_parties.service import (
    active_third_parties,
    is_third_party_account,
    third_party_account,
)

# Largos de las columnas `gastos.numero_documento` y `gastos.descripcion`: si uno cambia, el otro tambien.
MAX_NUMBER_LENGTH = 30
MAX_DESCRIPTION_LENGTH = 255
# Valores validos de `gastos.condicion` (sin enum: los valida el backend)
VALID_CONDITIONS = {"contado", "credito"}
# El documento (historia 10f): las fotos se achican a 1600 px para que la factura se pueda leer
DOCUMENT_MAX_SIDE = 1600
DOCUMENT_TYPE_MESSAGE = "El documento debe ser JPG, PNG, WebP o PDF"
# Todo PDF empieza con esta firma: asi se reconoce por su contenido, no por su nombre
PDF_SIGNATURE = b"%PDF-"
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
    """Un acreedor no repite numero de factura; dos acreedores distintos si pueden."""
    if _number_taken(session, empresa_id, tercero_id, numero_documento):
        raise _repeated_number(numero_documento)


def _number_taken(
    session: Session, empresa_id: int, tercero_id: int, numero_documento: str
) -> bool:
    """¿El acreedor ya tiene un gasto con ese numero? Sin distinguir mayusculas: "FE-100" y
    "fe-100" son la misma factura. Cuenta los eliminados."""
    repetido = session.exec(
        select(Expense.id).where(
            Expense.empresa_id == empresa_id,
            Expense.tercero_id == tercero_id,
            func.lower(Expense.numero_documento) == numero_documento.lower(),
        )
    ).first()
    return repetido is not None


def _repeated_number(numero_documento: str) -> BusinessError:
    """El error de un numero repetido: el mismo si lo encuentra la busqueda o si lo frena la base."""
    return BusinessError(f"Ya registraste la factura {numero_documento} de este acreedor")


def _save(session: Session, expense: Expense) -> None:
    """Manda el gasto a la base (`flush`); si la base frena su numero, el mismo mensaje de la
    busqueda. Quien llama confirma despues."""
    save_or_raise(
        session,
        "uq_gastos_empresa_tercero_numero",
        _repeated_number(expense.numero_documento),
        commit=False,
    )


def _validate_description(descripcion: str) -> None:
    """La descripcion ya sin espacios a los lados: obligatoria y de hasta 255 caracteres."""
    if not descripcion:
        raise BusinessError("La descripcion del gasto es obligatoria")
    if len(descripcion) > MAX_DESCRIPTION_LENGTH:
        raise BusinessError(
            f"La descripcion del gasto no puede tener mas de {MAX_DESCRIPTION_LENGTH} caracteres"
        )


def _validate_amount_and_date(monto: Decimal, fecha: date) -> None:
    if monto <= 0:
        raise BusinessError("El monto del gasto debe ser mayor que 0")
    if fecha > today_in_colombia():
        raise BusinessError("La fecha del gasto no puede ser posterior a hoy")


def active_expenses():
    """El `select` de los gastos que NO estan eliminados. Es el unico filtro de borrado logico de
    los gastos: la lista parte de aqui. La validacion del numero de factura no lo usa: el numero
    de un gasto eliminado sigue ocupado, como en compras."""
    return select(Expense).where(Expense.deleted_at.is_(None))


def _read_many(
    session: Session, expenses: list[Expense], acreedores: dict[int, ThirdParty] | None = None
) -> list[ExpenseRead]:
    """Arma la respuesta de varios gastos con dos consultas fijas, no dos por gasto: los tipos y
    los acreedores de todos se leen de una vez con `IN (...)`. Si quien llama ya leyo los
    acreedores ({id: acreedor}), los pasa y no se vuelven a consultar."""
    if not expenses:
        return []
    tipos = {
        tipo.id: tipo.nombre
        for tipo in session.exec(
            select(ExpenseType).where(ExpenseType.id.in_({e.tipo_gasto_id for e in expenses}))
        ).all()
    }
    # Sin el filtro de eliminados: un gasto viejo conserva el nombre de su acreedor (historia 2o)
    if acreedores is None:
        acreedores = {
            tercero.id: tercero
            for tercero in session.exec(
                select(ThirdParty).where(ThirdParty.id.in_({e.tercero_id for e in expenses}))
            ).all()
        }
    return [
        ExpenseRead.model_validate(
            expense,
            update={
                "tipo_gasto_nombre": tipos[expense.tipo_gasto_id],
                "tercero_nombre": acreedores[expense.tercero_id].nombre,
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


def _payments_with_remaining(
    expense: Expense, activos: list[ExpensePayment]
) -> list[ExpensePaymentRead]:
    """Cada abono activo con lo que faltaba por pagar justo despues de el (historia 9m). Copia del
    de compras, sin una funcion comun."""
    falta = expense.monto
    pagos = []
    for pago in activos:
        falta -= pago.monto
        pagos.append(
            ExpensePaymentRead(
                id=pago.id,
                fecha=pago.fecha,
                monto=pago.monto,
                falta=falta,
                medio=pago.medio,
                numero_cuenta=pago.numero_cuenta,
                referencia=pago.referencia,
            )
        )
    return pagos


def _read_payable(session: Session, expenses: list[Expense]) -> list[ExpensePayableRead]:
    """Arma la respuesta de varios gastos a credito con lo pagado y la deuda (historia 9i). Lo
    pagado de todos se suma en una sola consulta, no en una por gasto."""
    if not expenses:
        return []
    # Los pagos activos de todos los gastos en una sola consulta, del mas viejo al mas nuevo: por
    # fecha y, con la misma fecha, en el orden en que se registraron (historia 9m). Un pago anulado
    # no cuenta para la deuda ni sale en el resumen
    pagos_por_gasto: dict[int, list[ExpensePayment]] = defaultdict(list)
    for pago in session.exec(
        select(ExpensePayment)
        .where(
            ExpensePayment.gasto_id.in_([e.id for e in expenses]),
            ExpensePayment.estado == "activo",
        )
        .order_by(ExpensePayment.fecha, ExpensePayment.id)
    ).all():
        pagos_por_gasto[pago.gasto_id].append(pago)
    # Los acreedores con su cuenta y el banco de la cuenta, para todos en dos consultas (historia
    # 9j). Sin el filtro de eliminados, como el nombre del acreedor
    acreedores = {
        acreedor.id: acreedor
        for acreedor in session.exec(
            select(ThirdParty)
            .where(ThirdParty.id.in_({e.tercero_id for e in expenses}))
            .options(
                selectinload(ThirdParty.cuentas_bancarias).selectinload(
                    ThirdPartyBankAccount.banco
                )
            )
        ).all()
    }
    hoy = today_in_colombia()
    respuestas = []
    # _read_many devuelve los gastos en el mismo orden en que llegan
    for expense, gasto in zip(expenses, _read_many(session, expenses, acreedores)):
        activos = pagos_por_gasto[expense.id]
        # Empieza en 0.00 (no en 0) para que, sin pagos, la API devuelva "0.00" como cualquier monto
        pagado = sum((pago.monto for pago in activos), Decimal("0.00"))
        saldo = gasto.monto - pagado
        respuestas.append(
            ExpensePayableRead(
                **gasto.model_dump(),
                pagado=pagado,
                saldo=saldo,
                # Vencido (historia 9k): todavia debe y su vencimiento es anterior a hoy en Colombia.
                # El que vence hoy no esta vencido. Aqui solo llegan gastos a credito no eliminados.
                # Copia del de compras (9g); se calcula, no se guarda
                vencido=saldo > 0 and expense.fecha_vencimiento < hoy,
                created_at=expense.created_at,
                acreedor_cuenta=third_party_account(acreedores[expense.tercero_id]),
                pagos=_payments_with_remaining(expense, activos),
            )
        )
    return respuestas


def list_accounts_payable(session: Session, empresa_id: int) -> list[ExpensePayableRead]:
    """Los gastos a credito de la empresa, para «Cuentas por pagar» (historia 9i), cada uno con lo
    pagado y la deuda."""
    expenses = session.exec(
        active_expenses()
        .where(Expense.empresa_id == empresa_id, Expense.condicion == "credito")
        # La fecha mas reciente primero; con la misma fecha, el ultimo registrado
        .order_by(Expense.fecha.desc(), Expense.id.desc())
    ).all()
    return _read_payable(session, list(expenses))


# Las mismas reglas del abono a proveedores (9b y 9f), copiadas sin una funcion comun (historia 9j)
MAX_PAYMENT_NOTE_LENGTH = 255
MAX_PAYMENT_REFERENCE_LENGTH = 100
CASH = "Efectivo"


def _paid(session: Session, expense: Expense) -> Decimal:
    """Lo pagado de un gasto: la suma de sus pagos activos. Sin pagos, 0.00."""
    pagado = session.exec(
        select(func.sum(ExpensePayment.monto)).where(
            ExpensePayment.gasto_id == expense.id, ExpensePayment.estado == "activo"
        )
    ).one()
    return pagado or Decimal("0.00")


def register_payment(
    session: Session, expense_id: int, empresa_id: int, data: ExpensePaymentCreate
) -> ExpensePayableRead:
    """Registra un abono a un gasto a credito (historia 9j), con la fecha de hoy en Colombia."""
    logger.debug(f"Abonando al gasto {expense_id}")
    # Bloqueado: si llegan dos abonos a la vez, el segundo espera y valida contra lo que dejo el
    # primero, en vez de pasar los dos la validacion de la deuda
    expense = _get_expense(session, expense_id, empresa_id, lock=True)
    # Uno de contado nace pagado: no se le abona
    if expense.condicion != "credito":
        raise BusinessError("Solo se puede abonar a un gasto a credito")
    if data.monto <= 0:
        raise BusinessError("El abono debe ser mayor que 0")
    validate_no_thousands_separator(data.monto)
    # Un gasto ya pagado tiene deuda 0: cualquier abono se rechaza aqui
    if data.monto > expense.monto - _paid(session, expense):
        raise BusinessError("El abono no puede ser mayor que la deuda del gasto")
    if len(data.nota) > MAX_PAYMENT_NOTE_LENGTH:
        raise BusinessError(f"La nota no puede tener mas de {MAX_PAYMENT_NOTE_LENGTH} caracteres")
    if not data.medio:
        raise BusinessError("El medio de pago es obligatorio")
    if data.numero_cuenta:
        # La cuenta registrada del acreedor vale aunque su banco ya este inactivo en el catalogo.
        # `session.get` lee al acreedor sin el filtro de eliminados, como el resto del gasto
        acreedor = session.get(ThirdParty, expense.tercero_id)
        if not is_third_party_account(acreedor, data.medio, data.numero_cuenta):
            raise BusinessError("La cuenta no es la del acreedor")
    elif data.medio != CASH and not is_active_bank(session, data.medio):
        raise BusinessError("Medio de pago invalido")
    if len(data.referencia) > MAX_PAYMENT_REFERENCE_LENGTH:
        raise BusinessError(
            f"La referencia no puede tener mas de {MAX_PAYMENT_REFERENCE_LENGTH} caracteres"
        )
    session.add(
        ExpensePayment(
            empresa_id=empresa_id,
            gasto_id=expense.id,
            monto=data.monto,
            fecha=today_in_colombia(),
            nota=data.nota,
            medio=data.medio,
            numero_cuenta=data.numero_cuenta,
            referencia=data.referencia,
        )
    )
    session.commit()
    session.refresh(expense)
    logger.info(f"Abono registrado | gasto={expense.id}")
    return _read_payable(session, [expense])[0]


def cancel_payment(
    session: Session, expense_id: int, payment_id: int, empresa_id: int
) -> ExpensePayableRead:
    """Quita un abono de un gasto (historia 9o): lo anula, no lo borra. Quien lo anulo queda en su
    `updated_by_id`, que llena la auditoria. Copia del de compras, sin una funcion comun."""
    logger.debug(f"Quitando el abono {payment_id} del gasto {expense_id}")
    # Bloqueado, como al abonar: un abono y su anulacion no se cruzan
    expense = _get_expense(session, expense_id, empresa_id, lock=True)
    # Uno de contado no tiene abonos: su unico pago es el de contado
    if expense.condicion != "credito":
        raise BusinessError("Solo se puede quitar un abono de un gasto a credito")
    pago = session.exec(
        select(ExpensePayment).where(
            ExpensePayment.id == payment_id, ExpensePayment.gasto_id == expense.id
        )
    ).first()
    if not pago:
        raise NotFoundError("Abono", payment_id)
    if pago.estado != "activo":
        raise BusinessError("Este abono ya fue quitado")
    pago.estado = "anulado"
    session.add(pago)
    session.commit()
    session.refresh(expense)
    logger.info(f"Abono anulado | id={payment_id} gasto={expense.id}")
    return _read_payable(session, [expense])[0]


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
    _validate_description(descripcion)
    _validate_amount_and_date(data.monto, data.fecha)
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
    _save(session, expense)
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


def _get_expense(session: Session, expense_id: int, empresa_id: int, lock: bool = False) -> Expense:
    """Un gasto vivo de la empresa. Si no existe, es de otra empresa o esta eliminado: 404.

    Con `lock`, su fila queda bloqueada hasta el commit: otra peticion que lo pida bloqueado espera
    a que esta termine (historia 9j: dos abonos a la vez)."""
    query = active_expenses().where(Expense.id == expense_id, Expense.empresa_id == empresa_id)
    if lock:
        query = query.with_for_update()
    expense = session.exec(query).first()
    if not expense:
        raise NotFoundError("Gasto", expense_id)
    return expense


def update_expense(
    session: Session, expense_id: int, empresa_id: int, data: ExpenseUpdate
) -> ExpenseRead:
    """Corrige un gasto (historia 10c): solo cambia lo que llega en `data`."""
    logger.debug(f"Editando gasto {expense_id}")
    # Bloqueado (historia 9n): si llega un abono a la vez, uno espera al otro, y la edicion no
    # cambia el monto de un gasto que acaba de recibir un abono
    expense = _get_expense(session, expense_id, empresa_id, lock=True)
    # Un campo que no llega, o que llega en null, no cambia
    cambios = data.model_dump(exclude_unset=True, exclude_none=True)
    # Con abonos (historia 9n), el monto no cambia: es el total contra el que se pago. En un gasto a
    # credito todo pago activo es un abono; el pago de contado no cuenta. El mismo valor no es un
    # cambio: el formulario lo manda siempre
    con_abonos = expense.condicion == "credito" and _paid(session, expense) > 0
    if con_abonos and cambios.get("monto", expense.monto) != expense.monto:
        raise BusinessError("No se puede cambiar el monto de un gasto con abonos")
    # Ni el acreedor: es a quien se le pago
    if con_abonos and cambios.get("tercero_id", expense.tercero_id) != expense.tercero_id:
        raise BusinessError("No se puede cambiar el acreedor de un gasto con abonos")
    if "descripcion" in cambios:
        cambios["descripcion"] = cambios["descripcion"].strip()
        _validate_description(cambios["descripcion"])
    # Se validan el monto y la fecha con que quedaria el gasto, hayan llegado o no
    monto = cambios.get("monto", expense.monto)
    fecha = cambios.get("fecha", expense.fecha)
    _validate_amount_and_date(monto, fecha)
    if expense.condicion == "credito":
        # Con la fecha y el vencimiento con que quedaria, cambie uno o los dos (regla de registrar)
        vencimiento = cambios.get("fecha_vencimiento", expense.fecha_vencimiento)
        if vencimiento < fecha:
            raise BusinessError("La fecha de vencimiento no puede ser anterior a la fecha del gasto")
    else:
        # De contado no se corrige el vencimiento: sigue a la fecha (se pone abajo)
        cambios.pop("fecha_vencimiento", None)
    if "tipo_gasto_id" in cambios:
        _validate_expense_type(session, cambios["tipo_gasto_id"], empresa_id)
    # El acreedor solo se valida si cambia: si el actual se desactivo despues, el gasto se edita
    # igual sin cambiarlo (como en compras)
    if cambios.get("tercero_id", expense.tercero_id) != expense.tercero_id:
        _validate_creditor(session, cambios["tercero_id"], empresa_id)
        _validate_number_not_repeated(
            session, empresa_id, cambios["tercero_id"], expense.numero_documento
        )
    expense.sqlmodel_update(cambios)
    # Se manda aqui, antes de buscar el pago: esa consulta mandaria el gasto a la base por su
    # cuenta (autoflush), y un numero repetido se rechazaria fuera de `_save`, sin su mensaje
    session.add(expense)
    _save(session, expense)
    if expense.condicion == "contado":
        # De contado vence el mismo dia de la factura, y su pago la sigue para que siga pagado:
        # se corrige el mismo pago, no se anula ni se crea otro
        expense.fecha_vencimiento = fecha
        pago = session.exec(
            select(ExpensePayment).where(
                ExpensePayment.gasto_id == expense.id, ExpensePayment.estado == "activo"
            )
        ).one()
        pago.monto = monto
        pago.fecha = fecha
        session.add(pago)
    session.add(expense)
    session.commit()
    session.refresh(expense)
    logger.info(f"Gasto editado | id={expense.id}")
    return _read_many(session, [expense])[0]


def delete_expense(session: Session, expense_id: int, empresa_id: int) -> None:
    """Elimina un gasto (historia 10d): borrado logico que lo oculta de la lista. El autor lo
    llena la auditoria. Su pago de contado pasa a `anulado` (no se borra), para que no cuente como
    plata que salio. El documento se queda en el almacen, como el resto del historial."""
    # Bloqueado: si llega un abono a la vez, uno espera al otro y la eliminacion ve el abono que
    # entro, para anularlo tambien (code review del modulo Cuentas por pagar)
    expense = _get_expense(session, expense_id, empresa_id, lock=True)
    pagos = session.exec(
        select(ExpensePayment).where(
            ExpensePayment.gasto_id == expense.id, ExpensePayment.estado == "activo"
        )
    ).all()
    for pago in pagos:
        pago.estado = "anulado"
        session.add(pago)
    expense.deleted_at = utc_now()
    session.add(expense)
    session.commit()
    logger.info(f"Gasto eliminado | id={expense.id}")


def _prepare_document(contenido: bytes, content_type: str) -> tuple[bytes, str, str]:
    """Valida el documento y lo deja listo para guardar: los bytes, la extension y el tipo.

    Un PDF se guarda tal cual. Una imagen pasa por la misma validacion del logo y los productos
    (formato real, pixeles), pero achicada a 1600 px en vez de 512, y sin recorte.
    """
    if len(contenido) > MAX_FILE_SIZE:
        raise BusinessError("El documento no puede pesar mas de 5 MB")
    if contenido.startswith(PDF_SIGNATURE):
        return contenido, "pdf", "application/pdf"
    return prepare_image(
        contenido, content_type, "El documento", DOCUMENT_TYPE_MESSAGE, DOCUMENT_MAX_SIDE
    )


def save_document(
    session: Session,
    storage: Storage,
    expense_id: int,
    empresa_id: int,
    contenido: bytes,
    content_type: str,
) -> None:
    """Guarda el documento del gasto en la carpeta `gastos/` de su empresa y anota su ruta.

    Si ya tenia uno, lo reemplaza y borra el anterior, como la imagen de productos.
    """
    expense = _get_expense(session, expense_id, empresa_id)
    documento, extension, tipo = _prepare_document(contenido, content_type)
    empresa = session.get(Company, empresa_id)
    # El id dice de que gasto es con solo mirar el bucket; el uuid da una ruta nueva en cada subida
    ruta = f"{company_folder(empresa.nombre, empresa_id)}/gastos/{expense.id}-{uuid4().hex}.{extension}"
    storage.save(ruta, documento, tipo)
    ruta_anterior = expense.adjunto_ruta
    expense.adjunto_ruta = ruta
    session.add(expense)
    session.commit()
    # El anterior se borra al final: si algo fallara antes, el gasto no se queda sin documento
    if ruta_anterior:
        delete_unused_file(storage, ruta_anterior)
    logger.info(f"Documento del gasto guardado | id={expense.id}")


def remove_document(session: Session, storage: Storage, expense_id: int, empresa_id: int) -> None:
    """Deja el gasto sin documento (`adjunto_ruta` = '') y borra el archivo del almacen.

    Si no tiene documento, no hace nada. El archivo se borra despues de guardar: si el almacen no
    responde, el gasto ya quedo sin documento y el archivo queda huerfano (ver delete_unused_file).
    """
    expense = _get_expense(session, expense_id, empresa_id)
    ruta = expense.adjunto_ruta
    if not ruta:
        return
    expense.adjunto_ruta = ""
    session.add(expense)
    session.commit()
    delete_unused_file(storage, ruta)
    logger.info(f"Documento del gasto quitado | id={expense.id}")


# La extension con que se guardo -> el tipo con que se entrega
DOCUMENT_CONTENT_TYPES = {
    "pdf": "application/pdf",
    "png": "image/png",
    "jpg": "image/jpeg",
    "webp": "image/webp",
}


def read_document(
    session: Session, storage: Storage, expense_id: int, empresa_id: int
) -> tuple[bytes, str]:
    """El documento del gasto: sus bytes y su tipo (`application/pdf`...). 404 si no tiene."""
    expense = _get_expense(session, expense_id, empresa_id)
    contenido = storage.read(expense.adjunto_ruta) if expense.adjunto_ruta else None
    if contenido is None:
        raise NotFoundError("Documento")
    return contenido, DOCUMENT_CONTENT_TYPES[expense.adjunto_ruta.rsplit(".", 1)[1]]
