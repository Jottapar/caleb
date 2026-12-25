"""Las imagenes que suben los usuarios (el logo de la empresa, la de un producto o una ficha).

Todas siguen las mismas reglas (ver "02. Reglas del Negocio"): PNG, JPG o WebP, hasta 5 MB y
25 megapixeles, achicadas a 512 px por el lado mas largo. Lo unico que cambia entre una y otra son
los mensajes, que dicen de quien es la imagen: «El logo…», «La imagen…».
"""

import re
import unicodedata
from io import BytesIO
from typing import Protocol
from uuid import uuid4

from botocore.exceptions import BotoCoreError, ClientError
from loguru import logger
from PIL import Image, ImageOps
from sqlmodel import Session

from app.core.errors import BusinessError, NotFoundError
from app.core.storage import Storage

# Formato real de la imagen (como lo llama Pillow al leer el contenido) -> (extension con la que se
# guarda en el bucket, tipo de contenido con el que se entrega). Es la unica tabla: el formato
# real manda, no el nombre del archivo ni el tipo que declara el navegador.
IMAGE_FORMATS = {
    "PNG": ("png", "image/png"),
    "JPEG": ("jpg", "image/jpeg"),
    "WEBP": ("webp", "image/webp"),
}
IMAGE_CONTENT_TYPES = {tipo for _, tipo in IMAGE_FORMATS.values()}  # lo que el navegador puede declarar
CONTENT_TYPE_BY_EXTENSION = {extension: tipo for extension, tipo in IMAGE_FORMATS.values()}

MAX_SIDE = 512  # pixeles del lado mas largo
MAX_PIXELS = 25_000_000  # ancho x alto: frena las "imagenes bomba"
PIXELS_MESSAGE = (
    "La imagen es demasiado grande en píxeles (máximo 25 megapíxeles, por ejemplo 5000 × 5000)"
)
MAX_FILE_SIZE = 5 * 1024 * 1024  # bytes que puede pesar el archivo que sube el usuario


def _resize(contenido: bytes, mensaje_tipo: str, max_side: int) -> tuple[bytes, str]:
    """Achica la imagen para que su lado mas largo mida a lo sumo `max_side` px, en su mismo formato.

    Devuelve los bytes nuevos y el formato real (`"PNG"`, `"JPEG"` o `"WEBP"`).

    `thumbnail` conserva la proporcion y nunca agranda: una imagen mas chica queda igual.
    """
    try:
        imagen = Image.open(BytesIO(contenido))
        formato = imagen.format  # se lee antes: despues de transformar, Pillow lo pierde
        # El tipo que declara el navegador se puede mentir (un GIF renombrado a .png): manda el real.
        if formato not in IMAGE_FORMATS:
            raise BusinessError(mensaje_tipo)
        # `open` solo lee el encabezado: aqui todavia no se gasto memoria en decodificar. Una imagen
        # pequena en bytes puede declarar dimensiones enormes; se frena antes de abrirla de verdad.
        if imagen.width * imagen.height > MAX_PIXELS:
            raise BusinessError(PIXELS_MESSAGE)
        imagen.thumbnail((max_side, max_side))
        # Las fotos de celular guardan los pixeles acostados y una etiqueta EXIF que dice como
        # girarlos. Pillow no la aplica solo: sin esto la imagen saldria rotada. Al guardar sin EXIF,
        # tambien se pierden los metadatos (ubicacion GPS, modelo de camara).
        imagen = ImageOps.exif_transpose(imagen)
        salida = BytesIO()
        imagen.save(salida, formato)
    except Image.DecompressionBombError:
        # Pillow se niega a abrir imagenes de mas de ~179 megapixeles y lanza este error al abrir,
        # antes de que llegue nuestra revision. Es el mismo motivo: demasiados pixeles.
        raise BusinessError(PIXELS_MESSAGE) from None
    except OSError:
        # Pillow lanza una subclase de OSError cuando los bytes no son una imagen o estan truncados.
        raise BusinessError("La imagen está dañada y no se puede abrir") from None
    return salida.getvalue(), formato


def prepare_image(
    contenido: bytes, content_type: str, sujeto: str, mensaje_tipo: str, max_side: int = MAX_SIDE
) -> tuple[bytes, str, str]:
    """Valida la imagen que subio el usuario y la deja lista para guardar.

    Recibe los bytes, el tipo que declaro el navegador, de quien es la imagen («El logo»,
    «La imagen») para el mensaje del peso, y el mensaje completo para un tipo no permitido
    (se pasa entero para que no quede «La imagen debe ser una imagen…»). `max_side` es el lado mas
    largo en pixeles: 512 para logo, productos y fichas; 1600 para el documento de un gasto, que
    tiene que poder leerse (historia 10f). Devuelve los bytes ya
    achicados, la extension con la que se guarda (`"png"`) y el tipo con el que se entrega
    (`"image/png"`). Lanza `BusinessError` con el motivo si no cumple.
    """
    if content_type not in IMAGE_CONTENT_TYPES:
        raise BusinessError(mensaje_tipo)
    if len(contenido) > MAX_FILE_SIZE:
        raise BusinessError(f"{sujeto} no puede pesar más de 5 MB")
    imagen, formato = _resize(contenido, mensaje_tipo, max_side)
    extension, tipo = IMAGE_FORMATS[formato]
    return imagen, extension, tipo


def slug(nombre: str) -> str:
    """Convierte un nombre en algo seguro para una carpeta: 'Panadería La Esquina' -> 'panaderia-la-esquina'.

    Recibe un nombre (str) y devuelve un str en minusculas, sin tildes, con guiones en vez de
    espacios y sin simbolos. Se corta a 60 caracteres para que la ruta quepa en la columna.
    Si el nombre no deja nada (solo simbolos), devuelve 'empresa'.
    """
    # NFKD separa la letra de su tilde ('á' -> 'a' + tilde); ascii/ignore descarta las tildes sueltas
    sin_tildes = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode()
    # Todo lo que no sea letra o numero (espacios, '/', '&'...) se vuelve un solo guion
    resultado = re.sub(r"[^a-z0-9]+", "-", sin_tildes.lower()).strip("-")
    return resultado[:60].strip("-") or "empresa"


def delete_unused_file(storage: Storage, ruta: str) -> None:
    """Borra un archivo que ya no se usa, sin hacer fallar la peticion si R2 no responde.

    Se llama despues de guardar el cambio en la base: para el usuario la operacion ya salio bien. Si
    el borrado falla, el archivo queda huerfano en el bucket (no estorba a nadie) y se anota en el
    log para poder limpiarlo a mano.
    """
    try:
        storage.delete(ruta)
    except (BotoCoreError, ClientError):
        logger.exception(f"No se pudo borrar '{ruta}' del almacén; queda huérfano")


class ConImagen(Protocol):
    """Cualquier registro que pueda tener imagen: uno con `id` e `imagen_ruta` (un producto, una
    ficha tecnica). No hay que heredar de esta clase: `Item` y `TechnicalSheet` la cumplen solos
    porque tienen esos dos campos. Sirve para que el editor (o mypy) avise si alguien le pasa a
    estas funciones algo que no los tiene, como un impuesto."""

    id: int
    imagen_ruta: str


def company_folder(nombre_empresa: str, empresa_id: int) -> str:
    """La carpeta de una empresa en el bucket: 'Panadería Luna', 7 -> 'empresas/panaderia-luna-7'.
    El id evita choques entre empresas con el mismo nombre."""
    return f"empresas/{slug(nombre_empresa)}-{empresa_id}"


def save_record_image(
    session: Session,
    storage: Storage,
    registro: ConImagen,
    carpeta: str,
    contenido: bytes,
    content_type: str,
) -> None:
    """Guarda `contenido` (achicado) como la imagen de `registro` y anota su ruta en `imagen_ruta`.

    `registro` es cualquier fila con `id` e `imagen_ruta` (ver `ConImagen`).
    `carpeta` es donde va dentro del bucket ('empresas/panaderia-luna-7/productos'). La ruta queda
    `<carpeta>/<id>-<uuid>.<ext>`: el id dice de quien es con solo mirar el bucket, y el uuid hace
    que cada subida tenga una ruta nueva (asi el navegador no muestra la vieja guardada en cache).
    """
    imagen, extension, tipo = prepare_image(
        contenido, content_type, "La imagen", "La imagen debe ser PNG, JPG o WebP"
    )
    ruta = f"{carpeta}/{registro.id}-{uuid4().hex}.{extension}"
    storage.save(ruta, imagen, tipo)
    ruta_anterior = registro.imagen_ruta
    registro.imagen_ruta = ruta
    session.add(registro)
    session.commit()
    # La anterior se borra al final: si algo fallara antes, el registro no se queda sin imagen.
    if ruta_anterior:
        delete_unused_file(storage, ruta_anterior)


def read_record_image(storage: Storage, ruta: str) -> tuple[bytes, str]:
    """La imagen guardada en `ruta`: sus bytes y su tipo (`image/png`...). 404 si no hay."""
    contenido = storage.read(ruta) if ruta else None
    if contenido is None:
        raise NotFoundError("Imagen")
    return contenido, CONTENT_TYPE_BY_EXTENSION[ruta.rsplit(".", 1)[1]]


def remove_record_image(session: Session, storage: Storage, registro: ConImagen) -> None:
    """Deja `registro` sin imagen (`imagen_ruta` = '') y borra el archivo.
    Si no tiene imagen, no hace nada."""
    ruta = registro.imagen_ruta
    if not ruta:
        return
    registro.imagen_ruta = ""
    session.add(registro)
    session.commit()
    delete_unused_file(storage, ruta)
