from datetime import date
from decimal import Decimal

from sqlmodel import SQLModel


class ExpenseCreate(SQLModel):
    # Los seis son obligatorios: si falta uno, la peticion se rechaza (422)
    tipo_gasto_id: int
    tercero_id: int
    numero_documento: str
    descripcion: str
    monto: Decimal
    fecha: date


class ExpenseRead(SQLModel):
    id: int
    tipo_gasto_id: int
    tipo_gasto_nombre: str  # → "Marketing"
    tercero_id: int
    tercero_nombre: str  # el nombre actual del acreedor, tambien si esta eliminado
    numero_documento: str
    descripcion: str
    monto: Decimal
    fecha: date
    condicion: str
    fecha_vencimiento: date
