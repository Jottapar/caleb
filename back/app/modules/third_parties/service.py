from sqlmodel import Session, func, select

from app.core.database import save_or_raise
from app.core.errors import BusinessError, NotFoundError
from app.core.mixins import utc_now
from app.core.pagination import PAGE_SIZE, contains_pattern, offset
from app.core.validators import EMAIL_FORMAT, DIGITS_ONLY
from app.modules.banks import service as banks_service
from app.modules.third_parties.models import ThirdParty, ThirdPartyBankAccount
from app.modules.third_parties.schemas import (
    BankAccountData,
    ThirdPartyAccountRead,
    ThirdPartyCreate,
    ThirdPartyUpdate,
)

# Sin "ambos": quien es dos cosas (cliente y proveedor, proveedor y acreedor) se registra una
# vez con cada tipo. El acreedor es a quien se le paga un gasto, no mercancia (historia 2m).
VALID_TYPES = {"cliente", "proveedor", "acreedor"}
VALID_ACCOUNT_TYPES = {"ahorros", "corriente"}
# El unique del documento en la base: frena a la segunda de dos peticiones que pasan la busqueda
# a la vez
UNIQUE_DOCUMENT = "uq_terceros_empresa_tipo_documento"
MAX_ACCOUNT_DIGITS = 20

# Columna -> como se le nombra al usuario en el mensaje de error.
# Obligatorios para todo tercero, sea del tipo que sea.
REQUIRED_FIELDS = {
    "nombre": "nombre",
    "documento": "documento",
    "email": "correo",
    "telefono": "teléfono",
    "direccion": "dirección",
}


def _validate_fields(tipo: str, campos: dict[str, str]) -> None:
    """Valida el tipo, que ningun campo obligatorio venga vacio y el formato del correo y el telefono."""
    if tipo not in VALID_TYPES:
        raise BusinessError(f"Tipo de tercero invalido: {tipo}")
    for columna, etiqueta in REQUIRED_FIELDS.items():
        if not campos[columna].strip():
            raise BusinessError(f"El {etiqueta} del tercero es obligatorio")
    # fullmatch: el texto COMPLETO debe cumplir el patron, no solo una parte.
    if not EMAIL_FORMAT.fullmatch(campos["email"].strip()):
        raise BusinessError("El correo no tiene un formato válido")
    if not DIGITS_ONLY.fullmatch(campos["telefono"].strip()):
        raise BusinessError("El teléfono solo puede tener números")


def _build_bank_account(
    session: Session, empresa_id: int, data: BankAccountData
) -> ThirdPartyBankAccount:
    """Valida los datos bancarios y arma la fila, sin guardarla todavia."""
    banks_service.get_active_bank(session, data.banco_id)
    if data.tipo_cuenta not in VALID_ACCOUNT_TYPES:
        raise BusinessError(f"Tipo de cuenta invalido: {data.tipo_cuenta}")
    numero_cuenta = data.numero_cuenta.strip()
    if not numero_cuenta:
        raise BusinessError("El número de cuenta es obligatorio")
    if not DIGITS_ONLY.fullmatch(numero_cuenta):
        raise BusinessError("El número de cuenta solo puede tener números")
    if len(numero_cuenta) > MAX_ACCOUNT_DIGITS:
        raise BusinessError(f"El número de cuenta no puede tener más de {MAX_ACCOUNT_DIGITS} dígitos")

    return ThirdPartyBankAccount(
        empresa_id=empresa_id,
        banco_id=data.banco_id,
        tipo_cuenta=data.tipo_cuenta,
        numero_cuenta=numero_cuenta,
    )


def _find_with_document(
    session: Session,
    empresa_id: int,
    tipo: str,
    documento: str,
    excluding_third_party_id: int | None = None,
) -> ThirdParty | None:
    """El tercero no eliminado del mismo tipo y empresa que ya tiene ese documento, o None.
    Parte de active_third_parties(): un tercero soft eliminado no bloquea su documento."""
    query = active_third_parties().where(
        ThirdParty.empresa_id == empresa_id,
        ThirdParty.tipo == tipo,
        ThirdParty.documento == documento,
    )
    # Al editar, el tercero no cuenta contra si mismo: dejar su mismo documento no es un duplicado.
    if excluding_third_party_id is not None:
        query = query.where(ThirdParty.id != excluding_third_party_id)
    return session.exec(query).first()


def _validate_document(
    session: Session,
    empresa_id: int,
    tipo: str,
    documento: str,
    excluding_third_party_id: int | None = None,
) -> None:
    """El documento no se repite entre terceros del mismo tipo de la empresa (historia 2k)."""
    if _find_with_document(session, empresa_id, tipo, documento, excluding_third_party_id):
        raise _repeated_document(tipo, documento)


def _repeated_document(tipo: str, documento: str) -> BusinessError:
    """El error de un documento repetido: el mismo si lo encuentra la busqueda o si lo frena la
    base (dos peticiones a la vez)."""
    return BusinessError(f"Ya existe un {tipo} con el documento {documento}")


def _taken_on_restore(third_party: ThirdParty) -> BusinessError:
    """El error de restaurar un tercero cuyo documento ya tiene otro (historia 2l)."""
    return BusinessError(
        f"No se puede restaurar: ya existe un {third_party.tipo} con el documento "
        f"{third_party.documento}. Cambia o elimina ese {third_party.tipo} primero"
    )


def create_third_party(session: Session, empresa_id: int, data: ThirdPartyCreate) -> ThirdParty:
    # Todos los campos del tercero son texto: se guardan sin espacios alrededor.
    campos = {
        columna: valor.strip()
        for columna, valor in data.model_dump(exclude={"cuenta_bancaria"}).items()
    }
    _validate_fields(campos["tipo"], campos)
    _validate_document(session, empresa_id, campos["tipo"], campos["documento"])
    # Primero se valida todo, cuenta incluida; despues se crea.
    cuenta = (
        _build_bank_account(session, empresa_id, data.cuenta_bancaria)
        if data.cuenta_bancaria
        else None
    )

    third_party = ThirdParty(empresa_id=empresa_id, **campos)
    if cuenta:
        third_party.cuentas_bancarias = [cuenta]
    session.add(third_party)
    repetido = _repeated_document(third_party.tipo, third_party.documento)
    save_or_raise(session, UNIQUE_DOCUMENT, repetido, commit=True)
    session.refresh(third_party)
    return third_party


def active_third_parties():
    """El `select` de terceros que NO estan eliminados. Es el unico filtro de borrado logico:
    listar, buscar por id y validar un tercero nuevo en un recibo parten de aqui, asi ninguna
    consulta se acuerda del filtro a mano. El historial (recibos) no lo usa: sigue viendo todo."""
    return select(ThirdParty).where(ThirdParty.deleted_at.is_(None))


def deleted_third_parties():
    """El espejo de `active_third_parties()`: el `select` de los terceros soft eliminados."""
    return select(ThirdParty).where(ThirdParty.deleted_at.is_not(None))


def list_deleted_third_parties(session: Session, empresa_id: int) -> list[ThirdParty]:
    return list(
        session.exec(deleted_third_parties().where(ThirdParty.empresa_id == empresa_id)).all()
    )


def list_third_parties(
    session: Session,
    empresa_id: int,
    page: int,
    tipo: str,
    search: str,
    activo: bool | None,
    documento: str,
) -> tuple[list[ThirdParty], int]:
    """Una pagina de los terceros de un tipo, ordenados por nombre, y cuantos hay en total.
    `search` filtra por parte del nombre, `activo`, si viene, por activos o inactivos, y
    `documento`, si viene, por el documento exacto; el total cuenta solo los que coinciden."""
    if tipo not in VALID_TYPES:
        raise BusinessError(f"Tipo de tercero invalido: {tipo}")
    query = active_third_parties().where(
        ThirdParty.empresa_id == empresa_id, ThirdParty.tipo == tipo
    )
    if search.strip():
        # ilike ignora mayusculas; unaccent (extension de Postgres) quita las tildes de los dos
        # lados, asi "jose" encuentra a "José" y "JOSÉ" a "jose".
        query = query.where(
            func.unaccent(ThirdParty.nombre).ilike(
                func.unaccent(contains_pattern(search.strip())), escape="\\"
            )
        )
    if documento.strip():
        # Exacto y sin los espacios de los extremos, como se guarda (historia 2k): "123" no
        # encuentra "1234" ni "1.23".
        query = query.where(ThirdParty.documento == documento.strip())
    if activo is not None:
        query = query.where(ThirdParty.activo == activo)
    total = session.exec(select(func.count()).select_from(query.subquery())).one()
    items = session.exec(
        # El id desempata los nombres repetidos: sin el, Postgres no promete el mismo orden en
        # cada consulta y un tercero podria saltar de una pagina a otra.
        query.order_by(ThirdParty.nombre, ThirdParty.id).offset(offset(page)).limit(PAGE_SIZE)
    ).all()
    return list(items), total


def get_by_id(session: Session, third_party_id: int, empresa_id: int) -> ThirdParty:
    # Filtra por empresa_id en la misma consulta: un tercero de otra empresa
    # da "no encontrado", nunca "prohibido" (no revela que existe).
    third_party = session.exec(
        active_third_parties().where(
            ThirdParty.id == third_party_id, ThirdParty.empresa_id == empresa_id
        )
    ).first()
    if not third_party:
        raise NotFoundError("Tercero", third_party_id)
    return third_party


def update_third_party(
    session: Session, third_party_id: int, data: ThirdPartyUpdate, empresa_id: int
) -> ThirdParty:
    third_party = get_by_id(session, third_party_id, empresa_id)
    # Un tercero no cambia de tipo: cada pantalla (Clientes, Proveedores o
    # Acreedores) maneja solo el suyo.
    # Se acepta que llegue el mismo tipo, porque el formulario de editar lo manda completo.
    if data.tipo is not None and data.tipo.strip() != third_party.tipo:
        raise BusinessError("El tipo de un tercero no se puede cambiar")
    cambios = data.model_dump(exclude_unset=True)
    # `cuenta_bancaria` se maneja aparte: model_dump la convierte en dict, y aqui
    # importa distinguir "no vino" (no esta en cambios) de "vino null" (borrarla).
    cambia_cuenta = "cuenta_bancaria" in cambios
    cambios.pop("cuenta_bancaria", None)
    # `activo` es bool; el resto es texto y se guarda sin espacios alrededor.
    cambios = {
        columna: valor.strip() if isinstance(valor, str) else valor
        for columna, valor in cambios.items()
    }

    # Se valida el estado final (lo que llega mezclado con lo que ya habia):
    # un tercero viejo con campos vacios tiene que completarlos al editarlo.
    estado_final = {
        columna: cambios.get(columna, getattr(third_party, columna))
        for columna in REQUIRED_FIELDS
    }
    _validate_fields(cambios.get("tipo", third_party.tipo), estado_final)
    if "documento" in cambios:
        _validate_document(
            session,
            empresa_id,
            third_party.tipo,
            cambios["documento"],
            excluding_third_party_id=third_party.id,
        )
    cuenta = (
        _build_bank_account(session, empresa_id, data.cuenta_bancaria)
        if cambia_cuenta and data.cuenta_bancaria
        else None
    )

    third_party.sqlmodel_update(cambios)
    # Se manda aqui, antes de tocar la cuenta: reemplazarla consulta la base, y esa consulta
    # mandaria el tercero por su cuenta (autoflush), sin el mensaje de un documento repetido
    session.add(third_party)
    repetido = _repeated_document(third_party.tipo, third_party.documento)
    save_or_raise(session, UNIQUE_DOCUMENT, repetido, commit=False)
    if cambia_cuenta:
        # Reemplazar la lista borra la cuenta anterior (delete-orphan en el modelo).
        third_party.cuentas_bancarias = [cuenta] if cuenta else []
    session.add(third_party)
    session.commit()
    session.refresh(third_party)
    return third_party


def delete_third_party(session: Session, third_party_id: int, empresa_id: int) -> None:
    third_party = get_by_id(session, third_party_id, empresa_id)
    # Borrado logico: la fila se queda (los recibos la siguen apuntando) y solo se marca la fecha.
    third_party.deleted_at = utc_now()
    session.add(third_party)
    session.commit()


def restore_third_party(session: Session, third_party_id: int, empresa_id: int) -> ThirdParty:
    # Se busca solo entre los soft eliminados de la empresa: uno que no lo esta, o es de otra
    # empresa, da "no encontrado".
    third_party = session.exec(
        deleted_third_parties().where(
            ThirdParty.id == third_party_id, ThirdParty.empresa_id == empresa_id
        )
    ).first()
    if not third_party:
        raise NotFoundError("Tercero", third_party_id)
    # Mientras estaba eliminado otro pudo quedarse con su documento (historia 2l).
    if _find_with_document(session, empresa_id, third_party.tipo, third_party.documento):
        raise _taken_on_restore(third_party)
    third_party.deleted_at = None
    third_party.deleted_by_id = None
    session.add(third_party)
    save_or_raise(session, UNIQUE_DOCUMENT, _taken_on_restore(third_party), commit=True)
    session.refresh(third_party)
    return third_party


def third_party_account(tercero: ThirdParty) -> ThirdPartyAccountRead | None:
    """La cuenta del tercero con el nombre de su banco, o None si no tiene. La ventana del abono la
    ofrece ya elegida (historias 6b y 9f)."""
    cuenta = tercero.cuenta_bancaria
    if cuenta is None:
        return None
    return ThirdPartyAccountRead(banco=cuenta.banco.nombre, numero_cuenta=cuenta.numero_cuenta)


def is_third_party_account(tercero: ThirdParty, medio: str, numero_cuenta: str) -> bool:
    """¿El banco y el numero son la cuenta actual del tercero? (historias 6b y 9f)

    El numero de cuenta de un abono solo se copia de la cuenta del tercero: no se escribe a mano.
    Vale aunque su banco ya este inactivo en el catalogo.
    """
    cuenta = tercero.cuenta_bancaria
    return (
        cuenta is not None
        and cuenta.banco.nombre == medio
        and cuenta.numero_cuenta == numero_cuenta
    )
