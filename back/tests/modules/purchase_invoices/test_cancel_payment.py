"""Historia 9o: quitar un abono de una compra. Quitar es anular: el pago pasa a `anulado`, no se
borra, deja de contar para la deuda y deja de salir en el resumen. Quien lo anulo queda en su
auditoria."""

from app.modules.purchase_invoices.models import AccountPayablePayment
from tests.modules.purchase_invoices.test_locking import _locks_the_purchase, _sql_sent
from tests.modules.purchase_invoices.test_payments import (
    _credit_purchase,
    _pay,
    _payment_rows,
)
from tests.modules.purchase_invoices.test_router import (
    URL,
    _cancel,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _register,
)


def _cancel_payment(logged_in_client, invoice_id, payment_id):
    return logged_in_client.post(
        f"{URL}/{invoice_id}/payments/{payment_id}/cancel",
        headers=_csrf_headers(logged_in_client),
    )


def _credit_purchase_with_payments(logged_in_client, session) -> tuple[dict, list[int]]:
    """Una compra a credito de $10.000 con dos abonos: $4.000 y $1.000. Debe $5.000. Devuelve la
    compra y los ids de sus abonos, del primero al ultimo."""
    compra = _credit_purchase(logged_in_client, session)
    _pay(logged_in_client, compra["id"], monto="4000")
    _pay(logged_in_client, compra["id"], monto="1000")
    return compra, [pago.id for pago in _payment_rows(session, compra["id"])]


def test_cancel_payment_voids_it_and_raises_the_balance(logged_in_client, session):
    compra, [primero, segundo] = _credit_purchase_with_payments(logged_in_client, session)

    response = _cancel_payment(logged_in_client, compra["id"], primero)

    assert response.status_code == 200
    # Se quito el de $4.000: queda solo el de $1.000, y debe $9.000
    assert response.json()["pagado"] == "1000.00"
    assert response.json()["saldo"] == "9000.00"
    assert [pago["id"] for pago in response.json()["pagos"]] == [segundo]
    # La fila no se borra: queda anulada, como historial
    session.expire_all()
    assert [(pago.id, pago.estado) for pago in _payment_rows(session, compra["id"])] == [
        (primero, "anulado"),
        (segundo, "activo"),
    ]


def test_cancel_payment_of_paid_purchase_makes_it_pending_again(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)
    _pay(logged_in_client, compra["id"], monto="10000")
    [pago] = _payment_rows(session, compra["id"])

    response = _cancel_payment(logged_in_client, compra["id"], pago.id)

    # Estaba pagada; sin el abono vuelve a deber su total: el front la muestra «Pendiente»
    assert response.json()["saldo"] == "10000.00"
    cuentas = logged_in_client.get(f"{URL}/accounts-payable").json()
    assert [(cuenta["id"], cuenta["saldo"]) for cuenta in cuentas] == [(compra["id"], "10000.00")]


def test_cancel_payment_records_who_voided_it(
    logged_in_client, session, log_in_as_other_admin
):
    compra, [primero, _] = _credit_purchase_with_payments(logged_in_client, session)
    # Lo registro el primer Admin; lo quita Maria
    maria_id = log_in_as_other_admin(logged_in_client)

    _cancel_payment(logged_in_client, compra["id"], primero)

    session.expire_all()
    pago = session.get(AccountPayablePayment, primero)
    assert pago.updated_by_id == maria_id
    assert pago.created_by_id != maria_id


def test_cancel_payment_rejects_already_voided_payment(logged_in_client, session):
    compra, [primero, _] = _credit_purchase_with_payments(logged_in_client, session)
    _cancel_payment(logged_in_client, compra["id"], primero)

    response = _cancel_payment(logged_in_client, compra["id"], primero)

    assert response.status_code == 422
    assert response.json()["message"] == "Este abono ya fue quitado"


def test_cancel_payment_rejects_cancelled_purchase(logged_in_client, session):
    compra, [primero, _] = _credit_purchase_with_payments(logged_in_client, session)
    assert _cancel(logged_in_client, compra["id"]).status_code == 200

    response = _cancel_payment(logged_in_client, compra["id"], primero)

    assert response.status_code == 422
    assert (
        response.json()["message"]
        == "Solo se puede quitar un abono de una compra activa a credito"
    )


def test_cancel_payment_returns_404_for_deleted_or_other_company_purchase(
    logged_in_client, session
):
    compra, [primero, _] = _credit_purchase_with_payments(logged_in_client, session)
    assert _cancel(logged_in_client, compra["id"]).status_code == 200
    borrado = logged_in_client.delete(
        f"{URL}/{compra['id']}", headers=_csrf_headers(logged_in_client)
    )
    assert borrado.status_code == 204

    # Eliminada: para la API no existe. Un id que no es de la empresa responde igual
    assert _cancel_payment(logged_in_client, compra["id"], primero).status_code == 404
    assert _cancel_payment(logged_in_client, 999999, primero).status_code == 404


def test_cancel_payment_returns_404_for_payment_of_another_purchase(logged_in_client, session):
    compra, _ = _credit_purchase_with_payments(logged_in_client, session)
    # Otra compra a credito del mismo proveedor, con su propio abono
    leche = _create_item(logged_in_client, session, nombre="Leche")
    otra = _register(
        logged_in_client,
        compra["tercero_id"],
        [_line(leche, cantidad="1", costo_unitario="5000")],
        numero_documento="FAC-OTRA",
        condicion="credito",
        fecha_vencimiento="2027-01-31",
    )
    _pay(logged_in_client, otra["id"], monto="2000")
    [ajeno] = _payment_rows(session, otra["id"])

    response = _cancel_payment(logged_in_client, compra["id"], ajeno.id)

    assert response.status_code == 404
    session.expire_all()
    assert session.get(AccountPayablePayment, ajeno.id).estado == "activo"


def test_cancel_payment_locks_the_purchase(logged_in_client, session, connection):
    compra, [primero, _] = _credit_purchase_with_payments(logged_in_client, session)

    with _sql_sent(connection) as enviadas:
        response = _cancel_payment(logged_in_client, compra["id"], primero)

    assert response.status_code == 200
    assert _locks_the_purchase(enviadas)


def test_purchase_without_payments_after_cancelling_them_can_be_corrected(
    logged_in_client, session
):
    compra, ids = _credit_purchase_with_payments(logged_in_client, session)
    for payment_id in ids:
        _cancel_payment(logged_in_client, compra["id"], payment_id)
    otro_id = _create_proveedor(logged_in_client, nombre="Otro Proveedor", documento="456")
    leche = _create_item(logged_in_client, session, nombre="Leche")

    # Sin abonos activos ya no aplica la regla de la 9h: cambian el proveedor y las lineas
    response = logged_in_client.patch(
        f"{URL}/{compra['id']}",
        json={"tercero_id": otro_id, "lineas": [_line(leche, cantidad="2", costo_unitario="3000")]},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["tercero_id"] == otro_id
    assert response.json()["total"] == "6000.00"


def test_cancel_payment_requires_authentication(client):
    response = client.post(f"{URL}/1/payments/1/cancel")

    assert response.status_code == 401
