from collections import defaultdict
from datetime import date
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.core.dates import today_in_colombia
from app.core.decimals import round_two_decimals
from app.core.errors import BusinessError, NotFoundError
from app.core.units import convert, to_item_unit
from app.modules.banks.service import is_active_bank
from app.modules.companies.service import lock_company
from app.modules.items import service as items_service
from app.modules.items.models import InventoryMovement, Item
from app.modules.receipts.models import (
    AccountReceivablePayment,
    Receipt,
    ReceiptItemLine,
    ReceiptSheetLine,
)
from app.modules.receipts.schemas import (
    ReceiptItemLineCreate,
    ReceiptItemLineRead,
    ReceiptPaymentRead,
    ReceiptRead,
    ReceiptSheetLineCreate,
    ReceiptSheetLineRead,
)
from app.modules.taxes.models import Tax
from app.modules.technical_sheets.models import (
    TechnicalSheet,
    TechnicalSheetChildLine,
    TechnicalSheetItemLine,
)
from app.modules.technical_sheets.queries import active_sheets
from app.modules.technical_sheets.service import sheet_cost
from app.modules.third_parties.models import ThirdParty, ThirdPartyBankAccount
from app.modules.third_parties.service import (
    active_third_parties,
    is_third_party_account,
    third_party_account,
)

VALID_RECEIPT_THIRD_PARTY_TYPES = {"cliente"}
VALID_CONDITIONS = {"contado", "credito"}
MAX_PAYMENT_NOTE_LENGTH = 255
# El medio de un abono que no fue por banco (historia 6b)
CASH = "Efectivo"
MAX_PAYMENT_REFERENCE_LENGTH = 100



def _margin(precio: Decimal, costo: Decimal) -> Decimal | None:
    """Margen % = (precio - costo) / precio x 100, con 2 decimales. Con precio 0 no se puede
    dividir: el margen queda vacio (None). Negativo es vender a perdida (historia 4j)."""
    if precio == 0:
        return None
    return round_two_decimals((precio - costo) / precio * 100)


def _validate_third_party(session: Session, tercero_id: int, empresa_id: int) -> None:
    tercero = session.exec(
        active_third_parties().where(
            ThirdParty.id == tercero_id, ThirdParty.empresa_id == empresa_id
        )
    ).first()
    if not tercero:
        raise NotFoundError("Tercero", tercero_id)
    if tercero.tipo not in VALID_RECEIPT_THIRD_PARTY_TYPES:
        raise BusinessError("El tercero del recibo debe ser un cliente")


def _generate_numero(session: Session, empresa_id: int) -> str:
    """El siguiente numero de recibo de la empresa, `R-0001`: cuantos tiene, mas uno.

    Antes de contar, bloquea la empresa: dos ventas a la vez no salen con el mismo numero.
    """
    lock_company(session, empresa_id)
    total = session.exec(select(Receipt).where(Receipt.empresa_id == empresa_id)).all()
    return f"R-{len(total) + 1:04d}"


def _validate_condicion(condicion: str, fecha_vencimiento: date | None) -> None:
    if condicion not in VALID_CONDITIONS:
        raise BusinessError(f"Condicion invalida: {condicion}")
    if condicion == "credito" and fecha_vencimiento is None:
        raise BusinessError("La fecha de vencimiento es obligatoria en un recibo a credito")


def _validate_price(precio_unitario: Decimal) -> None:
    # El 0 se permite (lo que se regala); negativo no (historia 4e)
    if precio_unitario < 0:
        raise BusinessError("El precio de cada linea no puede ser negativo")


def _get_item_for_line(session: Session, item_id: int, empresa_id: int) -> Item:
    # active_items(): un producto eliminado se trata como inexistente en un recibo nuevo
    item = session.exec(
        items_service.active_items().where(Item.id == item_id, Item.empresa_id == empresa_id)
    ).first()
    if not item:
        raise NotFoundError("Producto", item_id)
    if not item.se_vende:
        raise BusinessError(f"El producto {item.nombre} no esta marcado para venderse")
    if not item.activo:
        raise BusinessError(f"El producto {item.nombre} esta inactivo")
    return item


def _own_supplies(session: Session, sheet_id: int) -> list[tuple[Item, Decimal]]:
    """Los insumos propios de la ficha, sin los de sus hijas: parejas (insumo, cantidad).

    La cantidad va ya en la unidad del insumo, que es en la que estan sus existencias
    (250 g de una harina en kg son 0.25 kg).
    """
    filas = session.exec(
        select(TechnicalSheetItemLine, Item)
        .join(Item, Item.id == TechnicalSheetItemLine.item_id)
        .where(TechnicalSheetItemLine.ficha_tecnica_id == sheet_id)
    ).all()
    return [(item, convert(linea.cantidad, linea.unidad, item.unidad)) for linea, item in filas]


def _sheet_supplies(session: Session, sheet_id: int) -> list[tuple[Item, Decimal]]:
    """Los insumos que gasta UNA unidad de la ficha: los suyos y los de cada ficha hija.

    Una hija suma sus insumos multiplicados por su cantidad en la padre: 0,05 de una salsa con
    200 g de tomate son 10 g. Como es un solo nivel, una hija no lleva hijas: basta con sus
    insumos propios, sin seguir bajando.
    """
    insumos = _own_supplies(session, sheet_id)
    hijas = session.exec(
        select(TechnicalSheetChildLine).where(TechnicalSheetChildLine.ficha_tecnica_id == sheet_id)
    ).all()
    for hija in hijas:
        for item, cantidad in _own_supplies(session, hija.ficha_hija_id):
            insumos.append((item, cantidad * hija.cantidad))
    return insumos


def _get_sheet_for_line(session: Session, sheet_id: int, empresa_id: int) -> TechnicalSheet:
    sheet = session.exec(
        # Una ficha eliminada no se vende: active_sheets() la trata como inexistente (historia 7d)
        active_sheets().where(
            TechnicalSheet.id == sheet_id, TechnicalSheet.empresa_id == empresa_id
        )
    ).first()
    if not sheet:
        raise NotFoundError("Ficha tecnica", sheet_id)
    if not sheet.activo:
        raise BusinessError(f"La ficha tecnica {sheet.nombre} esta inactiva")
    # Una ficha que no se vende solo va dentro de otra (historia 7g): sola no entra al recibo
    if not sheet.se_vende:
        raise BusinessError(f"La ficha tecnica {sheet.nombre} no se vende")
    return sheet


def _validate_stock(session: Session, demanda: dict[int, Decimal]) -> None:
    """`demanda` es item_id -> cuanto necesita TODO el recibo de ese item (suelto + insumos)."""
    # Bloqueados antes de sumar: si otra venta se lleva la ultima unidad a la vez, esta espera y
    # al seguir ve que ya no alcanza
    items_service.lock_items(session, list(demanda))
    for item_id, necesario in demanda.items():
        if items_service.get_stock(session, item_id) < necesario:
            item = session.get(Item, item_id)
            raise BusinessError(f"No hay existencias suficientes de {item.nombre}")


def create_receipt(
    session: Session,
    empresa_id: int,
    tercero_id: int,
    lineas: list[ReceiptItemLineCreate],
    lineas_fichas: list[ReceiptSheetLineCreate] | None = None,
    condicion: str = "contado",
    fecha_vencimiento: date | None = None,
    notas: str = "",
) -> ReceiptRead:
    lineas_fichas = lineas_fichas or []
    if not lineas and not lineas_fichas:
        raise BusinessError("El recibo debe tener al menos una linea")

    _validate_condicion(condicion, fecha_vencimiento)
    _validate_third_party(session, tercero_id, empresa_id)
    numero = _generate_numero(session, empresa_id)

    # Primero se valida y se junta todo, sin escribir nada: si algo falla, no queda nada a medias.
    # `demanda` suma lo que necesita TODO el recibo de cada item: el suelto y los insumos de fichas.
    demanda: dict[int, Decimal] = {}

    items_by_line = []
    for linea in lineas:
        if linea.cantidad <= 0:
            raise BusinessError("La cantidad de cada linea debe ser mayor a cero")
        _validate_price(linea.precio_unitario)
        item = _get_item_for_line(session, linea.item_id, empresa_id)
        # El recibo vende en la unidad de venta (historia 3y). Si cambio mientras se armaba el
        # carrito, un precio escrito por botella no se cobra por ml. Otra unidad es la 3m.
        if linea.unidad != item.unidad_venta:
            raise BusinessError(
                f"{item.nombre} se vende en «{item.unidad_venta}»: "
                f"la linea no puede ir en «{linea.unidad}»"
            )
        tax = session.get(Tax, item.impuesto_id)
        items_by_line.append((linea, item, tax))
        # Las existencias estan en la unidad del producto: 3 botellas de 240 ml piden 720 ml
        necesario = to_item_unit(linea.cantidad, linea.unidad, item.unidad, item.contenido)
        demanda[item.id] = demanda.get(item.id, Decimal(0)) + necesario

    sheets_by_line = []
    for linea in lineas_fichas:
        if linea.cantidad <= 0:
            raise BusinessError("La cantidad de cada linea debe ser mayor a cero")
        _validate_price(linea.precio_unitario)
        sheet = _get_sheet_for_line(session, linea.ficha_tecnica_id, empresa_id)
        tax = session.get(Tax, sheet.impuesto_id)
        insumos = _sheet_supplies(session, sheet.id)
        sheets_by_line.append((linea, sheet, tax, insumos))
        for item, por_unidad in insumos:
            demanda[item.id] = demanda.get(item.id, Decimal(0)) + por_unidad * linea.cantidad

    _validate_stock(session, demanda)

    # Hoy en Colombia, no el dia del servidor (que puede estar en UTC)
    fecha = today_in_colombia()
    receipt = Receipt(
        empresa_id=empresa_id,
        tercero_id=tercero_id,
        numero=numero,
        fecha=fecha,
        condicion=condicion,
        fecha_vencimiento=fecha_vencimiento if condicion == "credito" else fecha,
        estado="emitido",
        notas=notas,
    )
    session.add(receipt)
    session.flush()

    subtotal = Decimal(0)
    impuestos_total = Decimal(0)
    for linea, item, tax in items_by_line:
        total_linea = round_two_decimals(linea.cantidad * linea.precio_unitario)
        impuesto_linea = round_two_decimals(total_linea * tax.porcentaje / 100)
        session.add(
            ReceiptItemLine(
                recibo_id=receipt.id,
                item_id=item.id,
                descripcion=item.nombre,
                cantidad=linea.cantidad,
                unidad=linea.unidad,
                precio_unitario=linea.precio_unitario,
                # El costo de una unidad de venta en este momento (historias 4j y 3y): el de una
                # botella si se vende por botella, para que el margen compare lo mismo
                costo_unitario=item.costo_unidad_venta,
                impuesto_porcentaje=tax.porcentaje,
                total_linea=total_linea,
            )
        )
        session.add(
            InventoryMovement(
                empresa_id=empresa_id,
                item_id=item.id,
                tipo="salida",
                # Las existencias van en la unidad del producto: 1 botella de 240 ml son 240 ml
                cantidad=to_item_unit(linea.cantidad, linea.unidad, item.unidad, item.contenido),
                costo_unitario=item.costo_unidad_redondeado,
                origen="recibo",
                origen_id=receipt.id,
            )
        )
        subtotal += total_linea
        impuestos_total += impuesto_linea

    for linea, sheet, tax, insumos in sheets_by_line:
        total_linea = round_two_decimals(linea.cantidad * linea.precio_unitario)
        impuesto_linea = round_two_decimals(total_linea * tax.porcentaje / 100)
        session.add(
            ReceiptSheetLine(
                recibo_id=receipt.id,
                ficha_tecnica_id=sheet.id,
                descripcion=sheet.nombre,
                cantidad=linea.cantidad,
                precio_unitario=linea.precio_unitario,
                # El costo de la ficha en este momento: insumos, servicios e hijas (historia 4j)
                costo_unitario=sheet_cost(session, sheet.id).quantize(
                    Decimal("0.0001"), rounding=ROUND_HALF_UP
                ),
                impuesto_porcentaje=tax.porcentaje,
                total_linea=total_linea,
            )
        )
        # Una salida por cada insumo de la ficha, con el costo de una unidad del insumo en este
        # momento (costo / contenido).
        # Los servicios de la ficha no mueven inventario.
        for item, por_unidad in insumos:
            session.add(
                InventoryMovement(
                    empresa_id=empresa_id,
                    item_id=item.id,
                    tipo="salida",
                    cantidad=por_unidad * linea.cantidad,
                    costo_unitario=item.costo_unidad_redondeado,
                    origen="recibo",
                    origen_id=receipt.id,
                )
            )
        subtotal += total_linea
        impuestos_total += impuesto_linea

    receipt.subtotal = subtotal
    receipt.impuestos_total = impuestos_total
    receipt.total = subtotal + impuestos_total
    session.add(receipt)

    if condicion == "contado":
        session.add(
            AccountReceivablePayment(
                empresa_id=empresa_id,
                recibo_id=receipt.id,
                monto=receipt.total,
                fecha=fecha,
                nota="Pago de contado",
                # Al vender de contado no se pide el medio todavia (historia 6b)
                medio="Sin registrar",
            )
        )

    session.commit()
    return get_by_id(session, receipt.id, empresa_id)


def _active_payments(session: Session, receipt: Receipt) -> list[AccountReceivablePayment]:
    """Los pagos activos de un recibo, del mas viejo al mas nuevo. Un pago anulado no cuenta.

    Con la misma fecha, van en el orden en que se registraron (por id).
    """
    return session.exec(
        select(AccountReceivablePayment)
        .where(
            AccountReceivablePayment.recibo_id == receipt.id,
            AccountReceivablePayment.estado == "activo",
        )
        .order_by(AccountReceivablePayment.fecha, AccountReceivablePayment.id)
    ).all()


def _sum_payments(pagos: list[AccountReceivablePayment]) -> Decimal:
    # Empieza en 0.00 (no en 0) para que, sin pagos, la API devuelva "0.00" como cualquier monto
    return sum((pago.monto for pago in pagos), Decimal("0.00"))


def get_paid(session: Session, receipt: Receipt) -> Decimal:
    """Lo pagado de un recibo: la suma de sus pagos activos."""
    return _sum_payments(_active_payments(session, receipt))


def _payments_with_remaining(
    receipt: Receipt, activos: list[AccountReceivablePayment]
) -> list[ReceiptPaymentRead]:
    """Cada pago activo con lo que faltaba por pagar justo despues de el (historia 5c)."""
    falta = receipt.total
    pagos = []
    for pago in activos:
        falta -= pago.monto
        pagos.append(
            ReceiptPaymentRead(
                fecha=pago.fecha,
                monto=pago.monto,
                falta=falta,
                medio=pago.medio,
                numero_cuenta=pago.numero_cuenta,
                referencia=pago.referencia,
            )
        )
    return pagos


def get_balance(session: Session, receipt: Receipt) -> Decimal:
    """La deuda de un recibo: su total menos lo pagado."""
    return receipt.total - get_paid(session, receipt)


def _read_many(session: Session, receipts: list[Receipt]) -> list[ReceiptRead]:
    """Arma la respuesta de varios recibos con un numero fijo de consultas, no unas cuantas por
    recibo: las lineas, las lineas de fichas, los pagos y los clientes (con su cuenta y su banco) de
    todos se leen de una vez con `IN (...)` y despues se reparten por recibo en memoria."""
    if not receipts:
        return []
    ids = [receipt.id for receipt in receipts]

    lineas_por_recibo: dict[int, list[ReceiptItemLine]] = defaultdict(list)
    for linea in session.exec(
        select(ReceiptItemLine)
        .where(ReceiptItemLine.recibo_id.in_(ids))
        .order_by(ReceiptItemLine.id)
    ).all():
        lineas_por_recibo[linea.recibo_id].append(linea)

    fichas_por_recibo: dict[int, list[ReceiptSheetLine]] = defaultdict(list)
    for linea in session.exec(
        select(ReceiptSheetLine)
        .where(ReceiptSheetLine.recibo_id.in_(ids))
        .order_by(ReceiptSheetLine.id)
    ).all():
        fichas_por_recibo[linea.recibo_id].append(linea)

    # Del mas viejo al mas nuevo, como `_active_payments`: el resumen depende de ese orden
    pagos_por_recibo: dict[int, list[AccountReceivablePayment]] = defaultdict(list)
    for pago in session.exec(
        select(AccountReceivablePayment)
        .where(
            AccountReceivablePayment.recibo_id.in_(ids),
            AccountReceivablePayment.estado == "activo",
        )
        .order_by(AccountReceivablePayment.fecha, AccountReceivablePayment.id)
    ).all():
        pagos_por_recibo[pago.recibo_id].append(pago)

    # Sin el filtro de eliminados, como antes con `session.get`: un recibo viejo conserva los datos
    # de su cliente. `selectinload` trae su cuenta y el banco de la cuenta en dos consultas para
    # todos, en vez de una por cliente cuando `third_party_account` las tocara.
    clientes = {
        cliente.id: cliente
        for cliente in session.exec(
            select(ThirdParty)
            .where(ThirdParty.id.in_({receipt.tercero_id for receipt in receipts}))
            .options(
                selectinload(ThirdParty.cuentas_bancarias).selectinload(
                    ThirdPartyBankAccount.banco
                )
            )
        ).all()
    }

    hoy = today_in_colombia()
    respuestas = []
    for receipt in receipts:
        # El costo de la linea y los margenes se calculan con el precio y el costo copiados al
        # vender (historia 4j): no se guardan.
        lineas_read = [
            ReceiptItemLineRead(
                **linea.model_dump(),
                costo_total=round_two_decimals(linea.costo_unitario * linea.cantidad),
                margen=_margin(linea.precio_unitario, linea.costo_unitario),
            )
            for linea in lineas_por_recibo[receipt.id]
        ]
        lineas_fichas_read = [
            ReceiptSheetLineRead(
                **linea.model_dump(),
                costo_total=round_two_decimals(linea.costo_unitario * linea.cantidad),
                margen=_margin(linea.precio_unitario, linea.costo_unitario),
            )
            for linea in fichas_por_recibo[receipt.id]
        ]
        costo_total = sum(
            (linea.costo_total for linea in [*lineas_read, *lineas_fichas_read]), Decimal(0)
        )
        cliente = clientes[receipt.tercero_id]
        activos = pagos_por_recibo[receipt.id]
        pagado = _sum_payments(activos)
        saldo = receipt.total - pagado
        # Vencido (historia 5g): emitido, todavia debe y su vencimiento es anterior a hoy en
        # Colombia. El que vence hoy no esta vencido. Uno anulado nunca: al anularlo sus pagos se
        # anulan y vuelve a "deber" su total. Uno de contado tampoco: nace pagado. Se calcula, no
        # se guarda.
        vencido = receipt.estado == "emitido" and saldo > 0 and receipt.fecha_vencimiento < hoy
        respuestas.append(
            ReceiptRead(
                **receipt.model_dump(),
                cliente_nombre=cliente.nombre,
                cliente_documento=cliente.documento,
                cliente_email=cliente.email,
                cliente_telefono=cliente.telefono,
                cliente_direccion=cliente.direccion,
                cliente_cuenta=third_party_account(cliente),
                pagado=pagado,
                saldo=saldo,
                vencido=vencido,
                pagos=_payments_with_remaining(receipt, activos),
                costo_total=costo_total,
                margen=_margin(receipt.subtotal, costo_total),
                lineas=lineas_read,
                lineas_fichas=lineas_fichas_read,
            )
        )
    return respuestas


def _with_lines(session: Session, receipt: Receipt) -> ReceiptRead:
    """La respuesta de un solo recibo, por el mismo camino que las listas."""
    return _read_many(session, [receipt])[0]


def list_receipts(session: Session, empresa_id: int) -> list[ReceiptRead]:
    receipts = session.exec(select(Receipt).where(Receipt.empresa_id == empresa_id)).all()
    return _read_many(session, list(receipts))


def list_accounts_receivable(session: Session, empresa_id: int) -> list[ReceiptRead]:
    """Los recibos a credito emitidos, con deuda o ya pagados (historia 6). Los anulados no van.

    Si esta pendiente o pagado no se guarda: el front lo deduce de la deuda (`saldo`).
    """
    receipts = session.exec(
        select(Receipt).where(
            Receipt.empresa_id == empresa_id,
            Receipt.estado == "emitido",
            Receipt.condicion == "credito",
        )
    ).all()
    return _read_many(session, list(receipts))


def _get_receipt(session: Session, receipt_id: int, empresa_id: int) -> Receipt:
    """El recibo de la empresa, o 404, con su fila bloqueada hasta el commit: otra peticion que
    pida el mismo recibo espera a que esta termine. Siempre bloquea porque quien la pide va a
    escribir (abonar, cancelar, cambiar el vencimiento): si una sola de esas operaciones no
    bloqueara, podria validar contra datos que otra esta cambiando a la vez."""
    query = (
        select(Receipt)
        .where(Receipt.id == receipt_id, Receipt.empresa_id == empresa_id)
        .with_for_update()
    )
    receipt = session.exec(query).first()
    if not receipt:
        raise NotFoundError("Recibo", receipt_id)
    return receipt


def get_by_id(session: Session, receipt_id: int, empresa_id: int) -> ReceiptRead:
    # Solo lee: no pasa por _get_receipt para no bloquear la fila de un recibo que nadie va a cambiar
    receipt = session.exec(
        select(Receipt).where(Receipt.id == receipt_id, Receipt.empresa_id == empresa_id)
    ).first()
    if not receipt:
        raise NotFoundError("Recibo", receipt_id)
    return _with_lines(session, receipt)


def cancel_receipt(session: Session, receipt_id: int, empresa_id: int) -> ReceiptRead:
    # El recibo llega bloqueado: si dos personas lo cancelan a la vez, la segunda espera, ve que ya
    # esta anulado y se rechaza, en vez de devolver dos veces el inventario
    receipt = _get_receipt(session, receipt_id, empresa_id)
    if receipt.estado != "emitido":
        raise BusinessError("Solo se puede cancelar un recibo emitido")

    # Se revierte cada salida que el recibo creo (items vendidos e insumos de fichas), con la
    # misma cantidad y costo: lo que realmente se descontó, no lo que hoy diga la ficha.
    salidas = session.exec(
        select(InventoryMovement).where(
            InventoryMovement.empresa_id == empresa_id,
            InventoryMovement.origen == "recibo",
            InventoryMovement.origen_id == receipt.id,
            InventoryMovement.tipo == "salida",
        )
    ).all()
    for salida in salidas:
        session.add(
            InventoryMovement(
                empresa_id=empresa_id,
                item_id=salida.item_id,
                tipo="entrada",
                cantidad=salida.cantidad,
                costo_unitario=salida.costo_unitario,
                origen="recibo",
                origen_id=receipt.id,
            )
        )

    # Todos los pagos del recibo se anulan, no se borran: el de contado, o los abonos si es a credito
    pagos = session.exec(
        select(AccountReceivablePayment).where(AccountReceivablePayment.recibo_id == receipt.id)
    ).all()
    for pago in pagos:
        pago.estado = "anulado"
        session.add(pago)

    receipt.estado = "anulado"
    session.add(receipt)
    session.commit()
    return _with_lines(session, receipt)


def register_payment(
    session: Session,
    receipt_id: int,
    empresa_id: int,
    monto: Decimal,
    nota: str,
    medio: str,
    numero_cuenta: str,
    referencia: str,
) -> ReceiptRead:
    """Registra un abono a un recibo a credito (historia 6), con la fecha de hoy en Colombia."""
    # El recibo llega bloqueado: si llegan dos abonos a la vez, el segundo espera y ve la deuda ya
    # rebajada por el primero, en vez de pasar los dos la validacion y pagar de mas.
    receipt = _get_receipt(session, receipt_id, empresa_id)
    if receipt.estado != "emitido" or receipt.condicion != "credito":
        raise BusinessError("Solo se puede abonar a un recibo emitido a credito")
    if monto <= 0:
        raise BusinessError("El abono debe ser mayor que 0")
    # El exponente de un Decimal dice cuantos decimales se escribieron: 1000.005 y 20.000 tienen -3.
    # Se rechaza aunque sean ceros: "20.000" casi siempre quiso decir veinte mil, no veinte pesos.
    if monto.as_tuple().exponent < -2:
        raise BusinessError("Escribe el monto sin puntos de miles, por ejemplo 20000")
    if monto > get_balance(session, receipt):
        raise BusinessError("El abono no puede ser mayor que la deuda del recibo")
    if len(nota) > MAX_PAYMENT_NOTE_LENGTH:
        raise BusinessError(f"La nota no puede tener mas de {MAX_PAYMENT_NOTE_LENGTH} caracteres")
    if not medio:
        raise BusinessError("El medio de pago es obligatorio")
    if numero_cuenta:
        # La cuenta registrada del cliente vale aunque su banco ya este inactivo en el catalogo
        # `session.get` lee al cliente sin el filtro de eliminados, como en el resto del recibo
        cliente = session.get(ThirdParty, receipt.tercero_id)
        if not is_third_party_account(cliente, medio, numero_cuenta):
            raise BusinessError("La cuenta no es la del cliente")
    elif medio != CASH and not is_active_bank(session, medio):
        raise BusinessError("Medio de pago invalido")
    if len(referencia) > MAX_PAYMENT_REFERENCE_LENGTH:
        raise BusinessError(
            f"La referencia no puede tener mas de {MAX_PAYMENT_REFERENCE_LENGTH} caracteres"
        )
    session.add(
        AccountReceivablePayment(
            empresa_id=empresa_id,
            recibo_id=receipt.id,
            monto=monto,
            fecha=today_in_colombia(),
            nota=nota,
            medio=medio,
            numero_cuenta=numero_cuenta,
            referencia=referencia,
        )
    )
    session.commit()
    return get_by_id(session, receipt.id, empresa_id)


def change_due_date(
    session: Session, receipt_id: int, empresa_id: int, fecha_vencimiento: date
) -> ReceiptRead:
    """Cambia la fecha de vencimiento de un recibo pendiente (historia 14).

    Se puede adelantar o aplazar, pero no poner una fecha que ya paso (hoy en Colombia).
    """
    receipt = _get_receipt(session, receipt_id, empresa_id)
    if (
        receipt.estado != "emitido"
        or receipt.condicion != "credito"
        or get_balance(session, receipt) <= 0
    ):
        raise BusinessError("Solo se puede cambiar el vencimiento de un recibo a credito pendiente")
    if fecha_vencimiento < today_in_colombia():
        raise BusinessError("La fecha de vencimiento no puede ser anterior a hoy")
    receipt.fecha_vencimiento = fecha_vencimiento
    session.add(receipt)
    session.commit()
    return get_by_id(session, receipt.id, empresa_id)
