from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import DateTime, Index, Numeric, text
from sqlmodel import Field

from app.core.mixins import AuditMixin


class PurchaseInvoice(AuditMixin, table=True):
    """Una factura de compra a un proveedor. `condicion` y `estado` los valida el servicio."""

    __tablename__ = "facturas_compra"
    # El proveedor no repite numero de factura, sin distinguir mayusculas: tambien en la base
    # (decision del 2026-12-26). Cuenta las canceladas y las eliminadas: su numero sigue ocupado.
    __table_args__ = (
        Index(
            "uq_facturas_compra_empresa_tercero_numero",
            "empresa_id",
            "tercero_id",
            text("lower(numero_documento)"),
            unique=True,
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    tercero_id: int = Field(foreign_key="terceros.id")  # el proveedor
    # El numero de la factura del proveedor; si no lo trae, el consecutivo FCC0001...
    # Unico por empresa + proveedor (lo valida el servicio y la base)
    numero_documento: str = Field(max_length=30)
    fecha: date  # hoy en Colombia al registrar; no se escribe a mano
    # Valores validos (los valida el backend): contado, credito
    condicion: str = Field(max_length=20, default="contado")
    fecha_vencimiento: date
    # Valores validos: emitido, anulado (no hay borradores)
    estado: str = Field(max_length=20, default="emitido")
    subtotal: Decimal = Field(sa_type=Numeric(14, 2), default=0)
    # Escrito a mano tal como viene en la factura: las lineas no llevan impuesto
    impuestos_total: Decimal = Field(sa_type=Numeric(14, 2), default=0)
    total: Decimal = Field(sa_type=Numeric(14, 2), default=0)
    notas: str = Field(max_length=255, default="")
    # Borrado logico (historia 8e): solo se elimina una compra cancelada, y eliminarla la oculta.
    # Vacios mientras no este eliminada; `deleted_by_id` lo llena solo la auditoria
    # (core/audit.py).
    deleted_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))
    deleted_by_id: int | None = Field(default=None, foreign_key="usuarios.id")


class PurchaseInvoiceItem(AuditMixin, table=True):
    """Un item de una factura de compra. Copia el nombre y el costo al momento de comprar."""

    __tablename__ = "facturas_compra_items"

    id: int | None = Field(default=None, primary_key=True)
    factura_compra_id: int = Field(foreign_key="facturas_compra.id")
    item_id: int = Field(foreign_key="items.id")
    descripcion: str = Field(max_length=150)
    cantidad: Decimal = Field(sa_type=Numeric(14, 4))
    # En que se compro: una unidad de la familia del producto, o 'presentacion'
    unidad: str = Field(max_length=20)
    # Antes de impuesto, por la unidad de la linea
    costo_unitario: Decimal = Field(sa_type=Numeric(14, 2))
    total_linea: Decimal = Field(sa_type=Numeric(14, 2))  # cantidad x costo_unitario
    # Borrado logico (historia 8n): corregir la compra marca sus lineas viejas y crea las nuevas.
    # Vacios mientras la linea este viva; `deleted_by_id` lo llena solo la auditoria
    # (core/audit.py).
    deleted_at: datetime | None = Field(default=None, sa_type=DateTime(timezone=True))
    deleted_by_id: int | None = Field(default=None, foreign_key="usuarios.id")


class AccountPayablePayment(AuditMixin, table=True):
    """Un pago a una factura de compra. La deuda no se guarda: es `facturas_compra.total` menos
    la suma de estos con estado `activo`. Por ahora solo lo crea el pago automatico de una compra
    de contado."""

    __tablename__ = "pagos_cuentas_por_pagar"

    id: int | None = Field(default=None, primary_key=True)
    empresa_id: int = Field(foreign_key="empresas.id")
    factura_compra_id: int = Field(foreign_key="facturas_compra.id")
    monto: Decimal = Field(sa_type=Numeric(14, 2))
    fecha: date
    # Valores validos (los valida el backend): activo, anulado. Al cancelar la compra (historia 8k)
    # sus pagos pasan a anulado: no se borran y dejan de contar para la deuda.
    estado: str = Field(max_length=20, default="activo")
    nota: str = Field(max_length=255, default="")
    # Medio de pago (historia 9f): copia en texto, no referencia al catalogo. Valores validos (los
    # valida el backend): "Efectivo", el nombre de un banco activo, o "Sin registrar" (pagos de
    # antes de la 9f y pago de contado; nadie lo elige).
    medio: str = Field(max_length=100)
    numero_cuenta: str = Field(max_length=30, default="")  # copia de la cuenta del proveedor
    referencia: str = Field(max_length=100, default="")
