from sqlalchemy import func
from sqlmodel import Session, select

from app.core.errors import AlreadyExistsError, BusinessError, NotFoundError
from app.core.logger import logger
from app.modules.expense_types.models import ExpenseType
from app.modules.expense_types.schemas import ExpenseTypeCreate
# Solo el modelo, no el servicio: como items con las fichas, para saber si el tipo ya se usa
from app.modules.expenses.models import Expense

DEFAULTS = ("Administrativo", "Marketing", "Financiero")
# Largo de la columna `tipos_gasto.nombre`: si uno cambia, el otro tambien.
MAX_LENGTH = 55


def seed_default_expense_types(session: Session, empresa_id: int) -> None:
    """Crea los tipos de gasto por defecto de una empresa nueva. Lo usa create_company_with_owner."""
    for nombre in DEFAULTS:
        session.add(ExpenseType(empresa_id=empresa_id, nombre=nombre))


def create_expense_type(session: Session, empresa_id: int, data: ExpenseTypeCreate) -> ExpenseType:
    logger.debug(f"Creando tipo de gasto {data.nombre}")
    nombre = data.nombre.strip()
    if not nombre:
        raise BusinessError("El nombre del tipo de gasto es obligatorio")
    if len(nombre) > MAX_LENGTH:
        raise BusinessError(f"El nombre del tipo de gasto no puede tener mas de {MAX_LENGTH} caracteres")
    repetido = session.exec(
        select(ExpenseType.id).where(
            ExpenseType.empresa_id == empresa_id,
            func.lower(ExpenseType.nombre) == nombre.lower(),
        )
    ).first()
    if repetido:
        raise AlreadyExistsError("Tipo de gasto", "nombre", nombre)

    expense_type = ExpenseType(empresa_id=empresa_id, nombre=nombre)
    session.add(expense_type)
    session.commit()
    session.refresh(expense_type)
    logger.info(f"Tipo de gasto creado | id={expense_type.id}")
    return expense_type


def list_expense_types(session: Session, empresa_id: int) -> list[ExpenseType]:
    return list(
        session.exec(
            select(ExpenseType).where(ExpenseType.empresa_id == empresa_id).order_by(ExpenseType.id)
        ).all()
    )


def delete_expense_type(session: Session, expense_type_id: int, empresa_id: int) -> None:
    """Borra el tipo de la base (borrado fisico): es la unica tabla del proyecto que se borra asi.

    Si no existe o es de otra empresa, NotFoundError (404): no se revela que existe en otra.
    """
    expense_type = session.get(ExpenseType, expense_type_id)
    if not expense_type or expense_type.empresa_id != empresa_id:
        raise NotFoundError("Tipo de gasto", expense_type_id)
    # Los gastos eliminados tambien cuentan: el historial sigue mostrando su tipo
    if session.exec(select(Expense.id).where(Expense.tipo_gasto_id == expense_type_id)).first():
        raise BusinessError(
            f"No se puede eliminar el tipo de gasto {expense_type.nombre} porque tiene gastos"
        )
    session.delete(expense_type)
    session.commit()
    logger.info(f"Tipo de gasto eliminado | id={expense_type_id}")
