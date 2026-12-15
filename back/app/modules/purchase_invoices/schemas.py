from datetime import date
from decimal import Decimal

from sqlmodel import SQLModel


class PurchaseInvoiceItemCreate(SQLModel):
    item_id: int
    cantidad: Decimal
    unidad: str
    # Antes de impuesto, por la unidad de la linea
    costo_unitario: Decimal


class PurchaseInvoiceCreate(SQLModel):
    tercero_id: int
    # Obligatorio en la compra guardada; vacio, el backend pone el consecutivo FCC
    numero_documento: str
    condicion: str
    fecha_vencimiento: date | None = None
    notas: str = ""
    # El monto en pesos tal como viene en la factura
    impuestos_total: Decimal
    lineas: list[PurchaseInvoiceItemCreate]


class PurchaseInvoiceItemRead(SQLModel):
    id: int
    item_id: int
    descripcion: str
    cantidad: Decimal
    unidad: str
    costo_unitario: Decimal
    total_linea: Decimal


class PurchaseInvoiceRead(SQLModel):
    id: int
    tercero_id: int
    proveedor_nombre: str  # el nombre actual del proveedor, tambien si esta eliminado
    numero_documento: str
    fecha: date
    condicion: str
    fecha_vencimiento: date
    estado: str
    subtotal: Decimal
    impuestos_total: Decimal
    total: Decimal
    notas: str
    lineas: list[PurchaseInvoiceItemRead]
