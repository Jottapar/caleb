from datetime import date, datetime
from decimal import Decimal

from sqlmodel import SQLModel

from app.modules.third_parties.schemas import ThirdPartyAccountRead


class ExpenseCreate(SQLModel):
    # Los siete primeros son obligatorios: si falta uno, la peticion se rechaza (422)
    tipo_gasto_id: int
    tercero_id: int
    numero_documento: str
    descripcion: str
    monto: Decimal
    fecha: date
    condicion: str  # contado o credito; no se asume ninguna (historia 10e)
    # Solo se mira a credito, donde es obligatorio; a contado vence el mismo dia de `fecha`
    fecha_vencimiento: date | None = None


class ExpenseUpdate(SQLModel):
    """Lo que se corrige de un gasto (historia 10c). Solo cambia lo que llega. El numero de
    factura y la condicion no estan: el gasto queda como se creo."""

    tipo_gasto_id: int | None = None
    tercero_id: int | None = None
    descripcion: str | None = None
    monto: Decimal | None = None
    fecha: date | None = None
    # Solo se mira a credito; de contado el vencimiento sigue a la fecha
    fecha_vencimiento: date | None = None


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
    # La ruta del documento en el bucket ('' si no tiene). Cambia con cada documento nuevo: el front
    # la usa para saber si mostrar «Adjuntar» o «Ver documento», y como version en la URL.
    adjunto_ruta: str


class ExpensePaymentRead(SQLModel):
    """Un abono activo del gasto, para su resumen de pago (historia 9m). Igual que el de compras."""

    id: int  # para quitarlo desde el resumen (historia 9o)
    fecha: date
    monto: Decimal
    falta: Decimal  # lo que quedaba por pagar justo despues de este abono; calculado
    medio: str  # → "Efectivo", "Bancolombia"
    numero_cuenta: str  # '' si no se pago desde la cuenta del acreedor
    referencia: str


class ExpensePayableRead(ExpenseRead):
    """Un gasto a credito en «Cuentas por pagar» (historia 9i): el gasto con lo pagado y la deuda."""

    pagado: Decimal  # suma de los pagos activos, calculada
    saldo: Decimal  # la deuda: el monto menos lo pagado. Se calcula, no se guarda
    # Cuando se registro: el front lo usa para desempatar el orden junto a las compras
    created_at: datetime
    # La cuenta del acreedor, para ofrecerla al abonar (historia 9j). None si no tiene
    acreedor_cuenta: ThirdPartyAccountRead | None
    pagos: list[ExpensePaymentRead]  # los activos, del mas viejo al mas nuevo (historia 9m)
    # Vencido (historia 9k): todavia debe y su vencimiento es anterior a hoy en Colombia. Calculado
    vencido: bool


class ExpensePaymentCreate(SQLModel):
    """Un abono a un gasto a credito (historia 9j). La fecha no llega: la pone el backend."""

    monto: Decimal
    nota: str = ""
    # Obligatorio: "Efectivo", el nombre de un banco activo o el banco de la cuenta del acreedor.
    # Lo valida el servicio
    medio: str
    numero_cuenta: str = ""
    referencia: str = ""
