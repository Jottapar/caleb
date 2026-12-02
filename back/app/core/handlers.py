from authx.exceptions import AuthXException
from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.errors import AppError
from app.core.logger import logger


async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
    """Traduce un error de dominio a una respuesta HTTP."""
    logger.warning(f"{exc.code.upper()} | {exc.message} | {request.method} {request.url}")
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.code, "message": exc.message},
    )


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Traduce los errores de validacion de FastAPI (un campo que falta o llega con otro tipo)
    al formato {"error", "message"} de la API, en español, y los deja en el log.

    Se reporta solo el primer error: el front muestra un mensaje, no una lista.
    """
    error = exc.errors()[0]
    # loc es la ruta del campo: ("body", "insumos", 0, "unidad") → se nombra el ultimo texto
    campo = next((parte for parte in reversed(error["loc"]) if isinstance(parte, str)), "")
    if error["type"] == "missing":
        message = f"Falta el campo «{campo}»"
    else:
        message = f"El campo «{campo}» no es válido"
    logger.warning(f"VALIDATION_ERROR | {error['loc']} {error['type']} | {request.method} {request.url}")
    return JSONResponse(
        status_code=422,
        content={"error": "validation_error", "message": message},
    )


async def authx_error_handler(request: Request, exc: AuthXException) -> JSONResponse:
    """Traduce los errores de AuthX (token invalido, vencido, sin CSRF) al mismo
    formato {"error", "message"} del resto de la API.

    No usamos `auth.handle_errors(app)` porque AuthX responde con otra forma
    ({"message", "error_type"}): el front tendria que parsear dos formatos
    distintos de error. Todas estas excepciones son "la sesion no sirve", y la
    guardia del front las trata igual (reintenta refresh, si falla manda al
    login), asi que un solo codigo y mensaje genericos bastan.
    """
    logger.warning(f"AUTHX_ERROR | {exc} | {request.method} {request.url}")
    return JSONResponse(
        status_code=401,
        content={"error": "unauthorized", "message": "Sesión inválida o expirada"},
    )


async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Ultima red de seguridad: registra el error completo y responde 500.

    El usuario nunca ve el detalle interno; el traceback queda en los logs.
    """
    logger.exception(f"ERROR INESPERADO | {request.method} {request.url}")
    return JSONResponse(
        status_code=500,
        content={"error": "internal_error", "message": "Error interno del servidor"},
    )
