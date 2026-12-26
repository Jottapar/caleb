from sqlalchemy import Index, text
from sqlmodel import Field

from app.core.mixins import AuditMixin


class ExpenseType(AuditMixin, table=True):
    """Un tipo de gasto de una empresa, por ejemplo 'Marketing'. Cada empresa crea los suyos."""

    __tablename__ = "tipos_gasto"
    # El nombre no se repite en la empresa, sin distinguir mayusculas: tambien en la base
    # (decision del 2026-12-26)
    __table_args__ = (
        Index(
            "uq_tipos_gasto_empresa_nombre", "empresa_id", text("lower(nombre)"), unique=True
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    nombre: str = Field(max_length=55)  # no se repite por empresa, sin distinguir mayusculas (lo valida el servicio y la base)
    activo: bool = Field(default=True)
