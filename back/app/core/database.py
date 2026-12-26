from typing import Annotated

from fastapi import Depends
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, create_engine

from app.core import audit  # noqa: F401 (al importarlo se registra el evento que llena la auditoria)
from app.core.config import settings
from app.core.errors import AppError

engine = create_engine(
    settings.DATABASE_URL,
    echo=settings.DB_ECHO,
    # Comprueba que la conexion este viva antes de usarla. Neon cierra las
    # conexiones inactivas, y sin esto la primera peticion despues de un rato
    # falla con "server closed the connection unexpectedly".
    pool_pre_ping=True,
)


def get_session():
    """Abre una sesion por peticion y la cierra al terminar.

    El `yield` es lo que permite a FastAPI ejecutar el cierre despues de
    responder, incluso si el endpoint lanzo una excepcion.
    """
    with Session(engine) as session:
        yield session


# Alias para no repetir Depends(get_session) en cada endpoint
SessionDep = Annotated[Session, Depends(get_session)]


def is_unique_violation(error: IntegrityError, nombre: str) -> bool:
    """True si la base rechazo el guardado por el `unique` con ese nombre (codigo 23505 de
    Postgres). Se mira el nombre porque una tabla puede tener varios: en `items`, el del codigo `P`
    no se atrapa (lo genera Caleb) y el del fabricante si (lo escribe el usuario)."""
    return isinstance(error.orig, UniqueViolation) and error.orig.diag.constraint_name == nombre


def save_or_raise(session: Session, unique: str, error: AppError, commit: bool) -> None:
    """Guarda (`commit`, o solo `flush` si quien llama confirma despues) y, si la base lo rechaza
    por el `unique` llamado `unique`, responde `error`: el mismo de la validacion del servicio.

    La validacion del servicio no alcanza sola: dos peticiones a la vez pueden pasarla las dos, y
    quien frena a la segunda es el `unique` de la base. Se deshace para dejar la sesion limpia.
    Cualquier otro rechazo es un error real y se deja subir. `error` se arma antes de guardar:
    despues del `rollback`, los objetos vuelven a sus valores viejos y el mensaje saldria mal.
    Solo para lo que escribe el usuario: los consecutivos no la usan (decision del 2026-12-26)."""
    try:
        session.commit() if commit else session.flush()
    except IntegrityError as rechazo:
        session.rollback()
        if not is_unique_violation(rechazo, unique):
            raise
        raise error from None
