from datetime import date
from decimal import Decimal

from sqlmodel import SQLModel


class ReceiptItemLineCreate(SQLModel):
    item_id: int
    cantidad: Decimal
    # La unidad de venta del producto: "presentacion" (botellas) o una de su familia (historia 3y)
    unidad: str
    # El precio con que se vende, antes de impuesto (historia 4e)
    precio_unitario: Decimal


class ReceiptSheetLineCreate(SQLModel):
    ficha_tecnica_id: int
    cantidad: Decimal
    # El precio con que se vende, antes de impuesto (historia 4e)
    precio_unitario: Decimal


class ReceiptCreate(SQLModel):
    tercero_id: int
    # Un recibo necesita al menos una linea, de producto o de ficha (lo valida el servicio)
    lineas: list[ReceiptItemLineCreate] = []
    lineas_fichas: list[ReceiptSheetLineCreate] = []
    condicion: str = "contado"
    fecha_vencimiento: date | None = None
    notas: str = ""


class DueDateUpdate(SQLModel):
    """La fecha de vencimiento nueva de un recibo a credito (historia 14). Es obligatoria."""

    fecha_vencimiento: date


class PaymentCreate(SQLModel):
    """Un abono a un recibo a credito (historia 6). La fecha no llega: la pone el backend."""

    monto: Decimal
    nota: str = ""
    # Obligatorio (historia 6b): "Efectivo" o el nombre de un banco activo. Lo valida el servicio.
    medio: str
    numero_cuenta: str = ""
    referencia: str = ""


class ReceiptItemLineRead(SQLModel):
    id: int
    item_id: int
    descripcion: str
    cantidad: Decimal
    unidad: str
    precio_unitario: Decimal
    costo_unitario: Decimal
    costo_total: Decimal  # costo_unitario x cantidad, calculado (historia 4j)
    margen: Decimal | None  # % calculado; None si el precio es 0
    impuesto_porcentaje: Decimal
    total_linea: Decimal


class ReceiptSheetLineRead(SQLModel):
    id: int
    ficha_tecnica_id: int
    descripcion: str
    cantidad: Decimal
    precio_unitario: Decimal
    costo_unitario: Decimal
    costo_total: Decimal  # costo_unitario x cantidad, calculado (historia 4j)
    margen: Decimal | None  # % calculado; None si el precio es 0
    impuesto_porcentaje: Decimal
    total_linea: Decimal


class ReceiptPaymentRead(SQLModel):
    """Un pago activo del recibo, para su resumen de pago (historia 5c)."""

    fecha: date
    monto: Decimal
    falta: Decimal  # lo que quedaba por pagar justo despues de este pago, calculado
    medio: str
    numero_cuenta: str
    referencia: str


class ClientAccountRead(SQLModel):
    """La cuenta bancaria del cliente del recibo, para ofrecerla al abonar (historia 6b)."""

    banco: str  # el nombre del banco → "Bancolombia"
    numero_cuenta: str


class ReceiptRead(SQLModel):
    id: int
    tercero_id: int
    cliente_nombre: str
    # Los datos actuales del cliente, aunque este eliminado: van en el recibo impreso (historia 4k)
    cliente_documento: str
    cliente_email: str
    cliente_telefono: str
    cliente_direccion: str
    cliente_cuenta: ClientAccountRead | None  # None si el cliente no tiene cuenta
    numero: str
    fecha: date
    condicion: str
    fecha_vencimiento: date
    estado: str
    subtotal: Decimal
    impuestos_total: Decimal
    total: Decimal
    costo_total: Decimal  # suma del costo de las lineas, calculado (historia 4j)
    margen: Decimal | None  # % con el subtotal y el costo total; None si el subtotal es 0
    notas: str
    pagado: Decimal  # suma de los pagos activos, calculada (historia 5c)
    saldo: Decimal
    # Calculado, no se guarda (historia 5g): vencido = debe y su vencimiento ya paso
    vencido: bool
    pagos: list[ReceiptPaymentRead]  # los activos, del mas viejo al mas nuevo (historia 5c)
    lineas: list[ReceiptItemLineRead]
    lineas_fichas: list[ReceiptSheetLineRead]
