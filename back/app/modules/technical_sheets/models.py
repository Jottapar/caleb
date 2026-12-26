from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, Index, Numeric
from sqlmodel import Field

from app.core.mixins import AuditMixin


class TechnicalSheet(AuditMixin, table=True):
    """Lo que se vende: un producto armado con insumos y mano de obra. Su costo no se guarda."""

    __tablename__ = "fichas_tecnicas"
    # El codigo no se repite en la empresa, tambien en la base (decision del 2026-12-26)
    __table_args__ = (
        Index("uq_fichas_tecnicas_empresa_codigo", "empresa_id", "codigo", unique=True),
    )

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    codigo: str = Field(max_length=50)  # F0001, lo genera el servicio; unico por empresa
    nombre: str = Field(max_length=150)
    precio_venta: Decimal = Field(sa_type=Numeric(14, 2), default=0)
    impuesto_id: int = Field(foreign_key="impuestos.id")
    # Falso: no va en un recibo, solo como hija de otra ficha. Una padre siempre se vende (7g)
    se_vende: bool = Field(default=True)
    # Ruta de la imagen dentro del bucket de R2 del entorno ('' si no tiene). La imagen no se
    # guarda aqui (historia 7c).
    imagen_ruta: str = Field(max_length=200, default="")
    activo: bool = Field(default=True)
    # Borrado logico (historia 7d): vacios mientras la ficha no este eliminada. `deleted_by_id` lo
    # llena solo la auditoria (core/audit.py). Son las unicas columnas que admiten vacio.
    deleted_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))
    deleted_by_id: int | None = Field(default=None, foreign_key="usuarios.id")


class TechnicalSheetItemLine(AuditMixin, table=True):
    """Un insumo de la ficha: cuanto consume UNA unidad de la ficha."""

    __tablename__ = "fichas_tecnicas_items"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    ficha_tecnica_id: int = Field(foreign_key="fichas_tecnicas.id")
    item_id: int = Field(foreign_key="items.id")  # solo items con es_insumo verdadero
    # La cantidad va en `unidad`, que es de la misma familia que la unidad del insumo
    # (250 g de una harina que esta en kg). Valores validos: app/core/units.py
    cantidad: Decimal = Field(sa_type=Numeric(14, 4))
    unidad: str = Field(max_length=20)


class TechnicalSheetServiceLine(AuditMixin, table=True):
    """La mano de obra de la ficha. Tabla aparte para no dejar item_id o servicio_id vacios."""

    __tablename__ = "fichas_tecnicas_servicios"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    ficha_tecnica_id: int = Field(foreign_key="fichas_tecnicas.id")
    servicio_id: int = Field(foreign_key="servicios.id")
    cantidad: Decimal = Field(sa_type=Numeric(14, 4), default=1)


class TechnicalSheetChildLine(AuditMixin, table=True):
    """Una ficha dentro de otra: cuanto de la hija lleva UNA unidad de la padre.

    Un solo nivel: una padre no puede ser hija de otra, una hija no puede llevar hijas y una
    ficha no se lleva a si misma (lo valida el servicio).
    """

    __tablename__ = "fichas_tecnicas_fichas"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    ficha_tecnica_id: int = Field(foreign_key="fichas_tecnicas.id")  # la padre
    ficha_hija_id: int = Field(foreign_key="fichas_tecnicas.id")  # la hija
    cantidad: Decimal = Field(sa_type=Numeric(14, 4), default=1)
