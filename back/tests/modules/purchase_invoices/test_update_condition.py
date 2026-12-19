"""Historia 8o: cambiar una compra activa de contado a credito (o al reves) y su vencimiento. Pasar
a credito anula el pago de contado; pasar a contado lo crea por el total con la fecha de hoy."""

from datetime import timedelta
from decimal import Decimal

from sqlmodel import select

from app.modules.purchase_invoices.models import AccountPayablePayment, PurchaseInvoice
from tests.modules.purchase_invoices.test_router import (
    URL,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _register,
    _today_in_colombia,
)


def _update(logged_in_client, invoice_id, **data):
    return logged_in_client.patch(
        f"{URL}/{invoice_id}", json=data, headers=_csrf_headers(logged_in_client)
    )


def _payments(session, invoice_id) -> list[tuple[Decimal, str, str]]:
    """Los pagos de la compra como (monto, estado, fecha), del primero al ultimo."""
    return [
        (pago.monto, pago.estado, pago.fecha.isoformat())
        for pago in session.exec(
            select(AccountPayablePayment)
            .where(AccountPayablePayment.factura_compra_id == invoice_id)
            .order_by(AccountPayablePayment.id)
        ).all()
    ]


def _cash_purchase(logged_in_client, session) -> dict:
    """Una compra de contado de $10.000 (10 panes a $1.000), pagada hoy."""
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    return _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )


def test_update_to_credit_sets_due_date_and_voids_cash_payment(logged_in_client, session):
    compra = _cash_purchase(logged_in_client, session)
    hoy = _today_in_colombia()
    vence = (hoy + timedelta(days=30)).isoformat()

    response = _update(logged_in_client, compra["id"], condicion="credito", fecha_vencimiento=vence)

    assert response.status_code == 200
    corregida = response.json()
    assert corregida["condicion"] == "credito"
    assert corregida["fecha_vencimiento"] == vence
    # El pago de contado queda anulado (no se borra): la compra debe sus $10.000
    assert _payments(session, compra["id"]) == [(Decimal("10000"), "anulado", hoy.isoformat())]


def _credit_purchase(logged_in_client, session, dias_atras=0) -> dict:
    """Una compra a credito de $10.000 (10 panes a $1.000), que vence en 30 dias. Con `dias_atras`,
    se registro hace esos dias: al registrar, la fecha siempre es hoy, asi que se cambia en la
    base."""
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    hoy = _today_in_colombia()
    compra = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento=(hoy + timedelta(days=30)).isoformat(),
    )
    if dias_atras:
        invoice = session.get(PurchaseInvoice, compra["id"])
        invoice.fecha = hoy - timedelta(days=dias_atras)
        session.add(invoice)
        session.commit()
        compra["fecha"] = invoice.fecha.isoformat()
    return compra


def test_update_to_cash_sets_due_date_to_purchase_date_and_creates_payment_today(
    logged_in_client, session
):
    compra = _credit_purchase(logged_in_client, session, dias_atras=10)

    response = _update(logged_in_client, compra["id"], condicion="contado")

    assert response.status_code == 200
    corregida = response.json()
    assert corregida["condicion"] == "contado"
    # De contado vence el dia de la compra
    assert corregida["fecha_vencimiento"] == compra["fecha"]
    # Pagada por el total, el dia en que se hizo el cambio (no el de la compra)
    assert _payments(session, compra["id"]) == [
        (Decimal("10000"), "activo", _today_in_colombia().isoformat())
    ]


def test_update_back_to_cash_after_credit_keeps_voided_payment(logged_in_client, session):
    compra = _cash_purchase(logged_in_client, session)
    hoy = _today_in_colombia().isoformat()
    vence = (_today_in_colombia() + timedelta(days=30)).isoformat()
    _update(logged_in_client, compra["id"], condicion="credito", fecha_vencimiento=vence)

    response = _update(logged_in_client, compra["id"], condicion="contado")

    assert response.status_code == 200
    # El pago anulado queda como historial; el nuevo es el que cuenta
    assert _payments(session, compra["id"]) == [
        (Decimal("10000"), "anulado", hoy),
        (Decimal("10000"), "activo", hoy),
    ]


def test_update_lines_and_condition_together_uses_new_total(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)
    pan_id = compra["lineas"][0]["item_id"]

    # Se pago de contado, y eran 6 panes a $1.000 con $500 de impuesto
    response = _update(
        logged_in_client,
        compra["id"],
        condicion="contado",
        lineas=[{"item_id": pan_id, "cantidad": "6", "unidad": "und", "costo_unitario": "1000"}],
        impuestos_total="500",
    )

    assert response.status_code == 200
    assert _payments(session, compra["id"]) == [
        (Decimal("6500"), "activo", _today_in_colombia().isoformat())
    ]


def test_update_credit_due_date_only(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)
    vence = (_today_in_colombia() + timedelta(days=45)).isoformat()

    response = _update(logged_in_client, compra["id"], fecha_vencimiento=vence)

    assert response.status_code == 200
    assert response.json()["condicion"] == "credito"
    assert response.json()["fecha_vencimiento"] == vence
    # Sigue sin pagos: debe su total
    assert _payments(session, compra["id"]) == []


def test_update_accepts_past_due_date_not_before_purchase_date(logged_in_client, session):
    # Registrada hace 10 dias; de verdad vencia hace 5: es una correccion y se acepta
    compra = _credit_purchase(logged_in_client, session, dias_atras=10)
    vence = (_today_in_colombia() - timedelta(days=5)).isoformat()

    response = _update(logged_in_client, compra["id"], fecha_vencimiento=vence)

    assert response.status_code == 200
    assert response.json()["fecha_vencimiento"] == vence


def test_update_rejects_due_date_before_purchase_date(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session, dias_atras=10)
    vence_antes = (_today_in_colombia() - timedelta(days=11)).isoformat()

    response = _update(logged_in_client, compra["id"], fecha_vencimiento=vence_antes)

    assert response.status_code == 422
    assert response.json()["message"] == (
        "La fecha de vencimiento no puede ser anterior a la fecha de la compra"
    )
    [en_lista] = logged_in_client.get(URL).json()
    assert en_lista["fecha_vencimiento"] == compra["fecha_vencimiento"]


def test_update_to_credit_requires_due_date(logged_in_client, session):
    compra = _cash_purchase(logged_in_client, session)

    response = _update(logged_in_client, compra["id"], condicion="credito")

    assert response.status_code == 422
    assert response.json()["message"] == (
        "La fecha de vencimiento es obligatoria en una compra a credito"
    )
    [en_lista] = logged_in_client.get(URL).json()
    assert en_lista["condicion"] == "contado"
    assert _payments(session, compra["id"]) == [
        (Decimal("10000"), "activo", _today_in_colombia().isoformat())
    ]


def test_update_rejects_invalid_condition(logged_in_client, session):
    compra = _cash_purchase(logged_in_client, session)

    response = _update(logged_in_client, compra["id"], condicion="fiado")

    assert response.status_code == 422
    assert response.json()["message"] == "Condicion invalida: fiado"
    [en_lista] = logged_in_client.get(URL).json()
    assert en_lista["condicion"] == "contado"


def test_update_cash_purchase_ignores_due_date(logged_in_client, session):
    compra = _cash_purchase(logged_in_client, session)
    otra_fecha = (_today_in_colombia() + timedelta(days=30)).isoformat()

    # A contado el vencimiento no se mira, como al registrar: sigue siendo la fecha de la compra
    response = _update(logged_in_client, compra["id"], fecha_vencimiento=otra_fecha)

    assert response.status_code == 200
    assert response.json()["condicion"] == "contado"
    assert response.json()["fecha_vencimiento"] == compra["fecha"]
