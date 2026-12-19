"""Historia 9h: una compra con abonos no se corrige ni cambia de condicion. Un abono es un pago
activo de una compra a credito. Las notas y el vencimiento siguen editables. Cada rechazo deja la
compra, su inventario y sus pagos como estaban."""

from datetime import timedelta
from decimal import Decimal

from sqlmodel import select

from app.modules.items.models import InventoryMovement
from app.modules.purchase_invoices.models import AccountPayablePayment, PurchaseInvoice
from tests.modules.purchase_invoices.test_router import (
    URL,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _register,
    _stock,
    _today_in_colombia,
)


def _update(logged_in_client, invoice_id, **data):
    return logged_in_client.patch(
        f"{URL}/{invoice_id}", json=data, headers=_csrf_headers(logged_in_client)
    )


def _pay(logged_in_client, invoice_id, monto):
    response = logged_in_client.post(
        f"{URL}/{invoice_id}/payments",
        json={"monto": monto, "medio": "Efectivo"},
        headers=_csrf_headers(logged_in_client),
    )
    assert response.status_code == 201
    return response.json()


def _credit_purchase_with_payment(logged_in_client, session) -> tuple[dict, dict]:
    """Una compra a credito de 10 panes a $1.000 ($10.000) con un abono de $4.000. Devuelve la
    compra tal como quedo despues del abono y el pan."""
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento=(_today_in_colombia() + timedelta(days=30)).isoformat(),
    )
    return _pay(logged_in_client, compra["id"], "4000"), pan


def _payment_rows(session, invoice_id) -> list[tuple[Decimal, str]]:
    """Los pagos de la compra como (monto, estado), del primero al ultimo."""
    return [
        (pago.monto, pago.estado)
        for pago in session.exec(
            select(AccountPayablePayment)
            .where(AccountPayablePayment.factura_compra_id == invoice_id)
            .order_by(AccountPayablePayment.id)
        ).all()
    ]


def _movements(session, invoice_id) -> list[tuple[str, Decimal]]:
    return [
        (movimiento.tipo, movimiento.cantidad)
        for movimiento in session.exec(
            select(InventoryMovement)
            .where(InventoryMovement.origen == "compra", InventoryMovement.origen_id == invoice_id)
            .order_by(InventoryMovement.id)
        ).all()
    ]


def _assert_untouched(logged_in_client, session, compra):
    """La compra sigue como estaba: el mismo total, las mismas lineas, el mismo inventario y
    solo su abono."""
    actual = logged_in_client.get(URL).json()[0]
    assert actual["total"] == compra["total"]
    assert actual["proveedor_nombre"] == compra["proveedor_nombre"]
    assert actual["condicion"] == "credito"
    assert [linea["id"] for linea in actual["lineas"]] == [linea["id"] for linea in compra["lineas"]]
    assert _payment_rows(session, compra["id"]) == [(Decimal("4000.00"), "activo")]
    assert _movements(session, compra["id"]) == [("entrada", Decimal("10"))]
    assert _stock(logged_in_client, "Pan") == Decimal("10")


def test_update_lines_rejects_purchase_with_payments(logged_in_client, session):
    compra, pan = _credit_purchase_with_payment(logged_in_client, session)

    # Bajar la cantidad a 5 dejaria el total en $5.000, por debajo de lo abonado y con deuda
    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad="5", costo_unitario="1000")],
        impuestos_total="0",
    )

    assert response.status_code == 422
    assert response.json()["message"] == "No se puede corregir una compra con abonos"
    _assert_untouched(logged_in_client, session, compra)


def test_update_tax_rejects_purchase_with_payments(logged_in_client, session):
    compra, pan = _credit_purchase_with_payment(logged_in_client, session)

    # Las mismas lineas, pero la factura traia $1.900 de IVA: el total cambiaria
    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad="10", costo_unitario="1000")],
        impuestos_total="1900",
    )

    assert response.status_code == 422
    assert response.json()["message"] == "No se puede corregir una compra con abonos"
    _assert_untouched(logged_in_client, session, compra)


def test_update_supplier_rejects_purchase_with_payments(logged_in_client, session):
    compra, _ = _credit_purchase_with_payment(logged_in_client, session)
    # Otro proveedor activo de la misma empresa: sin los abonos, el cambio seria valido
    otro_id = _create_proveedor(logged_in_client, nombre="Otro Proveedor", documento="456")

    response = _update(logged_in_client, compra["id"], tercero_id=otro_id)

    assert response.status_code == 422
    assert response.json()["message"] == "No se puede cambiar el proveedor de una compra con abonos"
    _assert_untouched(logged_in_client, session, compra)


def test_update_to_cash_rejects_purchase_with_payments(logged_in_client, session):
    compra, _ = _credit_purchase_with_payment(logged_in_client, session)

    response = _update(logged_in_client, compra["id"], condicion="contado")

    assert response.status_code == 422
    assert response.json()["message"] == "No se puede cambiar la condicion de una compra con abonos"
    _assert_untouched(logged_in_client, session, compra)


def test_update_notes_and_due_date_keep_working_with_payments(logged_in_client, session):
    compra, pan = _credit_purchase_with_payment(logged_in_client, session)
    nuevo_vencimiento = (_today_in_colombia() + timedelta(days=60)).isoformat()

    # El formulario manda siempre las lineas, el impuesto y la condicion, aunque no cambien
    response = _update(
        logged_in_client,
        compra["id"],
        notas="Quedamos en pagar a fin de mes",
        fecha_vencimiento=nuevo_vencimiento,
        condicion="credito",
        lineas=[_line(pan, cantidad="10", costo_unitario="1000")],
        impuestos_total="0",
    )

    assert response.status_code == 200
    guardada = response.json()
    assert guardada["notas"] == "Quedamos en pagar a fin de mes"
    assert guardada["fecha_vencimiento"] == nuevo_vencimiento
    # Lo pagado no se toco: el abono sigue, las mismas lineas y el mismo inventario
    assert guardada["pagado"] == "4000.00"
    assert guardada["saldo"] == "6000.00"
    assert [linea["id"] for linea in guardada["lineas"]] == [
        linea["id"] for linea in compra["lineas"]
    ]
    assert _payment_rows(session, compra["id"]) == [(Decimal("4000.00"), "activo")]
    assert _movements(session, compra["id"]) == [("entrada", Decimal("10"))]


def test_update_still_works_when_payments_were_voided(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento=(_today_in_colombia() + timedelta(days=30)).isoformat(),
    )
    # Un abono ya anulado (todavia no hay forma de anular uno por la API): se crea en la base
    session.add(
        AccountPayablePayment(
            empresa_id=session.get(PurchaseInvoice, compra["id"]).empresa_id,
            factura_compra_id=compra["id"],
            monto=Decimal("4000"),
            fecha=_today_in_colombia(),
            estado="anulado",
            medio="Efectivo",
        )
    )
    session.flush()

    # Sin abonos activos, se corrige como siempre: las lineas, el proveedor y la condicion
    otro_id = _create_proveedor(logged_in_client, nombre="Otro Proveedor", documento="456")
    response = _update(
        logged_in_client,
        compra["id"],
        tercero_id=otro_id,
        condicion="contado",
        lineas=[_line(pan, cantidad="5", costo_unitario="1000")],
    )

    assert response.status_code == 200
    corregida = response.json()
    assert corregida["proveedor_nombre"] == "Otro Proveedor"
    assert corregida["condicion"] == "contado"
    assert corregida["total"] == "5000.00"
