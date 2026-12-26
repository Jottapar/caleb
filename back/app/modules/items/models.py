from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import DateTime, Index, Numeric, text
from sqlmodel import Field, SQLModel

from app.core.mixins import AuditMixin, utc_now
from app.core.units import to_item_unit


FOUR_DECIMALS = Decimal("0.0001")


def bought_by_package(presentacion: str, contenido: Decimal) -> bool:
    """Por empaque si tiene nombre de empaque o su contenido no es 1; si no, por su medida.
    La misma regla del formulario (decision del 2026-12-17). Recibe los datos y no el Item para
    servir tambien al producto nuevo de una compra, que todavia no esta guardado (historia 8c)."""
    return presentacion != "" or contenido != 1


class Item(AuditMixin, table=True):
    """Un producto del inventario de una empresa. `se_vende`/`es_insumo` los valida el servicio."""

    __tablename__ = "items"
    # Unicos en la empresa, tambien en la base (decision del 2026-12-26). El del fabricante no
    # cuenta los vacios: muchos productos no traen codigo de barras.
    __table_args__ = (
        Index("uq_items_empresa_codigo", "empresa_id", "codigo", unique=True),
        Index(
            "uq_items_empresa_codigo_fabricante",
            "empresa_id",
            "codigo_fabricante",
            unique=True,
            postgresql_where=text("codigo_fabricante <> ''"),
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    codigo: str = Field(max_length=50)
    # Codigo de barras del fabricante (EAN, UPC), opcional: '' si no tiene (historia 3v).
    # Solo numeros (lo valida el servicio) y unico por empresa, contando los eliminados (lo valida
    # el servicio y la base).
    codigo_fabricante: str = Field(max_length=50, default="")
    # La casilla «No trae codigo de barras» (historia 3w): el codigo del fabricante es obligatorio
    # salvo que este marcada, y no puede estar marcada si hay codigo (lo valida el servicio).
    sin_codigo_fabricante: bool = Field(default=False)
    nombre: str = Field(max_length=150)
    # Valores validos (los valida el servicio): mg, g, kg, lb, ml, l, cm, m, und (app/core/units.py).
    # No se edita nunca: cambiaria el significado de las existencias y del historial.
    unidad: str = Field(max_length=20, default="und")
    # Cuanto trae el producto, en su unidad (un frasco de 250 ml). Mayor a cero (lo valida el servicio).
    contenido: Decimal = Field(sa_type=Numeric(14, 4), default=1)
    # El nombre del empaque con que se compra (botella, rollo): solo para mostrar texto («12
    # botellas»), no entra en ningun calculo. '' = se compra por medida (decision del 2026-12-17).
    presentacion: str = Field(max_length=30, default="")
    # Lo que cuesta el contenido, tal como lo escribio el usuario ($19.000 los 250 ml)
    costo: Decimal = Field(sa_type=Numeric(14, 2), default=0)
    # Como se vende (historia 3y): "presentacion" (su empaque) o una unidad de la familia de `unidad`.
    unidad_venta: str = Field(max_length=20)
    # El precio de una `unidad_venta`, tal como lo escribio el usuario ($50.000 la botella)
    precio_venta: Decimal = Field(sa_type=Numeric(14, 2), default=0)
    impuesto_id: int = Field(foreign_key="impuestos.id")
    se_vende: bool = Field(default=True)
    es_insumo: bool = Field(default=False)
    # Ruta de la imagen dentro del bucket de R2 del entorno ('' si no tiene). La imagen no se guarda aqui.
    imagen_ruta: str = Field(max_length=200, default="")
    activo: bool = Field(default=True)
    # Borrado logico (historia 3h): vacios mientras el producto no este eliminado. `deleted_by_id` lo
    # llena solo la auditoria (core/audit.py). Son las unicas columnas que admiten vacio en el proyecto.
    deleted_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))
    deleted_by_id: int | None = Field(default=None, foreign_key="usuarios.id")

    @property
    def costo_unidad(self) -> Decimal:
        """El costo de una unidad del producto (1 ml): se calcula, no se guarda (historia 3s).
        Todo lo que use el costo del producto parte de aqui, nunca de `costo`."""
        return self.costo / self.contenido

    @property
    def costo_unidad_redondeado(self) -> Decimal:
        """El costo de una unidad con 4 decimales, para mostrarlo y para copiarlo en un movimiento.
        Redondea la mitad hacia arriba, como Postgres, para que la pantalla y el movimiento
        digan lo mismo. Los calculos (el costo de una ficha) usan `costo_unidad`, sin redondear."""
        return self.costo_unidad.quantize(FOUR_DECIMALS, rounding=ROUND_HALF_UP)

    @property
    def se_compra_por_empaque(self) -> bool:
        return bought_by_package(self.presentacion, self.contenido)

    @property
    def costo_unidad_venta(self) -> Decimal:
        """El costo de una `unidad_venta` con 4 decimales (historia 3y): el de una botella ($25.000)
        o el de una libra de una harina en kg ($2.000). Es el que copia la linea del recibo, para
        que el margen compare precio y costo de lo mismo. Se calcula, no se guarda."""
        por_unidad_venta = to_item_unit(Decimal(1), self.unidad_venta, self.unidad, self.contenido)
        return (self.costo_unidad * por_unidad_venta).quantize(
            FOUR_DECIMALS, rounding=ROUND_HALF_UP
        )


class InventoryMovement(AuditMixin, table=True):
    """Una entrada o salida de un item. El stock no se guarda: se calcula sumando estas filas."""

    __tablename__ = "movimientos_inventario"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    item_id: int = Field(foreign_key="items.id")
    # Valores validos (los valida el servicio): entrada, salida, ajuste
    tipo: str = Field(max_length=20)
    cantidad: Decimal = Field(sa_type=Numeric(14, 4))
    # El costo de una unidad del producto al momento del movimiento, con 4 decimales (historia 3s)
    costo_unitario: Decimal = Field(sa_type=Numeric(14, 4), default=0)
    # Valores validos: compra, recibo, ajuste_manual
    origen: str = Field(max_length=20)
    origen_id: int
    fecha: datetime = Field(default_factory=utc_now, sa_type=DateTime(timezone=True))
    nota: str = Field(max_length=255, default="")
