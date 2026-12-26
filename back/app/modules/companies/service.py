from uuid import uuid4

from sqlmodel import Session, select

from app.core.errors import BusinessError, NotFoundError
from app.core.images import (
    MAX_FILE_SIZE,
    CONTENT_TYPE_BY_EXTENSION,
    delete_unused_file,
    prepare_image,
    slug,
)
from app.core.storage import Storage
from app.core.validators import EMAIL_FORMAT, DIGITS_ONLY
from app.modules.companies.models import Company
from app.modules.companies.schemas import CompanyUpdate


def get_company(session: Session, empresa_id: int) -> Company:
    """La empresa del usuario. Siempre se busca por el `empresa_id` de su sesion, nunca por uno que llegue en la URL."""
    company = session.get(Company, empresa_id)
    if company is None:
        raise NotFoundError("Empresa", empresa_id)
    return company


def lock_company(session: Session, empresa_id: int) -> None:
    """Bloquea la fila de la empresa hasta el commit. La usan los consecutivos (`R-0001`, `P0001`,
    `S0001`, `F0001`, `FCC0001`) antes de calcular el siguiente: el registro nuevo todavia no existe
    y no se puede bloquear, la empresa si. Si llegan dos a la vez, el segundo espera a que el primero
    guarde y saca el numero siguiente, en vez de repetirlo."""
    session.exec(select(Company.id).where(Company.id == empresa_id).with_for_update()).one()


# Columna -> (como se nombra al usuario, largo maximo). El largo es el de la columna en
# `Company`: si uno cambia, el otro tambien.
MAX_LENGTHS = {
    "nombre": ("El nombre", 150),
    "documento_fiscal": ("El NIT", 30),
    "direccion": ("La dirección", 200),
    "telefono": ("El teléfono", 30),
    "email": ("El correo", 150),
}


def _validate_changes(cambios: dict[str, str | None]) -> None:
    """Valida solo los campos que llegaron. Un `nombre` que llega vacio (o null) se rechaza."""
    if "nombre" in cambios and not cambios["nombre"]:
        raise BusinessError("El nombre de la empresa es obligatorio")
    for columna, (etiqueta, maximo) in MAX_LENGTHS.items():
        valor = cambios.get(columna)
        if valor and len(valor) > maximo:
            raise BusinessError(f"{etiqueta} no puede tener más de {maximo} caracteres")
    # El NIT es opcional: vacio se acepta; si trae algo, solo digitos (el ultimo es el de verificacion).
    nit = cambios.get("documento_fiscal")
    if nit and not DIGITS_ONLY.fullmatch(nit):
        raise BusinessError("El NIT solo puede tener números")
    telefono = cambios.get("telefono")
    if telefono and not DIGITS_ONLY.fullmatch(telefono):
        raise BusinessError("El teléfono solo puede tener números")
    email = cambios.get("email")
    if email and not EMAIL_FORMAT.fullmatch(email):
        raise BusinessError("El correo no tiene un formato válido")


def _clean_value(columna: str, valor: str | None) -> str | None:
    """Deja un valor listo para guardar: texto sin espacios alrededor.

    Un `null` en un dato opcional se guarda como '' (ninguna columna queda en NULL).
    En `nombre` se deja pasar como None para que la validacion lo rechace.
    """
    if valor is None:
        return None if columna == "nombre" else ""
    return valor.strip()


def update_company(session: Session, empresa_id: int, data: CompanyUpdate) -> Company:
    """Aplica solo los campos que llegaron (exclude_unset) y devuelve la empresa guardada."""
    company = get_company(session, empresa_id)
    cambios = {
        columna: _clean_value(columna, valor)
        for columna, valor in data.model_dump(exclude_unset=True).items()
    }
    # Se valida todo antes de tocar la empresa: si algo falla, no se guarda nada.
    _validate_changes(cambios)
    for columna, valor in cambios.items():
        setattr(company, columna, valor)
    session.add(company)
    session.commit()
    session.refresh(company)
    return company


# Lo que puede pesar el archivo del logo; el router lo usa para leer con tope.
MAX_LOGO_SIZE = MAX_FILE_SIZE


def save_logo(
    session: Session, storage: Storage, empresa_id: int, contenido: bytes, content_type: str
) -> None:
    """Guarda `contenido` (achicado) como el logo de la empresa y anota su ruta en `logo_ruta`.

    El nombre lleva un uuid, asi cada subida tiene una ruta nueva. El archivo se sube antes de
    guardar en la base: si el `commit` fallara, el archivo nuevo queda huerfano en el bucket (la
    empresa conserva su logo anterior). Es raro y no daña nada, por eso no se complica el codigo.
    """
    imagen, extension, tipo = prepare_image(
        contenido, content_type, "El logo", "El logo debe ser una imagen PNG, JPG o WebP"
    )
    company = get_company(session, empresa_id)
    carpeta = f"{slug(company.nombre)}-{empresa_id}"  # el id evita choques entre empresas de igual nombre
    ruta = f"empresas/{carpeta}/logo/{uuid4().hex}.{extension}"
    storage.save(ruta, imagen, tipo)
    ruta_anterior = company.logo_ruta
    company.logo_ruta = ruta
    session.add(company)
    session.commit()
    # El anterior se borra al final: si algo fallara antes, la empresa no se queda sin logo.
    if ruta_anterior:
        delete_unused_file(storage, ruta_anterior)


def read_logo(session: Session, storage: Storage, empresa_id: int) -> tuple[bytes, str]:
    """El logo de la empresa: sus bytes y su tipo (`image/png`...). 404 si no tiene."""
    company = get_company(session, empresa_id)
    contenido = storage.read(company.logo_ruta) if company.logo_ruta else None
    if contenido is None:
        raise NotFoundError("Logo")
    return contenido, CONTENT_TYPE_BY_EXTENSION[company.logo_ruta.rsplit(".", 1)[1]]


def remove_logo(session: Session, storage: Storage, empresa_id: int) -> None:
    """Quita el logo: borra el archivo y deja la empresa sin logo (`logo_ruta` = ''). Sin logo, no hace nada."""
    company = get_company(session, empresa_id)
    ruta = company.logo_ruta
    if not ruta:
        return
    company.logo_ruta = ""
    session.add(company)
    session.commit()
    delete_unused_file(storage, ruta)
