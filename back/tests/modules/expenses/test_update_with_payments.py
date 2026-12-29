"""Historia 9n: un gasto con abonos no cambia su monto ni su acreedor, igual que una compra con abonos
(9h). Un abono es un pago activo de un gasto a credito; el pago de contado no cuenta. La fecha, la
descripcion, el tipo y el vencimiento siguen editables."""

from decimal import Decimal

from app.modules.expenses.models import Expense
from tests.modules.expenses.test_payments import _credit_expense, _pay, _payment_rows
from tests.modules.purchase_invoices.test_locking import _sql_sent
from tests.modules.expenses.test_router import URL, _create_third_party, _csrf_headers, _type_id


def _patch(logged_in_client, expense_id, **body):
    return logged_in_client.patch(
        f"{URL}/{expense_id}", json=body, headers=_csrf_headers(logged_in_client)
    )


def _credit_expense_with_payment(logged_in_client) -> dict:
    """Un gasto a credito de $800.000 con un abono de $300.000: debe $500.000."""
    gasto = _credit_expense(logged_in_client)
    assert _pay(logged_in_client, gasto["id"], monto="300000").status_code == 201
    return gasto


def _assert_unchanged(session, gasto: dict) -> None:
    """El gasto quedo como estaba: el mismo monto y acreedor, y su abono intacto."""
    session.expire_all()
    expense = session.get(Expense, gasto["id"])
    assert expense.monto == Decimal("800000.00")
    assert expense.tercero_id == gasto["tercero_id"]
    assert [(p.monto, p.estado) for p in _payment_rows(session, gasto["id"])] == [
        (Decimal("300000.00"), "activo")
    ]


def test_update_expense_with_payments_rejects_another_amount(logged_in_client, session):
    gasto = _credit_expense_with_payment(logged_in_client)

    response = _patch(logged_in_client, gasto["id"], monto="300000")

    assert response.status_code == 422
    assert response.json()["message"] == "No se puede cambiar el monto de un gasto con abonos"
    _assert_unchanged(session, gasto)


def test_update_expense_with_payments_rejects_another_creditor(logged_in_client, session):
    gasto = _credit_expense_with_payment(logged_in_client)
    otro_id = _create_third_party(logged_in_client, nombre="Otro acreedor", documento="901")

    response = _patch(logged_in_client, gasto["id"], tercero_id=otro_id)

    assert response.status_code == 422
    assert response.json()["message"] == "No se puede cambiar el acreedor de un gasto con abonos"
    _assert_unchanged(session, gasto)


def test_update_expense_with_payments_corrects_date_description_type_and_due_date(
    logged_in_client, session
):
    gasto = _credit_expense_with_payment(logged_in_client)
    marketing_id = _type_id(logged_in_client, "Marketing")

    response = _patch(
        logged_in_client,
        gasto["id"],
        fecha="2026-11-28",
        descripcion="Arriendo de noviembre",
        tipo_gasto_id=marketing_id,
        fecha_vencimiento="2027-02-15",
    )

    assert response.status_code == 200
    corregido = response.json()
    assert corregido["fecha"] == "2026-11-28"
    assert corregido["descripcion"] == "Arriendo de noviembre"
    assert corregido["tipo_gasto_nombre"] == "Marketing"
    assert corregido["fecha_vencimiento"] == "2027-02-15"
    # El abono y la deuda no cambian: sigue debiendo $500.000
    _assert_unchanged(session, gasto)
    [cuenta] = logged_in_client.get(f"{URL}/accounts-payable").json()
    assert cuenta["saldo"] == "500000.00"


def test_update_expense_with_payments_accepts_the_same_amount_and_creditor(
    logged_in_client, session
):
    # El formulario manda siempre el monto y el acreedor: el mismo valor no es un cambio
    gasto = _credit_expense_with_payment(logged_in_client)

    response = _patch(
        logged_in_client,
        gasto["id"],
        monto="800000",
        tercero_id=gasto["tercero_id"],
        descripcion="Arriendo corregido",
    )

    assert response.status_code == 200
    assert response.json()["descripcion"] == "Arriendo corregido"
    _assert_unchanged(session, gasto)


def test_update_credit_expense_without_payments_changes_amount_and_creditor(logged_in_client):
    gasto = _credit_expense(logged_in_client)
    otro_id = _create_third_party(logged_in_client, nombre="Otro acreedor", documento="901")

    response = _patch(logged_in_client, gasto["id"], monto="750000", tercero_id=otro_id)

    assert response.status_code == 200
    assert response.json()["monto"] == "750000.00"
    assert response.json()["tercero_id"] == otro_id


def test_update_expense_locks_the_expense(logged_in_client, session, connection):
    # Si una edicion y un abono llegan a la vez, la edicion espera y ve el abono que entro
    gasto = _credit_expense(logged_in_client)

    with _sql_sent(connection) as enviadas:
        response = _patch(logged_in_client, gasto["id"], descripcion="Arriendo corregido")

    assert response.status_code == 200
    assert any("FROM gastos" in sql and "FOR UPDATE" in sql for sql, _ in enviadas)
