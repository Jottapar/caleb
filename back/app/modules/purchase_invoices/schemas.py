from datetime import date, datetime
from decimal import Decimal

from sqlmodel import SQLModel

from app.modules.items.schemas import ItemBase
from app.modules.third_parties.schemas import ThirdPartyAccountRead


class PurchaseInvoiceItemCreate(SQLModel):
    # Un producto que ya existe (item_id) o uno nuevo de esta compra (item_nuevo, su posicion en
    # `items_nuevos`, desde 0), nunca los dos. Dos lineas pueden apuntar al mismo nuevo.
    item_id: int | None = None
    item_nuevo: int | None = None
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
    # Los productos que se crean desde la compra (historia 8g), con la compra y en su transaccion
    items_nuevos: list[ItemBase] = []


class PurchaseInvoiceUpdate(SQLModel):
    """Lo que se corrige de una compra: el encabezado (historia 8d) y las lineas y el impuesto
    (historia 8n). Solo cambia lo que llega. El numero de factura no esta: no se edita, porque
    identifica la compra (decision 7 del 2026-12-18)."""

    tercero_id: int | None = None
    notas: str | None = None
    impuestos_total: Decimal | None = None
    lineas: list[PurchaseInvoiceItemCreate] | None = None
    # Historia 8o: contado o credito, y el vencimiento (solo a credito)
    condicion: str | None = None
    fecha_vencimiento: date | None = None


class PurchasePaymentCreate(SQLModel):
    """Un abono a una compra a credito (historia 9b). La fecha no llega: la pone el backend."""

    monto: Decimal
    nota: str = ""
    # Obligatorio (historia 9f): "Efectivo" o el nombre de un banco activo. Lo valida el servicio.
    medio: str
    numero_cuenta: str = ""
    referencia: str = ""


class PurchaseInvoicePaymentRead(SQLModel):
    """Un pago activo de la compra, para su resumen de pago (historia 9c)."""

    id: int  # para quitarlo desde el resumen (historia 9o)
    fecha: date
    monto: Decimal
    falta: Decimal  # lo que quedaba por pagar justo despues de este pago, calculado
    medio: str  # historia 9f
    numero_cuenta: str
    referencia: str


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
    # La cuenta del proveedor, para ofrecerla al abonar (historia 9f). None si no tiene
    proveedor_cuenta: ThirdPartyAccountRead | None
    numero_documento: str
    fecha: date
    condicion: str
    fecha_vencimiento: date
    estado: str
    subtotal: Decimal
    impuestos_total: Decimal
    total: Decimal
    notas: str
    pagado: Decimal  # suma de los pagos activos, calculada (historia 9c)
    # La deuda (historia 9): el total menos la suma de los pagos activos. Se calcula, no se guarda
    saldo: Decimal
    # Vencida (historia 9g): todavia debe y su vencimiento es anterior a hoy en Colombia. Calculado
    vencida: bool
    pagos: list[PurchaseInvoicePaymentRead]  # los activos, del mas viejo al mas nuevo (historia 9c)
    # Cuando se registro (historia 9i): el front lo usa para desempatar el orden junto a los gastos
    created_at: datetime
    lineas: list[PurchaseInvoiceItemRead]
