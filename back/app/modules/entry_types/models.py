from sqlalchemy import Index, text
from sqlmodel import Field

from app.core.mixins import AuditMixin


class EntryType(AuditMixin, table=True):
    """Un tipo de entrada de una empresa, por ejemplo 'Préstamo'. Cada empresa crea los suyos.

    Se borra fisicamente, como los tipos de gasto (decision del 2026-12-28): por eso no tiene
    `deleted_at` ni `deleted_by_id`.
    """

    __tablename__ = "tipos_entrada"
    # El nombre no se repite en la empresa, sin distinguir mayusculas: tambien en la base
    __table_args__ = (
        Index(
            "uq_tipos_entrada_empresa_nombre", "empresa_id", text("lower(nombre)"), unique=True
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    nombre: str = Field(max_length=50)  # no se repite por empresa, sin distinguir mayusculas (lo valida el servicio y la base)
    activo: bool = Field(default=True)
