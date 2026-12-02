"""Las imagenes que suben los usuarios (el logo de la empresa, la imagen de un producto).

Todas siguen las mismas reglas (ver "02. Reglas del Negocio"): PNG, JPG o WebP, hasta 5 MB y
25 megapixeles, achicadas a 512 px por el lado mas largo. Lo unico que cambia entre una y otra son
los mensajes, que dicen de quien es la imagen: «El logo…», «La imagen…».
"""

import re
import unicodedata
from io import BytesIO

from botocore.exceptions import BotoCoreError, ClientError
from loguru import logger
from PIL import Image, ImageOps

from app.core.errors import BusinessError
from app.core.storage import Storage

# Formato real de la imagen (como lo llama Pillow al leer el contenido) -> (extension con la que se
# guarda en el bucket, tipo de contenido con el que se entrega). Es la unica tabla: el formato
# real manda, no el nombre del archivo ni el tipo que declara el navegador.
FORMATOS = {
    "PNG": ("png", "image/png"),
    "JPEG": ("jpg", "image/jpeg"),
    "WEBP": ("webp", "image/webp"),
}
TIPOS = {tipo for _, tipo in FORMATOS.values()}  # lo que el navegador puede declarar
TIPO_POR_EXTENSION = {extension: tipo for extension, tipo in FORMATOS.values()}

LADO_MAXIMO = 512  # pixeles del lado mas largo
PIXELES_MAXIMOS = 25_000_000  # ancho x alto: frena las "imagenes bomba"
MENSAJE_PIXELES = (
    "La imagen es demasiado grande en píxeles (máximo 25 megapíxeles, por ejemplo 5000 × 5000)"
)
PESO_MAXIMO = 5 * 1024 * 1024  # bytes que puede pesar el archivo que sube el usuario


def _resize(contenido: bytes, mensaje_tipo: str) -> tuple[bytes, str]:
    """Achica la imagen para que su lado mas largo mida a lo sumo 512 px, en su mismo formato.

    Devuelve los bytes nuevos y el formato real (`"PNG"`, `"JPEG"` o `"WEBP"`).

    `thumbnail` conserva la proporcion y nunca agranda: una imagen mas chica queda igual.
    """
    try:
        imagen = Image.open(BytesIO(contenido))
        formato = imagen.format  # se lee antes: despues de transformar, Pillow lo pierde
        # El tipo que declara el navegador se puede mentir (un GIF renombrado a .png): manda el real.
        if formato not in FORMATOS:
            raise BusinessError(mensaje_tipo)
        # `open` solo lee el encabezado: aqui todavia no se gasto memoria en decodificar. Una imagen
        # pequena en bytes puede declarar dimensiones enormes; se frena antes de abrirla de verdad.
        if imagen.width * imagen.height > PIXELES_MAXIMOS:
            raise BusinessError(MENSAJE_PIXELES)
        imagen.thumbnail((LADO_MAXIMO, LADO_MAXIMO))
        # Las fotos de celular guardan los pixeles acostados y una etiqueta EXIF que dice como
        # girarlos. Pillow no la aplica solo: sin esto la imagen saldria rotada. Al guardar sin EXIF,
        # tambien se pierden los metadatos (ubicacion GPS, modelo de camara).
        imagen = ImageOps.exif_transpose(imagen)
        salida = BytesIO()
        imagen.save(salida, formato)
    except Image.DecompressionBombError:
        # Pillow se niega a abrir imagenes de mas de ~179 megapixeles y lanza este error al abrir,
        # antes de que llegue nuestra revision. Es el mismo motivo: demasiados pixeles.
        raise BusinessError(MENSAJE_PIXELES) from None
    except OSError:
        # Pillow lanza una subclase de OSError cuando los bytes no son una imagen o estan truncados.
        raise BusinessError("La imagen está dañada y no se puede abrir") from None
    return salida.getvalue(), formato


def prepare_image(
    contenido: bytes, content_type: str, sujeto: str, mensaje_tipo: str
) -> tuple[bytes, str, str]:
    """Valida la imagen que subio el usuario y la deja lista para guardar.

    Recibe los bytes, el tipo que declaro el navegador, de quien es la imagen («El logo»,
    «La imagen») para el mensaje del peso, y el mensaje completo para un tipo no permitido
    (se pasa entero para que no quede «La imagen debe ser una imagen…»). Devuelve los bytes ya
    achicados, la extension con la que se guarda (`"png"`) y el tipo con el que se entrega
    (`"image/png"`). Lanza `BusinessError` con el motivo si no cumple.
    """
    if content_type not in TIPOS:
        raise BusinessError(mensaje_tipo)
    if len(contenido) > PESO_MAXIMO:
        raise BusinessError(f"{sujeto} no puede pesar más de 5 MB")
    imagen, formato = _resize(contenido, mensaje_tipo)
    extension, tipo = FORMATOS[formato]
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
