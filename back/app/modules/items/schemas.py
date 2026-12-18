from decimal import Decimal

from sqlmodel import SQLModel


class ItemBase(SQLModel):
    """Los datos de un producto nuevo. Lo usan crear un producto y la compra que trae uno nuevo
    (historia 8g); la compra no tiene cantidad inicial: lo que entra es la cantidad de la linea."""

    nombre: str
    impuesto_id: int
    contenido: Decimal
    unidad: str = "und"
    # El nombre del empaque (botella, rollo); '' si se compra por medida. Solo texto.
    presentacion: str = ""
    costo: Decimal = Decimal(0)
    # Como se vende: "presentacion" o una unidad de la familia (historia 3y). El precio va por ella.
    unidad_venta: str
    precio_venta: Decimal = Decimal(0)
    se_vende: bool = True
    es_insumo: bool = False
    codigo_fabricante: str = ""
    sin_codigo_fabricante: bool = False


class ItemCreate(ItemBase):
    cantidad_inicial: Decimal = Decimal(0)
    # En que viene la cantidad inicial: "presentacion" (12 botellas) o una unidad de la familia
    # del producto. Obligatoria, tambien con cantidad 0: la API no la supone (decision del 2026-12-17).
    unidad_inicial: str


class ItemUpdate(SQLModel):
    nombre: str | None = None
    contenido: Decimal | None = None
    # Sin `| None`, como el codigo: un null se rechaza (422) y, si no llega, no cambia.
    presentacion: str = ""
    costo: Decimal | None = None
    # Sin `| None`: un null se rechaza (422). Si no llega, no cambia (historia 3y).
    unidad_venta: str = ""
    precio_venta: Decimal | None = None
    impuesto_id: int | None = None
    se_vende: bool | None = None
    es_insumo: bool | None = None
    activo: bool | None = None
    # Sin `| None`: un null se rechaza (422). Para quitarlo se manda "". Si no llega, no cambia.
    codigo_fabricante: str = ""
    # Igual que el codigo: un null se rechaza, y si no llega no cambia (activar no lo manda).
    sin_codigo_fabricante: bool = False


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
    codigo_fabricante: str
    sin_codigo_fabricante: bool
    nombre: str
    unidad: str
    contenido: Decimal
    presentacion: str
    costo: Decimal
    # El costo de una unidad (costo / contenido), con 4 decimales. Calculado, no guardado.
    costo_unidad: Decimal
    unidad_venta: str
    # El costo de una unidad de venta (una botella), con 4 decimales. Calculado, no guardado (3y).
    costo_unidad_venta: Decimal
    precio_venta: Decimal
    impuesto_id: int
    se_vende: bool
    es_insumo: bool
    activo: bool
    # La ruta de la imagen ('' si no tiene). Cambia con cada imagen nueva: el front la usa como
    # version en la URL de la miniatura, para que el navegador no muestre la vieja guardada en cache.
    imagen_ruta: str
    existencias: Decimal
    # Las existencias en lo que se compra (12 botellas, 2 rollos) y en lo que se vende (100 m),
    # con dos decimales. Calculadas, no guardadas (historia 3y).
    existencias_compra: Decimal
    existencias_venta: Decimal
