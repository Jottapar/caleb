from sqlmodel import Session, select

from app.core.dates import today_in_colombia
from app.core.errors import BusinessError, NotFoundError
from app.core.logger import logger
from app.core.validators import validate_no_thousands_separator
from app.modules.banks.service import is_active_bank
from app.modules.entries.models import Entry
from app.modules.entries.schemas import EntryCreate, EntryRead
# Solo el modelo, no el servicio: para saber si el tipo es de la empresa
from app.modules.entry_types.models import EntryType

# El medio que no es un banco; "Sin registrar" no se puede elegir en una entrada (historia 11)
CASH = "Efectivo"
# Largos de las columnas `entradas.descripcion` y `entradas.referencia`: si uno cambia, el otro tambien.
MAX_DESCRIPTION_LENGTH = 255
MAX_REFERENCE_LENGTH = 100


def active_entries():
    """El `select` de las entradas que NO estan eliminadas. Es el unico filtro de borrado logico de
    las entradas: toda consulta de entradas vivas parte de aqui."""
    return select(Entry).where(Entry.deleted_at.is_(None))


def _read(entry: Entry, tipo_entrada_nombre: str) -> EntryRead:
    return EntryRead.model_validate(entry, update={"tipo_entrada_nombre": tipo_entrada_nombre})


def list_entries(session: Session, empresa_id: int) -> list[EntryRead]:
    # La fecha mas reciente primero; con la misma fecha, la ultima registrada (historia 11b).
    # El nombre del tipo llega en la misma consulta: una sola, sin importar cuantas entradas haya.
    # `execute` y no `exec`: `exec` sobre un select(Entry) devuelve solo la entrada, sin el nombre.
    filas = session.execute(
        active_entries()
        .join(EntryType, EntryType.id == Entry.tipo_entrada_id)
        .add_columns(EntryType.nombre)
        .where(Entry.empresa_id == empresa_id)
        .order_by(Entry.fecha.desc(), Entry.id.desc())
    ).all()
    return [_read(entry, nombre) for entry, nombre in filas]


def _get_entry_type(session: Session, tipo_entrada_id: int, empresa_id: int) -> EntryType:
    """El tipo de entrada de la empresa; si no existe o es de otra, NotFoundError (404)."""
    tipo = session.get(EntryType, tipo_entrada_id)
    if not tipo or tipo.empresa_id != empresa_id:
        raise NotFoundError("Tipo de entrada", tipo_entrada_id)
    return tipo


def create_entry(session: Session, empresa_id: int, data: EntryCreate) -> EntryRead:
    logger.debug(f"Creando entrada de {data.monto}")
    if data.monto <= 0:
        raise BusinessError("El monto de la entrada debe ser mayor que 0")
    validate_no_thousands_separator(data.monto)
    if data.fecha > today_in_colombia():
        raise BusinessError("La fecha de la entrada no puede ser posterior a hoy")
    if data.medio != CASH and not is_active_bank(session, data.medio):
        raise BusinessError("Medio de pago invalido")
    if len(data.descripcion) > MAX_DESCRIPTION_LENGTH:
        raise BusinessError(
            f"La descripcion de la entrada no puede tener mas de {MAX_DESCRIPTION_LENGTH} caracteres"
        )
    if len(data.referencia) > MAX_REFERENCE_LENGTH:
        raise BusinessError(f"La referencia no puede tener mas de {MAX_REFERENCE_LENGTH} caracteres")
    tipo = _get_entry_type(session, data.tipo_entrada_id, empresa_id)
    entry = Entry(
        empresa_id=empresa_id,
        tipo_entrada_id=data.tipo_entrada_id,
        fecha=data.fecha,
        monto=data.monto,
        medio=data.medio,
        descripcion=data.descripcion,
        referencia=data.referencia,
    )
    session.add(entry)
    session.commit()
    session.refresh(entry)
    logger.info(f"Entrada creada | id={entry.id}")
    return _read(entry, tipo.nombre)
