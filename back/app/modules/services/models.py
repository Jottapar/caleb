from decimal import Decimal

from sqlalchemy import Index, Numeric
from sqlmodel import Field

from app.core.mixins import AuditMixin


class Service(AuditMixin, table=True):
    """Mano de obra de una empresa. Solo tiene costo: no se vende sola ni mueve inventario."""

    __tablename__ = "servicios"
    # El codigo no se repite en la empresa, tambien en la base (decision del 2026-12-26)
    __table_args__ = (Index("uq_servicios_empresa_codigo", "empresa_id", "codigo", unique=True),)

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    codigo: str = Field(max_length=50)  # S0001, lo genera el servicio; unico por empresa
    nombre: str = Field(max_length=150)
    costo: Decimal = Field(sa_type=Numeric(14, 2), default=0)
    activo: bool = Field(default=True)
