from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import DateTime, Index, Numeric, text
from sqlmodel import Field

from app.core.mixins import AuditMixin


class Expense(AuditMixin, table=True):
    """La factura de un acreedor por algo que no es costo (arriendo, pauta, intereses).

    La deuda no se guarda: es `monto` menos la suma de sus pagos activos en `pagos_gastos`.
    """

    __tablename__ = "gastos"
    # El acreedor no repite numero de factura, sin distinguir mayusculas: tambien en la base
    # (decision del 2026-12-26). Cuenta los eliminados: su numero sigue ocupado.
    __table_args__ = (
        Index(
            "uq_gastos_empresa_tercero_numero",
            "empresa_id",
            "tercero_id",
            text("lower(numero_documento)"),
            unique=True,
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    tipo_gasto_id: int = Field(foreign_key="tipos_gasto.id")
    tercero_id: int = Field(foreign_key="terceros.id")  # un tercero de tipo acreedor
    # El numero de la factura del acreedor; unico por empresa + acreedor (lo valida el servicio
    # y la base)
    numero_documento: str = Field(max_length=30)
    descripcion: str = Field(max_length=255)
    monto: Decimal = Field(sa_type=Numeric(14, 2))
    fecha: date  # la de la factura, escrita por el usuario; nunca posterior a hoy en Colombia
    # Valores validos (los valida el backend): contado, credito
    condicion: str = Field(max_length=20, default="contado")
    fecha_vencimiento: date  # de contado, igual a `fecha`
    # Ruta del documento en el bucket de R2; '' si no tiene (historia 10f)
    adjunto_ruta: str = Field(max_length=200, default="")
    # Identifica los gastos creados juntos por un recurrente; '' si no es recurrente (historia 10g)
    serie: str = Field(max_length=36, default="")
    # Borrado logico: vacios mientras no este eliminado; `deleted_by_id` lo llena la auditoria
    deleted_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))
    deleted_by_id: int | None = Field(default=None, foreign_key="usuarios.id")


class ExpensePayment(AuditMixin, table=True):
    """Un pago de un gasto: el de contado, o un abono de uno a credito. Igual que los de compras."""

    __tablename__ = "pagos_gastos"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    gasto_id: int = Field(foreign_key="gastos.id")
    monto: Decimal = Field(sa_type=Numeric(14, 2))
    fecha: date
    # Valores validos (los valida el backend): activo, anulado
    estado: str = Field(max_length=20, default="activo")
    nota: str = Field(max_length=255, default="")
    # 'Efectivo', el nombre de un banco activo (copia en texto) o 'Sin registrar' (pago de contado)
    medio: str = Field(max_length=100)
    numero_cuenta: str = Field(max_length=30, default="")  # copia de la cuenta del acreedor
    referencia: str = Field(max_length=100, default="")  # la del banco o la billetera
