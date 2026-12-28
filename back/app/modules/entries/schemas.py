from datetime import date
from decimal import Decimal

from sqlmodel import SQLModel


class EntryCreate(SQLModel):
    # Los cuatro primeros son obligatorios: si falta uno, la peticion se rechaza (422)
    tipo_entrada_id: int
    fecha: date
    monto: Decimal
    medio: str
    # Opcionales por regla de negocio (historia 11): vacios quedan en ''
    descripcion: str = ""
    referencia: str = ""


class EntryUpdate(SQLModel):
    """Lo que se corrige de una entrada (historia 11c). Solo cambia lo que llega."""

    tipo_entrada_id: int | None = None
    fecha: date | None = None
    monto: Decimal | None = None
    medio: str | None = None
    descripcion: str | None = None
    referencia: str | None = None


class EntryRead(SQLModel):
    id: int
    tipo_entrada_id: int
    tipo_entrada_nombre: str  # → "Préstamo"
    fecha: date
    monto: Decimal
    medio: str
    descripcion: str
    referencia: str
