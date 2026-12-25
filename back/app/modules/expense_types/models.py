from sqlmodel import Field

from app.core.mixins import AuditMixin


class ExpenseType(AuditMixin, table=True):
    """Un tipo de gasto de una empresa, por ejemplo 'Marketing'. Cada empresa crea los suyos."""

    __tablename__ = "tipos_gasto"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    nombre: str = Field(max_length=55)  # no se repite por empresa, sin distinguir mayusculas (lo valida el servicio)
    activo: bool = Field(default=True)
