from decimal import Decimal

from sqlmodel import SQLModel


class ItemCreate(SQLModel):
    nombre: str
    impuesto_id: int
    contenido: Decimal
    codigo: str | None = None
    unidad: str = "und"
    costo: Decimal = Decimal(0)
    precio_venta: Decimal = Decimal(0)
    se_vende: bool = True
    es_insumo: bool = False
    cantidad_inicial: Decimal = Decimal(0)


class ItemUpdate(SQLModel):
    nombre: str | None = None
    codigo: str | None = None
    contenido: Decimal | None = None
    costo: Decimal | None = None
    precio_venta: Decimal | None = None
    impuesto_id: int | None = None
    se_vende: bool | None = None
    es_insumo: bool | None = None
    activo: bool | None = None


class StockMovementCreate(SQLModel):
    cantidad: Decimal


class StockMovementLine(SQLModel):
    item_id: int
    cantidad: Decimal


class BulkStockMovementCreate(SQLModel):
    lineas: list[StockMovementLine]


class ItemRead(SQLModel):
    id: int
    codigo: str
    nombre: str
    unidad: str
    contenido: Decimal
    costo: Decimal
    # El costo de una unidad (costo / contenido), con 4 decimales. Calculado, no guardado.
    costo_unidad: Decimal
    precio_venta: Decimal
    impuesto_id: int
    se_vende: bool
    es_insumo: bool
    activo: bool
    # La ruta de la imagen ('' si no tiene). Cambia con cada imagen nueva: el front la usa como
    # version en la URL de la miniatura, para que el navegador no muestre la vieja guardada en cache.
    imagen_ruta: str
    existencias: Decimal
