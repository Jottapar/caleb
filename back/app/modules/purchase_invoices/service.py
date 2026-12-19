from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import func
from sqlmodel import Session, select

from app.core.dates import today_in_colombia
from app.core.decimals import round_two_decimals
from app.core.errors import BusinessError, NotFoundError
from app.core.units import PRESENTATION, to_item_unit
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
    PurchaseInvoiceRead,
    PurchaseInvoiceUpdate,
)
from app.modules.third_parties.models import ThirdParty
from app.modules.third_parties.service import active_third_parties

# Prefijo del consecutivo que pone Caleb cuando la factura no trae numero (decision del 2026-12-14)
FCC_PREFIX = "FCC"
VALID_CONDITIONS = {"contado", "credito"}
# Lo que cabe en cada columna: mas largo, la base lo rechazaria con un error 500
MAX_NUMBER_LENGTH = 30
MAX_NOTES_LENGTH = 255


def _round_cost(costo: Decimal) -> Decimal:
    """El costo de una unidad del producto lleva 4 decimales, como en el movimiento (historia 3s)."""
    return costo.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def _next_fcc(session: Session, empresa_id: int) -> str:
    """El consecutivo de la empresa para una factura sin numero: el FCC mas alto que ya existe
    mas 1. Se toma el mas alto y no se cuentan las compras, para no repetir un FCC que alguien
    escribio a mano (FCC0005 escrito a mano → el siguiente es FCC0006)."""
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
    """Un proveedor no repite numero de factura; dos proveedores distintos si pueden. Se compara
    sin distinguir mayusculas: "FAC-12" y "fac-12" son la misma factura."""
    repetida = session.exec(
        select(PurchaseInvoice).where(
            PurchaseInvoice.empresa_id == empresa_id,
            PurchaseInvoice.tercero_id == tercero_id,
            func.lower(PurchaseInvoice.numero_documento) == numero_documento.lower(),
        )
    ).first()
    if repetida:
        raise BusinessError(f"Ya registraste la factura {numero_documento} de este proveedor")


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


def create_purchase_invoice(
    session: Session, empresa_id: int, data: PurchaseInvoiceCreate
) -> PurchaseInvoiceRead:
    # Primero se valida todo, sin escribir nada: si algo falla, no queda nada a medias
    fecha = today_in_colombia()
    if not data.lineas:
        raise BusinessError("La compra debe tener al menos una linea")
    if data.condicion not in VALID_CONDITIONS:
        raise BusinessError(f"Condicion invalida: {data.condicion}")
    if data.condicion == "credito" and data.fecha_vencimiento is None:
        raise BusinessError("La fecha de vencimiento es obligatoria en una compra a credito")
    if data.condicion == "credito" and data.fecha_vencimiento < fecha:
        raise BusinessError("La fecha de vencimiento no puede ser anterior a la fecha de la compra")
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
        if linea.cantidad <= 0:
            raise BusinessError("La cantidad de cada linea debe ser mayor a cero")
        # A diferencia del recibo (donde el 0 es un regalo), una compra a costo 0 no se acepta
        if linea.costo_unitario <= 0:
            raise BusinessError("El costo de cada linea debe ser mayor a cero")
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
    session.flush()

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
            )
        )

    session.commit()
    return _with_lines(session, invoice)


def _with_lines(session: Session, invoice: PurchaseInvoice) -> PurchaseInvoiceRead:
    session.refresh(invoice)
    lineas = session.exec(
        select(PurchaseInvoiceItem)
        .where(PurchaseInvoiceItem.factura_compra_id == invoice.id)
        .order_by(PurchaseInvoiceItem.id)
    ).all()
    # `session.get` lee al proveedor sin el filtro de eliminados: una compra vieja conserva su nombre
    proveedor = session.get(ThirdParty, invoice.tercero_id)
    return PurchaseInvoiceRead(
        **invoice.model_dump(),
        proveedor_nombre=proveedor.nombre,
        lineas=[PurchaseInvoiceItemRead(**linea.model_dump()) for linea in lineas],
    )


def list_purchase_invoices(session: Session, empresa_id: int) -> list[PurchaseInvoiceRead]:
    # La mas reciente primero; con la misma fecha, la ultima registrada (historia 8b)
    invoices = session.exec(
        select(PurchaseInvoice)
        .where(PurchaseInvoice.empresa_id == empresa_id)
        .order_by(PurchaseInvoice.fecha.desc(), PurchaseInvoice.id.desc())
    ).all()
    return [_with_lines(session, invoice) for invoice in invoices]


def _get_purchase_invoice(session: Session, invoice_id: int, empresa_id: int) -> PurchaseInvoice:
    invoice = session.exec(
        select(PurchaseInvoice).where(
            PurchaseInvoice.id == invoice_id, PurchaseInvoice.empresa_id == empresa_id
        )
    ).first()
    if not invoice:
        raise NotFoundError("Compra", invoice_id)
    return invoice


def _validate_stock_to_return(session: Session, entradas: list[InventoryMovement]) -> None:
    """Lo que entro con la compra tiene que seguir ahi para poder devolverlo: si ya se uso o se
    vendio, la compra no se cancela (el inventario nunca queda en negativo)."""
    # Un producto puede venir en varias lineas: se suma todo lo que entro de cada uno
    entro: dict[int, Decimal] = {}
    for entrada in entradas:
        entro[entrada.item_id] = entro.get(entrada.item_id, Decimal(0)) + entrada.cantidad
    sin_alcance = sorted(
        session.get(Item, item_id).nombre
        for item_id, cantidad in entro.items()
        if items_service.get_stock(session, item_id) < cantidad
    )
    if sin_alcance:
        raise BusinessError(
            f"No se puede cancelar la compra: ya se usaron existencias de {', '.join(sin_alcance)}"
        )


def update_purchase_invoice(
    session: Session, invoice_id: int, empresa_id: int, data: PurchaseInvoiceUpdate
) -> PurchaseInvoiceRead:
    """Corrige el encabezado de una compra (historia 8d): el proveedor y las notas. El numero de
    factura, las lineas, los totales, las existencias y los pagos no cambian."""
    invoice = _get_purchase_invoice(session, invoice_id, empresa_id)
    if invoice.estado != "emitido":
        raise BusinessError("Solo se puede editar una compra activa")
    cambios = data.model_dump(exclude_unset=True)
    if len(cambios.get("notas", "")) > MAX_NOTES_LENGTH:
        raise BusinessError(f"Las notas no pueden tener mas de {MAX_NOTES_LENGTH} caracteres")
    tercero_id = cambios.get("tercero_id", invoice.tercero_id)
    # Solo si cambia: mantener el que ya tiene se permite aunque hoy este inactivo o eliminado
    # (decision del 2026-12-18). Uno nuevo se valida como al registrar, y el numero de la compra
    # no puede repetir una factura suya.
    if tercero_id != invoice.tercero_id:
        _validate_supplier(session, tercero_id, empresa_id)
        _validate_number_not_repeated(session, empresa_id, tercero_id, invoice.numero_documento)
    invoice.sqlmodel_update(cambios)
    session.add(invoice)
    session.commit()
    return _with_lines(session, invoice)


def cancel_purchase_invoice(
    session: Session, invoice_id: int, empresa_id: int
) -> PurchaseInvoiceRead:
    """Cancela una compra (historia 8k): no se borra, queda `anulado` y sigue en la lista."""
    invoice = _get_purchase_invoice(session, invoice_id, empresa_id)
    if invoice.estado != "emitido":
        raise BusinessError("Solo se puede cancelar una compra activa")

    # Se revierte cada entrada que la compra creo, con la misma cantidad (ya en la unidad del
    # producto) y el mismo costo: lo que de verdad entro, no lo que hoy diga el producto.
    entradas = session.exec(
        select(InventoryMovement).where(
            InventoryMovement.empresa_id == empresa_id,
            InventoryMovement.origen == "compra",
            InventoryMovement.origen_id == invoice.id,
            InventoryMovement.tipo == "entrada",
        )
    ).all()
    _validate_stock_to_return(session, entradas)
    for entrada in entradas:
        session.add(
            InventoryMovement(
                empresa_id=empresa_id,
                item_id=entrada.item_id,
                tipo="salida",
                cantidad=entrada.cantidad,
                costo_unitario=entrada.costo_unitario,
                origen="compra",
                origen_id=invoice.id,
            )
        )

    # Todos los pagos de la compra se anulan, no se borran: queda el rastro de que existieron
    pagos = session.exec(
        select(AccountPayablePayment).where(AccountPayablePayment.factura_compra_id == invoice.id)
    ).all()
    for pago in pagos:
        pago.estado = "anulado"
        session.add(pago)

    invoice.estado = "anulado"
    session.add(invoice)
    session.commit()
    return _with_lines(session, invoice)
