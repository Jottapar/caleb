from decimal import Decimal

from sqlmodel import SQLModel


class SheetItemLineCreate(SQLModel):
    item_id: int
    cantidad: Decimal
    unidad: str


class SheetServiceLineCreate(SQLModel):
    servicio_id: int
    cantidad: Decimal = Decimal(1)


class SheetChildLineCreate(SQLModel):
    ficha_hija_id: int
    cantidad: Decimal  # cuanto de la hija lleva UNA unidad de la padre; obligatoria


class TechnicalSheetCreate(SQLModel):
    nombre: str
    impuesto_id: int
    precio_venta: Decimal = Decimal(0)
    # Verdadero si no llega: la regla de negocio lo define asi (historia 7g)
    se_vende: bool = True
    # Una ficha necesita al menos una linea, de insumo, de servicio o de otra ficha
    # (lo valida el servicio)
    insumos: list[SheetItemLineCreate] = []
    servicios: list[SheetServiceLineCreate] = []
    fichas: list[SheetChildLineCreate] = []


class TechnicalSheetUpdate(TechnicalSheetCreate):
    """Editar manda la ficha completa, como crear, pero `se_vende` es obligatorio.

    El «verdadero por defecto» de la regla es solo al crear, y al editar la API no completa lo que
    falta. Si no, una edicion que no lo trae volveria a vender una ficha que no se vende."""

    se_vende: bool


class TechnicalSheetActiveUpdate(SQLModel):
    activo: bool


class SheetItemLineRead(SQLModel):
    item_id: int
    codigo: str
    nombre: str
    cantidad: Decimal
    unidad: str  # en la que se escribio la cantidad
    unidad_insumo: str  # en la que estan el costo y las existencias del insumo, para convertir
    costo_unitario: Decimal  # el costo actual del insumo, no una copia


class SheetServiceLineRead(SQLModel):
    servicio_id: int
    codigo: str
    nombre: str
    cantidad: Decimal
    costo_unitario: Decimal  # el costo actual del servicio, no una copia


class SheetChildLineRead(SQLModel):
    ficha_hija_id: int
    codigo: str
    nombre: str
    cantidad: Decimal
    costo_unitario: Decimal  # el costo actual de la hija, calculado con sus propias lineas


class TechnicalSheetRead(SQLModel):
    id: int
    codigo: str
    nombre: str
    precio_venta: Decimal
    impuesto_id: int
    se_vende: bool
    activo: bool
    # La ruta de la imagen ('' si no tiene). Cambia con cada imagen nueva: el front la usa como
    # version en la URL de la miniatura.
    imagen_ruta: str
    costo: Decimal  # calculado: suma de (costo x cantidad) de insumos, servicios y fichas hijas
    # El mismo costo con 4 decimales, como lo copia el recibo al vender (para el carrito)
    costo_unidad: Decimal
    insumos: list[SheetItemLineRead]
    servicios: list[SheetServiceLineRead]
    fichas: list[SheetChildLineRead]
