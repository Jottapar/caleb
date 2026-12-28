from sqlalchemy import func
from sqlmodel import Session, select

from app.core.database import save_or_raise
from app.core.errors import AlreadyExistsError, BusinessError, NotFoundError
from app.core.logger import logger
from app.modules.entry_types.models import EntryType
from app.modules.entry_types.schemas import EntryTypeCreate
# Solo el modelo, no el servicio: como en tipos de gasto, para saber si el tipo ya se usa
from app.modules.entries.models import Entry

DEFAULTS = ("Préstamo", "Aporte de socio", "Otro")
# Largo de la columna `tipos_entrada.nombre`: si uno cambia, el otro tambien.
MAX_LENGTH = 50


def seed_default_entry_types(session: Session, empresa_id: int) -> None:
    """Crea los tipos de entrada por defecto de una empresa nueva. Lo usa create_company_with_owner."""
    for nombre in DEFAULTS:
        session.add(EntryType(empresa_id=empresa_id, nombre=nombre))


def create_entry_type(session: Session, empresa_id: int, data: EntryTypeCreate) -> EntryType:
    logger.debug(f"Creando tipo de entrada {data.nombre}")
    nombre = data.nombre.strip()
    if not nombre:
        raise BusinessError("El nombre del tipo de entrada es obligatorio")
    if len(nombre) > MAX_LENGTH:
        raise BusinessError(f"El nombre del tipo de entrada no puede tener mas de {MAX_LENGTH} caracteres")
    if _name_taken(session, empresa_id, nombre):
        raise _repeated_name(nombre)
    entry_type = EntryType(empresa_id=empresa_id, nombre=nombre)
    session.add(entry_type)
    # Si la base frena el nombre (dos peticiones a la vez), el mismo mensaje de la busqueda
    save_or_raise(session, "uq_tipos_entrada_empresa_nombre", _repeated_name(nombre), commit=True)
    session.refresh(entry_type)
    logger.info(f"Tipo de entrada creado | id={entry_type.id}")
    return entry_type


def _name_taken(session: Session, empresa_id: int, nombre: str) -> bool:
    """¿La empresa ya tiene un tipo con ese nombre? Sin distinguir mayusculas."""
    repetido = session.exec(
        select(EntryType.id).where(
            EntryType.empresa_id == empresa_id,
            func.lower(EntryType.nombre) == nombre.lower(),
        )
    ).first()
    return repetido is not None


def _repeated_name(nombre: str) -> AlreadyExistsError:
    """El error de un nombre repetido: el mismo si lo encuentra la busqueda o si lo frena la base."""
    return AlreadyExistsError("Tipo de entrada", "nombre", nombre)


def list_entry_types(session: Session, empresa_id: int) -> list[EntryType]:
    return list(
        session.exec(
            select(EntryType).where(EntryType.empresa_id == empresa_id).order_by(EntryType.id)
        ).all()
    )


def delete_entry_type(session: Session, entry_type_id: int, empresa_id: int) -> None:
    """Borra el tipo de la base (borrado fisico), como los tipos de gasto (decision del 2026-12-28).

    Si no existe o es de otra empresa, NotFoundError (404): no se revela que existe en otra.
    """
    entry_type = session.get(EntryType, entry_type_id)
    if not entry_type or entry_type.empresa_id != empresa_id:
        raise NotFoundError("Tipo de entrada", entry_type_id)
    # Las entradas eliminadas tambien cuentan: el historial sigue mostrando su tipo
    if session.exec(select(Entry.id).where(Entry.tipo_entrada_id == entry_type_id)).first():
        raise BusinessError(
            f"No se puede eliminar el tipo de entrada {entry_type.nombre} porque tiene entradas"
        )
    session.delete(entry_type)
    session.commit()
    logger.info(f"Tipo de entrada eliminado | id={entry_type_id}")
