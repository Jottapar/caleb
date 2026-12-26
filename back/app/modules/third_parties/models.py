from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, Index, text
from sqlmodel import Field, Relationship

from app.core.mixins import AuditMixin

if TYPE_CHECKING:
    from app.modules.banks.models import Bank


class ThirdParty(AuditMixin, table=True):
    """Un cliente, proveedor o acreedor de una empresa. `tipo` lo valida el servicio, no hay enum."""

    __tablename__ = "terceros"
    # El documento no se repite entre los no eliminados del mismo tipo: tambien en la base
    # (decision del 2026-12-26). Uno eliminado no bloquea su documento (historia 2l).
    __table_args__ = (
        Index(
            "uq_terceros_empresa_tipo_documento",
            "empresa_id",
            "tipo",
            "documento",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    # Valores validos (los valida el backend): cliente, proveedor, acreedor. No cambia despues de crearse.
    tipo: str = Field(max_length=20)
    nombre: str = Field(max_length=150)
    documento: str = Field(max_length=30, default="")
    email: str = Field(max_length=150, default="")
    telefono: str = Field(max_length=30, default="")
    direccion: str = Field(max_length=200, default="")
    activo: bool = Field(default=True)
    # Borrado logico (historia 2f): vacios mientras el tercero no este eliminado. Son las unicas
    # columnas que admiten vacio en el proyecto.
    deleted_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))
    deleted_by_id: int | None = Field(default=None, foreign_key="usuarios.id")

    # La tabla admite varias cuentas, pero en el MVP el servicio deja una sola.
    # delete-orphan: al quitar una cuenta de esta lista, se borra su fila; y al
    # borrar el tercero, se borran sus cuentas.
    cuentas_bancarias: list["ThirdPartyBankAccount"] = Relationship(
        sa_relationship_kwargs={"cascade": "all, delete-orphan"}
    )

    @property
    def cuenta_bancaria(self) -> "ThirdPartyBankAccount | None":
        """La unica cuenta del tercero en el MVP, o None si no tiene."""
        return self.cuentas_bancarias[0] if self.cuentas_bancarias else None


class ThirdPartyBankAccount(AuditMixin, table=True):
    """Datos bancarios de un tercero. Tabla aparte para que ninguna columna quede vacia:
    un tercero sin cuenta simplemente no tiene fila aqui."""

    __tablename__ = "terceros_cuentas_bancarias"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    tercero_id: int = Field(foreign_key="terceros.id")
    banco_id: int = Field(foreign_key="bancos.id")
    # Valores validos (los valida el backend): ahorros, corriente
    tipo_cuenta: str = Field(max_length=20)
    # Texto y no numero: una cuenta puede empezar por cero y nunca se suma
    numero_cuenta: str = Field(max_length=30)

    banco: "Bank" = Relationship()

    @property
    def banco_nombre(self) -> str:
        return self.banco.nombre
