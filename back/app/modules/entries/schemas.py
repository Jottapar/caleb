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


class EntryRead(SQLModel):
    id: int
    tipo_entrada_id: int
    tipo_entrada_nombre: str  # → "Préstamo"
    fecha: date
    monto: Decimal
    medio: str
    descripcion: str
    referencia: str
