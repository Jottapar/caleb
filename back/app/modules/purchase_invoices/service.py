from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.core.database import save_or_raise
from app.core.dates import today_in_colombia
from app.core.decimals import round_two_decimals
from app.core.errors import BusinessError, NotFoundError
from app.core.logger import logger
from app.core.mixins import utc_now
from app.core.units import PRESENTATION, to_item_unit
from app.core.validators import validate_no_thousands_separator
from app.modules.banks.service import is_active_bank
from app.modules.companies.service import lock_company
from app.modules.items import service as items_service
from app.modules.items.models import InventoryMovement, Item, bought_by_package
from app.modules.items.schemas import ItemBase
from app.modules.purchase_invoices.models import (
    AccountPayablePayment,
    PurchaseInvoice,
    PurchaseInvoiceItem,
)
from app.modules.purchase_invoices.schemas import (
    PurchaseInvoiceCreate,
    PurchaseInvoiceItemCreate,
    PurchaseInvoiceItemRead,
    PurchaseInvoicePaymentRead,
    PurchaseInvoiceRead,
    PurchaseInvoiceUpdate,
    PurchasePaymentCreate,
)
from app.modules.third_parties.models import ThirdParty, ThirdPartyBankAccount
from app.modules.third_parties.service import (
    active_third_parties,
    is_third_party_account,
    third_party_account,
)

# Prefijo del consecutivo que pone Caleb cuando la factura no trae numero (decision del 2026-12-14)
FCC_PREFIX = "FCC"
VALID_CONDITIONS = {"contado", "credito"}
# Lo que cabe en cada columna: mas largo, la base lo rechazaria con un error 500
MAX_NUMBER_LENGTH = 30
MAX_NOTES_LENGTH = 255
# La nota de un abono (historia 9b): la columna `pagos_cuentas_por_pagar.nota` es varchar(255)
MAX_PAYMENT_NOTE_LENGTH = 255
# La referencia de un abono (historia 9f): la columna `pagos_cuentas_por_pagar.referencia` es
# varchar(100)
MAX_PAYMENT_REFERENCE_LENGTH = 100
# El medio del pago de contado, que se crea solo: todavia no se pide (historia 9f). Nadie lo elige.
SIN_REGISTRAR = "Sin registrar"
# El medio de un abono que no fue por banco (historia 9f)
CASH = "Efectivo"


def _round_cost(costo: Decimal) -> Decimal:
    """El costo de una unidad del producto lleva 4 decimales, como en el movimiento (historia 3s)."""
    return costo.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def _next_fcc(session: Session, empresa_id: int) -> str:
    """El consecutivo de la empresa para una factura sin numero: el FCC mas alto que ya existe
    mas 1. Se toma el mas alto y no se cuentan las compras, para no repetir un FCC que alguien
    escribio a mano (FCC0005 escrito a mano → el siguiente es FCC0006).

    Antes de leer, bloquea la empresa: dos compras sin numero a la vez no salen con el mismo FCC."""
    lock_company(session, empresa_id)
    numeros = session.exec(
        select(PurchaseInvoice.numero_documento).where(
            PurchaseInvoice.empresa_id == empresa_id,
            PurchaseInvoice.numero_documento.istartswith(FCC_PREFIX),
        )
    ).all()
    # Solo cuentan los que despues de "FCC" tienen solo digitos: "FCC-A1" no es un consecutivo
    consecutivos = [int(n[len(FCC_PREFIX) :]) for n in numeros if n[len(FCC_PREFIX) :].isdigit()]
    return f"{FCC_PREFIX}{max(consecutivos, default=0) + 1:04d}"


def _get_item_for_line(session: Session, item_id: int, empresa_id: int) -> Item:
    # active_items(): un producto eliminado se trata como inexistente en una compra nueva.
    # Se compran productos e insumos por igual: no se mira `se_vende` ni `es_insumo`.
    item = session.exec(
        items_service.active_items().where(Item.id == item_id, Item.empresa_id == empresa_id)
    ).first()
    if not item:
        raise NotFoundError("Producto", item_id)
    if not item.activo:
        raise BusinessError(f"El producto {item.nombre} esta inactivo")
    return item


def _validate_supplier(session: Session, tercero_id: int, empresa_id: int) -> None:
    # active_third_parties(): un proveedor eliminado se trata como inexistente en una compra nueva
    tercero = session.exec(
        active_third_parties().where(
            ThirdParty.id == tercero_id, ThirdParty.empresa_id == empresa_id
        )
    ).first()
    if not tercero:
        raise NotFoundError("Proveedor", tercero_id)
    if tercero.tipo != "proveedor":
        raise BusinessError("El tercero de la compra debe ser un proveedor")
    if not tercero.activo:
        raise BusinessError(f"El proveedor {tercero.nombre} esta inactivo")


def _validate_number_not_repeated(
    session: Session, empresa_id: int, tercero_id: int, numero_documento: str
) -> None:
    """Un proveedor no repite numero de factura; dos proveedores distintos si pueden."""
    if _number_taken(session, empresa_id, tercero_id, numero_documento):
        raise _repeated_number(numero_documento)


def _number_taken(
    session: Session, empresa_id: int, tercero_id: int, numero_documento: str
) -> bool:
    """¿El proveedor ya tiene una compra con ese numero? Sin distinguir mayusculas: "FAC-12" y
    "fac-12" son la misma factura. Cuenta las canceladas y las eliminadas."""
    repetida = session.exec(
        select(PurchaseInvoice.id).where(
            PurchaseInvoice.empresa_id == empresa_id,
            PurchaseInvoice.tercero_id == tercero_id,
            func.lower(PurchaseInvoice.numero_documento) == numero_documento.lower(),
        )
    ).first()
    return repetida is not None


def _repeated_number(numero_documento: str) -> BusinessError:
    """El error de un numero repetido: el mismo si lo encuentra la busqueda o si lo frena la base."""
    return BusinessError(f"Ya registraste la factura {numero_documento} de este proveedor")


def _save(session: Session, invoice: PurchaseInvoice, commit: bool) -> None:
    """Guarda la compra; si la base frena su numero, el mismo mensaje de la busqueda. Atrapa
    tambien el FCC: la columna es una sola, y un FCC escrito a mano puede chocar con uno generado."""
    save_or_raise(
        session,
        "uq_facturas_compra_empresa_tercero_numero",
        _repeated_number(invoice.numero_documento),
        commit,
    )


def _validate_new_codes_not_repeated(nuevos: list[ItemBase]) -> None:
    """Dos productos nuevos de la misma compra no comparten codigo del fabricante. Contra la base
    ya los valido `validate_new_item`, pero entre ellos no: ninguno esta guardado todavia."""
    vistos = set()
    for nuevo in nuevos:
        codigo = nuevo.codigo_fabricante.strip()
        if codigo in vistos:
            raise BusinessError(
                f"Dos productos nuevos de la compra tienen el codigo de barras del fabricante {codigo}"
            )
        if codigo:
            vistos.add(codigo)


def _validate_condition(condicion: str, fecha_vencimiento: date | None, fecha_compra: date) -> None:
    """La condicion y el vencimiento, al registrar y al cambiarlos (historia 8o): contado o
    credito, y a credito un vencimiento obligatorio que no sea anterior a la fecha de la compra.
    A contado el vencimiento no se mira: es la fecha de la compra."""
    if condicion not in VALID_CONDITIONS:
        raise BusinessError(f"Condicion invalida: {condicion}")
    if condicion == "credito" and fecha_vencimiento is None:
        raise BusinessError("La fecha de vencimiento es obligatoria en una compra a credito")
    if condicion == "credito" and fecha_vencimiento < fecha_compra:
        raise BusinessError("La fecha de vencimiento no puede ser anterior a la fecha de la compra")


def _validate_line(linea: PurchaseInvoiceItemCreate, producto: Item | ItemBase) -> None:
    """Lo que toda linea de compra cumple, al registrar y al corregir (historia 8n): cantidad y
    costo mayores que 0, y la unidad en como se compra el producto."""
    if linea.cantidad <= 0:
        raise BusinessError("La cantidad de cada linea debe ser mayor a cero")
    # A diferencia del recibo (donde el 0 es un regalo), una compra a costo 0 no se acepta
    if linea.costo_unitario <= 0:
        raise BusinessError("El costo de cada linea debe ser mayor a cero")
    # La linea va fija en como se compra el producto, sin elegir unidad (historia 8c)
    presentacion = producto.presentacion.strip()
    if bought_by_package(presentacion, producto.contenido):
        unidad_compra, como_se_compra = PRESENTATION, presentacion or PRESENTATION
    else:
        unidad_compra, como_se_compra = producto.unidad, producto.unidad
    if linea.unidad != unidad_compra:
        raise BusinessError(
            f"{producto.nombre} se compra por {como_se_compra}; "
            f"la linea no puede ir en «{linea.unidad}»"
        )


def create_purchase_invoice(
    session: Session, empresa_id: int, data: PurchaseInvoiceCreate
) -> PurchaseInvoiceRead:
    # Primero se valida todo, sin escribir nada: si algo falla, no queda nada a medias
    fecha = today_in_colombia()
    if not data.lineas:
        raise BusinessError("La compra debe tener al menos una linea")
    _validate_condition(data.condicion, data.fecha_vencimiento, fecha)
    # El 0 se permite: una compra sin IVA
    if data.impuestos_total < 0:
        raise BusinessError("El impuesto de la compra no puede ser negativo")
    if len(data.notas) > MAX_NOTES_LENGTH:
        raise BusinessError(f"Las notas no pueden tener mas de {MAX_NOTES_LENGTH} caracteres")
    _validate_supplier(session, data.tercero_id, empresa_id)

    # Sin los espacios de los extremos; vacio, se le pondra el consecutivo FCC (que nunca se repite)
    numero_escrito = data.numero_documento.strip()
    if len(numero_escrito) > MAX_NUMBER_LENGTH:
        raise BusinessError(
            f"El numero de factura no puede tener mas de {MAX_NUMBER_LENGTH} caracteres"
        )
    if numero_escrito:
        _validate_number_not_repeated(session, empresa_id, data.tercero_id, numero_escrito)

    # Los productos nuevos se validan como en Productos, pero todavia no se guardan
    for nuevo in data.items_nuevos:
        items_service.validate_new_item(session, empresa_id, nuevo)
    _validate_new_codes_not_repeated(data.items_nuevos)

    # Cada linea con su producto: el Item si ya existe, o los datos del nuevo mientras no se guarda
    products_by_line: list[tuple[PurchaseInvoiceItemCreate, Item | ItemBase]] = []
    for linea in data.lineas:
        if (linea.item_id is None) == (linea.item_nuevo is None):
            raise BusinessError(
                "Cada linea debe traer un producto que ya existe o uno nuevo, pero no los dos"
            )
        if linea.item_nuevo is None:
            producto = _get_item_for_line(session, linea.item_id, empresa_id)
        # Sin el 0 <= ..., un -1 tomaria el ultimo producto nuevo de la lista
        elif 0 <= linea.item_nuevo < len(data.items_nuevos):
            producto = data.items_nuevos[linea.item_nuevo]
        else:
            raise BusinessError("Una linea apunta a un producto nuevo que no viene en la compra")
        _validate_line(linea, producto)
        products_by_line.append((linea, producto))

    # Un producto nuevo sin linea quedaria creado sin haberlo comprado
    usados = {linea.item_nuevo for linea in data.lineas}
    if any(posicion not in usados for posicion in range(len(data.items_nuevos))):
        raise BusinessError("Cada producto nuevo debe ir en al menos una linea de la compra")

    # Validado todo, se escribe. Nada se confirma hasta el commit del final: si algo falla, no
    # queda ni la compra ni los productos nuevos (decision «Compra con item nuevo»).
    nuevos = [items_service.add_new_item(session, empresa_id, nuevo) for nuevo in data.items_nuevos]
    items_by_line = [
        (linea, nuevos[linea.item_nuevo] if linea.item_nuevo is not None else producto)
        for linea, producto in products_by_line
    ]

    numero_documento = numero_escrito or _next_fcc(session, empresa_id)
    invoice = PurchaseInvoice(
        empresa_id=empresa_id,
        tercero_id=data.tercero_id,
        numero_documento=numero_documento,
        fecha=fecha,
        condicion=data.condicion,
        # De contado vence el mismo dia de la compra; a credito, la fecha que se escribio
        fecha_vencimiento=data.fecha_vencimiento if data.condicion == "credito" else fecha,
        estado="emitido",
        impuestos_total=data.impuestos_total,
        notas=data.notas,
    )
    session.add(invoice)
    _save(session, invoice, commit=False)

    subtotal = Decimal(0)
    for linea, item in items_by_line:
        total_linea = round_two_decimals(linea.cantidad * linea.costo_unitario)
        session.add(
            PurchaseInvoiceItem(
                factura_compra_id=invoice.id,
                item_id=item.id,
                descripcion=item.nombre,
                cantidad=linea.cantidad,
                unidad=linea.unidad,
                costo_unitario=linea.costo_unitario,
                total_linea=total_linea,
            )
        )
        # Las existencias van siempre en la unidad del producto
        session.add(
            InventoryMovement(
                empresa_id=empresa_id,
                item_id=item.id,
                tipo="entrada",
                cantidad=to_item_unit(linea.cantidad, linea.unidad, item.unidad, item.contenido),
                # Lo que costo 1 unidad del producto (1 g, 1 ml) en esta compra: $7.777 la lb
                # son $15,554 el g. Se redondea solo al final.
                costo_unitario=_round_cost(
                    linea.costo_unitario
                    / to_item_unit(Decimal(1), linea.unidad, item.unidad, item.contenido)
                ),
                origen="compra",
                origen_id=invoice.id,
            )
        )
        # El producto toma el ultimo costo de compra (historia 8c). La linea va en como se compra,
        # asi que su costo ya es el del empaque (o la medida): se copia tal cual. Las lineas se
        # recorren en orden, asi que si el producto viene en varias, gana la ultima.
        item.costo = linea.costo_unitario
        session.add(item)
        subtotal += total_linea

    invoice.subtotal = subtotal
    invoice.total = subtotal + data.impuestos_total
    session.add(invoice)

    if data.condicion == "contado":
        # Sin este pago, el flujo de caja veria como deuda una compra que ya se pago
        session.add(
            AccountPayablePayment(
                empresa_id=empresa_id,
                factura_compra_id=invoice.id,
                monto=invoice.total,
                fecha=fecha,
                nota="Pago de contado",
                # Al pagar de contado no se pide el medio todavia (historia 9f)
                medio=SIN_REGISTRAR,
            )
        )

    session.commit()
    return _with_lines(session, invoice)


def active_purchase_lines():
    """El `select` de las lineas vivas de las compras. Es el unico filtro de borrado logico de las
    lineas: corregir una compra (historia 8n) marca las viejas, y nadie las vuelve a ver."""
    return select(PurchaseInvoiceItem).where(PurchaseInvoiceItem.deleted_at.is_(None))


def _active_payments(session: Session, invoice: PurchaseInvoice) -> list[AccountPayablePayment]:
    """Los pagos activos de una compra, del mas viejo al mas nuevo. Un pago anulado no cuenta.

    Con la misma fecha, van en el orden en que se registraron (por id)."""
    return session.exec(
        select(AccountPayablePayment)
        .where(
            AccountPayablePayment.factura_compra_id == invoice.id,
            AccountPayablePayment.estado == "activo",
        )
        .order_by(AccountPayablePayment.fecha, AccountPayablePayment.id)
    ).all()


def _paid(activos: list[AccountPayablePayment]) -> Decimal:
    """Lo pagado: la suma de los pagos activos que llegan. Empieza en 0.00 (no en 0) para que, sin
    pagos, la API devuelva "0.00" como cualquier monto."""
    return sum((pago.monto for pago in activos), Decimal("0.00"))


def _payments_with_remaining(
    invoice: PurchaseInvoice, activos: list[AccountPayablePayment]
) -> list[PurchaseInvoicePaymentRead]:
    """Cada pago activo con lo que faltaba por pagar justo despues de el (historia 9c)."""
    falta = invoice.total
    pagos = []
    for pago in activos:
        falta -= pago.monto
        pagos.append(
            PurchaseInvoicePaymentRead(
                id=pago.id,
                fecha=pago.fecha,
                monto=pago.monto,
                falta=falta,
                medio=pago.medio,
                numero_cuenta=pago.numero_cuenta,
                referencia=pago.referencia,
            )
        )
    return pagos


def _read_many(session: Session, invoices: list[PurchaseInvoice]) -> list[PurchaseInvoiceRead]:
    """Arma la respuesta de varias compras con un numero fijo de consultas, no unas cuantas por
    compra: las lineas, los pagos y los proveedores (con su cuenta y su banco) de todas se leen de
    una vez con `IN (...)` y despues se reparten por compra en memoria."""
    if not invoices:
        return []
    ids = [invoice.id for invoice in invoices]

    lineas_por_compra: dict[int, list[PurchaseInvoiceItem]] = defaultdict(list)
    for linea in session.exec(
        active_purchase_lines()
        .where(PurchaseInvoiceItem.factura_compra_id.in_(ids))
        .order_by(PurchaseInvoiceItem.id)
    ).all():
        lineas_por_compra[linea.factura_compra_id].append(linea)

    # Del mas viejo al mas nuevo, como `_active_payments`: el resumen depende de ese orden
    pagos_por_compra: dict[int, list[AccountPayablePayment]] = defaultdict(list)
    for pago in session.exec(
        select(AccountPayablePayment)
        .where(
            AccountPayablePayment.factura_compra_id.in_(ids),
            AccountPayablePayment.estado == "activo",
        )
        .order_by(AccountPayablePayment.fecha, AccountPayablePayment.id)
    ).all():
        pagos_por_compra[pago.factura_compra_id].append(pago)

    # Sin el filtro de eliminados, como antes con `session.get`: una compra vieja conserva el nombre
    # de su proveedor. `selectinload` trae su cuenta y el banco de la cuenta en dos consultas para
    # todos, en vez de una por proveedor cuando `third_party_account` las tocara.
    proveedores = {
        proveedor.id: proveedor
        for proveedor in session.exec(
            select(ThirdParty)
            .where(ThirdParty.id.in_({invoice.tercero_id for invoice in invoices}))
            .options(
                selectinload(ThirdParty.cuentas_bancarias).selectinload(
                    ThirdPartyBankAccount.banco
                )
            )
        ).all()
    }

    hoy = today_in_colombia()
    respuestas = []
    for invoice in invoices:
        proveedor = proveedores[invoice.tercero_id]
        activos = pagos_por_compra[invoice.id]
        pagado = _paid(activos)
        saldo = invoice.total - pagado
        # Vencida (historia 9g): activa, todavia debe y su vencimiento es anterior a hoy en
        # Colombia. La que vence hoy no esta vencida. Una cancelada nunca: al cancelarla sus pagos
        # se anulan y vuelve a "deber" su total, pero ya no se va a pagar. Una de contado tampoco:
        # nace pagada. Se calcula, no se guarda.
        vencida = invoice.estado == "emitido" and saldo > 0 and invoice.fecha_vencimiento < hoy
        respuestas.append(
            PurchaseInvoiceRead(
                **invoice.model_dump(),
                proveedor_nombre=proveedor.nombre,
                proveedor_cuenta=third_party_account(proveedor),
                pagado=pagado,
                saldo=saldo,
                vencida=vencida,
                pagos=_payments_with_remaining(invoice, activos),
                lineas=[
                    PurchaseInvoiceItemRead(**linea.model_dump())
                    for linea in lineas_por_compra[invoice.id]
                ],
            )
        )
    return respuestas


def _with_lines(session: Session, invoice: PurchaseInvoice) -> PurchaseInvoiceRead:
    """La respuesta de una sola compra, recien escrita: se relee de la base porque el commit dejo
    vencidos sus atributos."""
    session.refresh(invoice)
    return _read_many(session, [invoice])[0]


def active_purchase_invoices():
    """El `select` de las compras que NO estan eliminadas (historia 8e). Es el unico filtro de
    borrado logico de las compras: la lista y la busqueda por id parten de aqui. La validacion del
    numero de factura y el consecutivo FCC no lo usan: el numero de una eliminada sigue ocupado."""
    return select(PurchaseInvoice).where(PurchaseInvoice.deleted_at.is_(None))


def list_purchase_invoices(session: Session, empresa_id: int) -> list[PurchaseInvoiceRead]:
    # La mas reciente primero; con la misma fecha, la ultima registrada (historia 8b)
    invoices = session.exec(
        active_purchase_invoices()
        .where(PurchaseInvoice.empresa_id == empresa_id)
        .order_by(PurchaseInvoice.fecha.desc(), PurchaseInvoice.id.desc())
    ).all()
    return _read_many(session, invoices)


def list_accounts_payable(session: Session, empresa_id: int) -> list[PurchaseInvoiceRead]:
    """Las compras a credito de la empresa, para «Cuentas por pagar» (historia 9)."""
    # La mas reciente primero, como la lista de Compras
    invoices = session.exec(
        active_purchase_invoices()
        .where(
            PurchaseInvoice.empresa_id == empresa_id,
            PurchaseInvoice.condicion == "credito",
            # Una cancelada no se debe: al cancelarla se anularon sus pagos, pero ya no se va a pagar
            PurchaseInvoice.estado == "emitido",
        )
        .order_by(PurchaseInvoice.fecha.desc(), PurchaseInvoice.id.desc())
    ).all()
    return _read_many(session, invoices)


def _get_purchase_invoice(session: Session, invoice_id: int, empresa_id: int) -> PurchaseInvoice:
    """La compra viva de la empresa, o 404, con su fila bloqueada hasta el commit: otra peticion
    que pida la misma compra espera a que esta termine. Siempre bloquea porque quien la pide va a
    escribir (abonar, editar, cancelar, eliminar): si una sola de esas operaciones no bloqueara,
    podria validar contra datos que otra esta cambiando a la vez."""
    # active_purchase_invoices(): una compra eliminada no se edita, no se cancela ni se vuelve a
    # eliminar; para la API no existe (historia 8e)
    query = (
        active_purchase_invoices()
        .where(PurchaseInvoice.id == invoice_id, PurchaseInvoice.empresa_id == empresa_id)
        .with_for_update()
    )
    invoice = session.exec(query).first()
    if not invoice:
        raise NotFoundError("Compra", invoice_id)
    return invoice


def register_payment(
    session: Session, invoice_id: int, empresa_id: int, data: PurchasePaymentCreate
) -> PurchaseInvoiceRead:
    """Registra un abono a una compra a credito (historia 9b), con la fecha de hoy en Colombia."""
    # La compra llega bloqueada: si llegan dos abonos a la vez, o un abono y una edicion, el segundo
    # espera y valida contra lo que dejo el primero, en vez de pasar los dos la validacion.
    invoice = _get_purchase_invoice(session, invoice_id, empresa_id)
    if invoice.estado != "emitido" or invoice.condicion != "credito":
        raise BusinessError("Solo se puede abonar a una compra activa a credito")
    if data.monto <= 0:
        raise BusinessError("El abono debe ser mayor que 0")
    validate_no_thousands_separator(data.monto)
    pagado = _paid(_active_payments(session, invoice))
    if data.monto > invoice.total - pagado:
        raise BusinessError("El abono no puede ser mayor que la deuda de la compra")
    if len(data.nota) > MAX_PAYMENT_NOTE_LENGTH:
        raise BusinessError(f"La nota no puede tener mas de {MAX_PAYMENT_NOTE_LENGTH} caracteres")
    if not data.medio:
        raise BusinessError("El medio de pago es obligatorio")
    if data.numero_cuenta:
        # La cuenta registrada del proveedor vale aunque su banco ya este inactivo en el catalogo.
        # `session.get` lee al proveedor sin el filtro de eliminados, como en el resto de la compra.
        proveedor = session.get(ThirdParty, invoice.tercero_id)
        if not is_third_party_account(proveedor, data.medio, data.numero_cuenta):
            raise BusinessError("La cuenta no es la del proveedor")
    elif data.medio != CASH and not is_active_bank(session, data.medio):
        raise BusinessError("Medio de pago invalido")
    if len(data.referencia) > MAX_PAYMENT_REFERENCE_LENGTH:
        raise BusinessError(
            f"La referencia no puede tener mas de {MAX_PAYMENT_REFERENCE_LENGTH} caracteres"
        )
    session.add(
        AccountPayablePayment(
            empresa_id=empresa_id,
            factura_compra_id=invoice.id,
            monto=data.monto,
            fecha=today_in_colombia(),
            nota=data.nota,
            medio=data.medio,
            numero_cuenta=data.numero_cuenta,
            referencia=data.referencia,
        )
    )
    session.commit()
    return _with_lines(session, invoice)


def cancel_payment(
    session: Session, invoice_id: int, payment_id: int, empresa_id: int
) -> PurchaseInvoiceRead:
    """Quita un abono de una compra (historia 9o): lo anula, no lo borra. Quien lo anulo queda en
    su `updated_by_id`, que llena la auditoria."""
    logger.debug(f"Quitando el abono {payment_id} de la compra {invoice_id}")
    # La compra llega bloqueada, como al abonar: un abono y su anulacion no se cruzan
    invoice = _get_purchase_invoice(session, invoice_id, empresa_id)
    # Al cancelarla, sus abonos ya se anularon; una de contado no tiene abonos, solo su pago
    if invoice.estado != "emitido" or invoice.condicion != "credito":
        raise BusinessError("Solo se puede quitar un abono de una compra activa a credito")
    pago = session.exec(
        select(AccountPayablePayment).where(
            AccountPayablePayment.id == payment_id,
            AccountPayablePayment.factura_compra_id == invoice.id,
        )
    ).first()
    if not pago:
        raise NotFoundError("Abono", payment_id)
    if pago.estado != "activo":
        raise BusinessError("Este abono ya fue quitado")
    pago.estado = "anulado"
    session.add(pago)
    session.commit()
    logger.info(f"Abono anulado | id={payment_id} compra={invoice.id}")
    return _with_lines(session, invoice)


def _has_payments(session: Session, invoice: PurchaseInvoice) -> bool:
    """True si la compra tiene abonos (historia 9h): un pago activo de una compra a credito. El pago
    de contado no es un abono (una compra de contado no recibe abonos), y uno anulado no cuenta."""
    return invoice.condicion == "credito" and bool(_active_payments(session, invoice))


def update_purchase_invoice(
    session: Session, invoice_id: int, empresa_id: int, data: PurchaseInvoiceUpdate
) -> PurchaseInvoiceRead:
    """Corrige una compra activa: el proveedor y las notas (historia 8d), y las lineas y el
    impuesto (historia 8n). El numero de factura no cambia. Primero se valida todo y despues se
    escribe: si algo falla, la compra queda como estaba."""
    invoice = _get_purchase_invoice(session, invoice_id, empresa_id)
    if invoice.estado != "emitido":
        raise BusinessError("Solo se puede editar una compra activa")
    cambios = data.model_dump(exclude_unset=True)
    # Un null explicito no es "no cambiar": la API no completa datos que faltan, asi que se rechaza.
    # El vencimiento si puede llegar vacio: a contado no se mira, y a credito lo exige la condicion.
    for campo, valor in cambios.items():
        if valor is None and campo != "fecha_vencimiento":
            raise BusinessError(f"El campo {campo} no puede ser nulo")
    if len(cambios.get("notas", "")) > MAX_NOTES_LENGTH:
        raise BusinessError(f"Las notas no pueden tener mas de {MAX_NOTES_LENGTH} caracteres")
    if cambios.get("lineas") == []:
        raise BusinessError("La compra debe tener al menos una linea")
    # Crear un producto desde la compra (8g) es solo al registrar
    if any(linea.item_id is None or linea.item_nuevo is not None for linea in data.lineas or []):
        raise BusinessError("Al corregir, cada linea debe traer un producto que ya existe")
    if cambios.get("impuestos_total", 0) < 0:
        raise BusinessError("El impuesto de la compra no puede ser negativo")
    if "condicion" in cambios or "fecha_vencimiento" in cambios:
        condicion = cambios.get("condicion", invoice.condicion)
        # Si sigue a credito y no llega otro vencimiento, vale el que tiene. Si pasa a credito, el
        # vencimiento tiene que llegar: el de contado es solo la fecha de la compra.
        vencimiento_actual = invoice.fecha_vencimiento if invoice.condicion == "credito" else None
        _validate_condition(
            condicion, cambios.get("fecha_vencimiento", vencimiento_actual), invoice.fecha
        )
    tercero_id = cambios.get("tercero_id", invoice.tercero_id)
    # Solo si cambia: mantener el que ya tiene se permite aunque hoy este inactivo o eliminado
    # (decision del 2026-12-18). Uno nuevo se valida como al registrar, y el numero de la compra
    # no puede repetir una factura suya.
    if tercero_id != invoice.tercero_id:
        _validate_supplier(session, tercero_id, empresa_id)
        _validate_number_not_repeated(session, empresa_id, tercero_id, invoice.numero_documento)
    # Las lineas que llegan se comparan con las guardadas una sola vez: lo usan la regla de los
    # abonos y la decision de rehacer las lineas. Si llegan las mismas (el formulario las manda
    # siempre), no son un cambio.
    lineas_cambian = data.lineas is not None and not _same_lines(session, invoice, data.lineas)
    # Con abonos no se corrigen las lineas ni el impuesto (historia 9h): cambian el total contra el
    # que se pago. Los mismos que ya tiene no son un cambio: el formulario los manda siempre. Tampoco
    # el proveedor: los abonos se le pagaron al de antes.
    if _has_payments(session, invoice):
        if tercero_id != invoice.tercero_id:
            raise BusinessError("No se puede cambiar el proveedor de una compra con abonos")
        if cambios.get("condicion", invoice.condicion) != invoice.condicion:
            raise BusinessError("No se puede cambiar la condicion de una compra con abonos")
        impuesto_cambia = (
            "impuestos_total" in cambios and cambios["impuestos_total"] != invoice.impuestos_total
        )
        if lineas_cambian or impuesto_cambia:
            raise BusinessError("No se puede corregir una compra con abonos")
    # Las lineas no son una columna de la compra: salen de los cambios del encabezado
    cambios.pop("lineas", None)
    # Si llegan las mismas lineas, no se rehace nada: ni el inventario, ni el costo del producto,
    # ni la copia de las lineas (decision 8 de la 8n).
    # Va antes de tocar el encabezado: `_replace_lines` valida las lineas antes de escribir.
    if lineas_cambian:
        _replace_lines(session, invoice, empresa_id, data.lineas)
    condicion_antes = invoice.condicion
    invoice.sqlmodel_update(cambios)
    # A contado el vencimiento no se mira, como al registrar: es la fecha de la compra, aunque
    # llegue otro (historia 8o)
    if invoice.condicion == "contado":
        invoice.fecha_vencimiento = invoice.fecha
    # Con lineas nuevas o con otro impuesto, el total cambia
    invoice.total = invoice.subtotal + invoice.impuestos_total
    # Se guarda aqui, antes de buscar el pago: esa consulta mandaria la compra a la base por su
    # cuenta (autoflush), y un numero repetido se rechazaria fuera de `_save`, sin su mensaje
    session.add(invoice)
    _save(session, invoice, commit=False)
    pago_activo = session.exec(
        select(AccountPayablePayment).where(
            AccountPayablePayment.empresa_id == empresa_id,
            AccountPayablePayment.factura_compra_id == invoice.id,
            AccountPayablePayment.estado == "activo",
        )
    ).first()
    if condicion_antes == "contado" and invoice.condicion == "credito":
        # Pasa a credito (historia 8o): el pago de contado se anula, no se borra, y deja de contar
        pago_activo.estado = "anulado"
        session.add(pago_activo)
    elif condicion_antes == "credito" and invoice.condicion == "contado":
        # Pasa a contado (historia 8o): queda pagada por el total. El pago lleva la fecha de hoy,
        # el dia en que se hace el cambio (decision 2 de la 8o).
        session.add(
            AccountPayablePayment(
                empresa_id=empresa_id,
                factura_compra_id=invoice.id,
                monto=invoice.total,
                fecha=today_in_colombia(),
                nota="Pago de contado",
                # Al pagar de contado no se pide el medio todavia (historia 9f)
                medio=SIN_REGISTRAR,
            )
        )
    elif invoice.condicion == "contado":
        # El pago de contado es el mismo: solo cambia su monto, y conserva su fecha (historia 8n)
        pago_activo.monto = invoice.total
        session.add(pago_activo)
    session.commit()
    return _with_lines(session, invoice)


def _same_line(guardada: PurchaseInvoiceItem, linea: PurchaseInvoiceItemCreate) -> bool:
    """True si la linea que llega es la guardada: el mismo producto, cantidad, unidad y costo. Los
    Decimal se comparan por valor: "10" = 10.0000."""
    return (guardada.item_id, guardada.cantidad, guardada.unidad, guardada.costo_unitario) == (
        linea.item_id,
        linea.cantidad,
        linea.unidad,
        linea.costo_unitario,
    )


def _same_lines(
    session: Session, invoice: PurchaseInvoice, lineas: list[PurchaseInvoiceItemCreate]
) -> bool:
    """True si las lineas que llegan son las que la compra ya tiene, en el mismo orden: el mismo
    producto, cantidad, unidad y costo. Los Decimal se comparan por valor: "10" = 10.0000."""
    guardadas = session.exec(
        active_purchase_lines()
        .where(PurchaseInvoiceItem.factura_compra_id == invoice.id)
        .order_by(PurchaseInvoiceItem.id)
    ).all()
    return [(g.item_id, g.cantidad, g.unidad, g.costo_unitario) for g in guardadas] == [
        (linea.item_id, linea.cantidad, linea.unidad, linea.costo_unitario) for linea in lineas
    ]


def _has_newer_purchase(session: Session, invoice: PurchaseInvoice, item_id: int) -> bool:
    """True si el producto viene en una compra activa mas reciente que esta, con el mismo orden de
    la lista: por fecha y, si empatan, la registrada despues. Una cancelada no cuenta."""
    # Las dos consultas parten de su filtro de eliminadas: el de las compras y el de las lineas
    compras_mas_recientes = (
        active_purchase_invoices()
        .where(
            PurchaseInvoice.empresa_id == invoice.empresa_id,
            PurchaseInvoice.estado == "emitido",
            or_(
                PurchaseInvoice.fecha > invoice.fecha,
                and_(PurchaseInvoice.fecha == invoice.fecha, PurchaseInvoice.id > invoice.id),
            ),
        )
        .with_only_columns(PurchaseInvoice.id)
    )
    linea = session.exec(
        active_purchase_lines().where(
            PurchaseInvoiceItem.item_id == item_id,
            PurchaseInvoiceItem.factura_compra_id.in_(compras_mas_recientes),
        )
    ).first()
    return linea is not None


def _line_movement(
    item: Item,
    linea: PurchaseInvoiceItem | PurchaseInvoiceItemCreate,
    invoice: PurchaseInvoice,
    tipo: str,
) -> InventoryMovement:
    """El movimiento de inventario de una linea de compra, en la unidad del producto y con el costo
    de 1 unidad del producto, igual que al registrar. `tipo` es "entrada" (la linea nueva) o
    "salida" (la que se corrige y deja de contar)."""
    return InventoryMovement(
        empresa_id=invoice.empresa_id,
        item_id=item.id,
        tipo=tipo,
        cantidad=to_item_unit(linea.cantidad, linea.unidad, item.unidad, item.contenido),
        costo_unitario=_round_cost(
            linea.costo_unitario
            / to_item_unit(Decimal(1), linea.unidad, item.unidad, item.contenido)
        ),
        origen="compra",
        origen_id=invoice.id,
    )


def _validate_stock_to_return(
    session: Session,
    viejas: list[tuple[PurchaseInvoiceItem, Item]],
    nuevas: list[tuple[PurchaseInvoiceItemCreate, Item]],
    accion: str,
) -> None:
    """Lo que se devuelve tiene que seguir ahi: por cada producto, lo que entro con las lineas
    viejas menos lo que entra con las nuevas. Si eso supera sus existencias de hoy (ya se uso o se
    vendio), se rechaza y el inventario nunca queda en negativo. Corregir (8n) pasa las lineas
    nuevas; cancelar (8k) no pasa ninguna, asi que devuelve todo. `accion` va en el mensaje:
    "cancelar" o "corregir". Subir la cantidad o cambiar solo el costo no devuelve nada."""
    devuelve: dict[int, Decimal] = {}
    for linea, item in viejas:
        cantidad = to_item_unit(linea.cantidad, linea.unidad, item.unidad, item.contenido)
        devuelve[item.id] = devuelve.get(item.id, Decimal(0)) + cantidad
    for linea, item in nuevas:
        cantidad = to_item_unit(linea.cantidad, linea.unidad, item.unidad, item.contenido)
        devuelve[item.id] = devuelve.get(item.id, Decimal(0)) - cantidad
    # Se bloquean los que se devuelven antes de sumar sus existencias: si a la vez se venden, una
    # de las dos peticiones espera y valida contra lo que dejo la otra
    items_service.lock_items(
        session, [item_id for item_id, cantidad in devuelve.items() if cantidad > 0]
    )
    sin_alcance = sorted(
        session.get(Item, item_id).nombre
        for item_id, cantidad in devuelve.items()
        if cantidad > 0 and items_service.get_stock(session, item_id) < cantidad
    )
    if sin_alcance:
        raise BusinessError(
            f"No se puede {accion} la compra: ya se usaron existencias de {', '.join(sin_alcance)}"
        )


def _replace_lines(
    session: Session,
    invoice: PurchaseInvoice,
    empresa_id: int,
    lineas: list[PurchaseInvoiceItemCreate],
) -> None:
    """Corrige las lineas (historia 8n): marca las viejas como eliminadas, crea las nuevas con la
    copia de hoy del nombre y el costo, y recalcula los totales."""
    viejas = session.exec(
        active_purchase_lines().where(PurchaseInvoiceItem.factura_compra_id == invoice.id)
    ).all()
    # El producto de una linea vieja puede estar hoy inactivo o eliminado: se lee sin filtro
    items_viejos = [session.get(Item, vieja.item_id) for vieja in viejas]

    # Cada linea que llega igual a una guardada (mismo producto, cantidad, unidad y costo) no se
    # vuelve a validar: vale aunque su producto hoy este inactivo o eliminado, y conserva su copia
    # (code review de Compras, 2026-12-18). Cada guardada se empareja con una sola que llega.
    sin_emparejar = list(viejas)
    guardadas: list[PurchaseInvoiceItem | None] = []
    for linea in lineas:
        igual = next((vieja for vieja in sin_emparejar if _same_line(vieja, linea)), None)
        if igual is not None:
            sin_emparejar.remove(igual)
        guardadas.append(igual)

    # Primero se valida todo, sin escribir nada: los productos de las lineas nuevas o cambiadas y
    # que alcancen las existencias para devolver lo que sale
    items = []
    for linea, guardada in zip(lineas, guardadas):
        if guardada is not None:
            items.append(session.get(Item, guardada.item_id))
            continue
        item = _get_item_for_line(session, linea.item_id, empresa_id)
        _validate_line(linea, item)
        items.append(item)
    _validate_stock_to_return(
        session, list(zip(viejas, items_viejos)), list(zip(lineas, items)), "corregir"
    )

    ahora = utc_now()
    for vieja, item in zip(viejas, items_viejos):
        # Lo que entro con la linea vieja sale
        session.add(_line_movement(item, vieja, invoice, "salida"))
        vieja.deleted_at = ahora
        session.add(vieja)

    subtotal = Decimal(0)
    for linea, item, guardada in zip(lineas, items, guardadas):
        session.add(_line_movement(item, linea, invoice, "entrada"))
        # El producto toma el costo de la linea (historia 8c); si viene en varias, gana la ultima.
        # Solo si esta es su ultima compra: una mas reciente ya le dejo su costo (decision 2 de
        # la 8n). Una linea que no cambio no le toca el costo.
        if guardada is None and not _has_newer_purchase(session, invoice, item.id):
            item.costo = linea.costo_unitario
            session.add(item)
        total_linea = round_two_decimals(linea.cantidad * linea.costo_unitario)
        session.add(
            PurchaseInvoiceItem(
                factura_compra_id=invoice.id,
                item_id=item.id,
                # Una linea que no cambio conserva el nombre que copio al comprar
                descripcion=guardada.descripcion if guardada is not None else item.nombre,
                cantidad=linea.cantidad,
                unidad=linea.unidad,
                costo_unitario=linea.costo_unitario,
                total_linea=total_linea,
            )
        )
        subtotal += total_linea
    invoice.subtotal = subtotal


def cancel_purchase_invoice(
    session: Session, invoice_id: int, empresa_id: int
) -> PurchaseInvoiceRead:
    """Cancela una compra (historia 8k): no se borra, queda `anulado` y sigue en la lista."""
    invoice = _get_purchase_invoice(session, invoice_id, empresa_id)
    if invoice.estado != "emitido":
        raise BusinessError("Solo se puede cancelar una compra activa")

    # Sale lo que la compra tiene adentro hoy: una salida por cada linea viva, con la cantidad y el
    # costo con que entro. No se buscan las entradas: si la compra se corrigio (historia 8n), las de
    # las lineas viejas ya se devolvieron.
    viejas = [
        (linea, session.get(Item, linea.item_id))
        for linea in session.exec(
            active_purchase_lines().where(PurchaseInvoiceItem.factura_compra_id == invoice.id)
        ).all()
    ]
    # Cancelar es corregir a ninguna linea: se devuelve todo lo que entro
    _validate_stock_to_return(session, viejas, [], "cancelar")
    for linea, item in viejas:
        session.add(_line_movement(item, linea, invoice, "salida"))

    # Todos los pagos de la compra se anulan, no se borran: queda el rastro de que existieron
    pagos = session.exec(
        select(AccountPayablePayment).where(
            AccountPayablePayment.empresa_id == empresa_id,
            AccountPayablePayment.factura_compra_id == invoice.id,
        )
    ).all()
    for pago in pagos:
        pago.estado = "anulado"
        session.add(pago)

    invoice.estado = "anulado"
    session.add(invoice)
    session.commit()
    return _with_lines(session, invoice)


def delete_purchase_invoice(session: Session, invoice_id: int, empresa_id: int) -> None:
    """Elimina una compra cancelada (historia 8e): borrado logico que la oculta de la lista. No
    toca existencias ni pagos: cancelar ya los devolvio. El autor lo llena la auditoria."""
    invoice = _get_purchase_invoice(session, invoice_id, empresa_id)
    # Una activa primero se cancela (8k): ahi se devuelve lo que entro y se anulan los pagos
    if invoice.estado != "anulado":
        raise BusinessError("Solo se puede eliminar una compra cancelada; primero cancelala")
    invoice.deleted_at = utc_now()
    session.add(invoice)
    session.commit()
