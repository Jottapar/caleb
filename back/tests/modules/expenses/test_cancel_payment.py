"""Historia 9o: quitar un abono de un gasto. Quitar es anular: el pago pasa a `anulado`, no se borra,
deja de contar para la deuda y deja de salir en el resumen. Quien lo anulo queda en su auditoria."""

from app.modules.expenses.models import ExpensePayment
from tests.modules.expenses.test_payments import (
    _credit_expense,
    _pay,
    _payment_rows,
)
from tests.modules.expenses.test_router import (
    URL,
    _create_third_party,
    _csrf_headers,
    _expense,
    _post,
)
from tests.modules.purchase_invoices.test_locking import _sql_sent


def _cancel_payment(logged_in_client, expense_id, payment_id):
    return logged_in_client.post(
        f"{URL}/{expense_id}/payments/{payment_id}/cancel",
        headers=_csrf_headers(logged_in_client),
    )


def _credit_expense_with_payments(logged_in_client, session) -> tuple[dict, list[int]]:
    """Un gasto a credito de $800.000 con dos abonos: $300.000 y $100.000. Debe $400.000.
    Devuelve el gasto y los ids de sus abonos, del primero al ultimo."""
    gasto = _credit_expense(logged_in_client)
    _pay(logged_in_client, gasto["id"], monto="300000")
    _pay(logged_in_client, gasto["id"], monto="100000")
    return gasto, [pago.id for pago in _payment_rows(session, gasto["id"])]


def test_cancel_payment_voids_it_and_raises_the_balance(logged_in_client, session):
    gasto, [primero, segundo] = _credit_expense_with_payments(logged_in_client, session)

    response = _cancel_payment(logged_in_client, gasto["id"], primero)

    assert response.status_code == 200
    # Se quito el de $300.000: queda solo el de $100.000, y debe $700.000
    assert response.json()["pagado"] == "100000.00"
    assert response.json()["saldo"] == "700000.00"
    assert [pago["id"] for pago in response.json()["pagos"]] == [segundo]
    # La fila no se borra: queda anulada, como historial
    session.expire_all()
    assert [(pago.id, pago.estado) for pago in _payment_rows(session, gasto["id"])] == [
        (primero, "anulado"),
        (segundo, "activo"),
    ]


def test_cancel_payment_of_paid_expense_makes_it_pending_again(logged_in_client, session):
    gasto = _credit_expense(logged_in_client)
    _pay(logged_in_client, gasto["id"], monto="800000")
    [pago] = _payment_rows(session, gasto["id"])

    response = _cancel_payment(logged_in_client, gasto["id"], pago.id)

    # Estaba pagado; sin el abono vuelve a deber su monto: el front lo muestra «Pendiente»
    assert response.json()["saldo"] == "800000.00"
    cuentas = logged_in_client.get(f"{URL}/accounts-payable").json()
    assert [(cuenta["id"], cuenta["saldo"]) for cuenta in cuentas] == [(gasto["id"], "800000.00")]


def test_cancel_payment_records_who_voided_it(logged_in_client, session, log_in_as_other_admin):
    gasto, [primero, _] = _credit_expense_with_payments(logged_in_client, session)
    # Lo registro el primer Admin; lo quita Maria
    maria_id = log_in_as_other_admin(logged_in_client)

    _cancel_payment(logged_in_client, gasto["id"], primero)

    session.expire_all()
    pago = session.get(ExpensePayment, primero)
    assert pago.updated_by_id == maria_id
    assert pago.created_by_id != maria_id


def test_cancel_payment_rejects_already_voided_payment(logged_in_client, session):
    gasto, [primero, _] = _credit_expense_with_payments(logged_in_client, session)
    _cancel_payment(logged_in_client, gasto["id"], primero)

    response = _cancel_payment(logged_in_client, gasto["id"], primero)

    assert response.status_code == 422
    assert response.json()["message"] == "Este abono ya fue quitado"


def test_cancel_payment_rejects_cash_expense(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    # De contado: su unico pago es el de contado, no un abono
    gasto = _post(logged_in_client, _expense(logged_in_client, acreedor_id)).json()
    [pago] = _payment_rows(session, gasto["id"])

    response = _cancel_payment(logged_in_client, gasto["id"], pago.id)

    assert response.status_code == 422
    assert response.json()["message"] == "Solo se puede quitar un abono de un gasto a credito"
    session.expire_all()
    assert session.get(ExpensePayment, pago.id).estado == "activo"


def test_cancel_payment_returns_404_for_deleted_or_other_company_expense(
    logged_in_client, session
):
    gasto, [primero, _] = _credit_expense_with_payments(logged_in_client, session)
    borrado = logged_in_client.delete(
        f"{URL}/{gasto['id']}", headers=_csrf_headers(logged_in_client)
    )
    assert borrado.status_code == 204

    # Eliminado: para la API no existe. Un id que no es de la empresa responde igual
    assert _cancel_payment(logged_in_client, gasto["id"], primero).status_code == 404
    assert _cancel_payment(logged_in_client, 999999, primero).status_code == 404


def test_cancel_payment_returns_404_for_payment_of_another_expense(logged_in_client, session):
    gasto, _ = _credit_expense_with_payments(logged_in_client, session)
    # Otro gasto a credito del mismo acreedor, con su propio abono
    otro = _credit_expense(
        logged_in_client, tercero_id=gasto["tercero_id"], numero_documento="FE-OTRO"
    )
    _pay(logged_in_client, otro["id"], monto="2000")
    [ajeno] = _payment_rows(session, otro["id"])

    response = _cancel_payment(logged_in_client, gasto["id"], ajeno.id)

    assert response.status_code == 404
    session.expire_all()
    assert session.get(ExpensePayment, ajeno.id).estado == "activo"


def test_cancel_payment_locks_the_expense(logged_in_client, session, connection):
    gasto, [primero, _] = _credit_expense_with_payments(logged_in_client, session)

    with _sql_sent(connection) as enviadas:
        response = _cancel_payment(logged_in_client, gasto["id"], primero)

    assert response.status_code == 200
    assert any("FROM gastos" in sql and "FOR UPDATE" in sql for sql, _ in enviadas)


def test_expense_without_payments_after_cancelling_them_can_be_corrected(
    logged_in_client, session
):
    gasto, ids = _credit_expense_with_payments(logged_in_client, session)
    for payment_id in ids:
        _cancel_payment(logged_in_client, gasto["id"], payment_id)
    otro_id = _create_third_party(logged_in_client, nombre="Otro acreedor", documento="901")

    # Sin abonos activos ya no aplica la regla de la 9n: cambian el monto y el acreedor
    response = logged_in_client.patch(
        f"{URL}/{gasto['id']}",
        json={"monto": "750000", "tercero_id": otro_id},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["monto"] == "750000.00"
    assert response.json()["tercero_id"] == otro_id


def test_cancel_payment_requires_authentication(client):
    response = client.post(f"{URL}/1/payments/1/cancel")

    assert response.status_code == 401
