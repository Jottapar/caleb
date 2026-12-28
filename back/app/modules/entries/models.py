from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import DateTime, Numeric
from sqlmodel import Field

from app.core.mixins import AuditMixin


class Entry(AuditMixin, table=True):
    """Plata que entro y no es una venta: un aporte de socio, un prestamo (historia 11).

    Siempre es plata que ya entro: no tiene estado ni vencimiento. Lo que todavia no llega se
    presupuesta en el flujo de caja.
    """

    __tablename__ = "entradas"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    tipo_entrada_id: int = Field(foreign_key="tipos_entrada.id")
    descripcion: str = Field(max_length=255, default="")  # opcional; '' si no tiene
    monto: Decimal = Field(sa_type=Numeric(14, 2))
    fecha: date  # cuando entro la plata, escrita por el usuario; nunca posterior a hoy en Colombia
    # 'Efectivo' o el nombre de un banco activo (copia en texto). Sin numero de cuenta.
    medio: str = Field(max_length=100)
    referencia: str = Field(max_length=100, default="")  # la del banco o la billetera; '' si no hay
    # Ruta del documento en el bucket de R2; '' si no tiene (historia 11g)
    adjunto_ruta: str = Field(max_length=200, default="")
    # Borrado logico: vacios mientras no este eliminado; `deleted_by_id` lo llena la auditoria
    deleted_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))
    deleted_by_id: int | None = Field(default=None, foreign_key="usuarios.id")
