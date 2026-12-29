import pytest
from sqlmodel import select

from app.modules.expenses.models import Expense, ExpensePayment
from app.modules.users.models import User
from tests.modules.expenses.conftest import EMAIL
from tests.modules.expenses.test_document import PDF, _upload
from tests.modules.expenses.test_payments import _credit_expense, _pay, _payment_rows
from tests.modules.purchase_invoices.test_locking import _sql_sent
from tests.modules.expenses.test_router import (
    _create_third_party,
    _csrf_headers,
    _expense,
    _list,
    _other_company,
    _post,
)

URL = "/api/v1/expenses"


def _create_expense(logged_in_client, **overrides) -> dict:
    acreedor_id = _create_third_party(logged_in_client)
    return _post(logged_in_client, _expense(logged_in_client, acreedor_id, **overrides)).json()


def _delete(logged_in_client, expense_id):
    return logged_in_client.delete(f"{URL}/{expense_id}", headers=_csrf_headers(logged_in_client))


def test_delete_expense_returns_204_and_hides_it_from_the_list(logged_in_client):
    gasto = _create_expense(logged_in_client)

    response = _delete(logged_in_client, gasto["id"])

    assert response.status_code == 204
    assert [g["id"] for g in _list(logged_in_client)] == []


def test_delete_expense_marks_when_and_who_without_removing_the_row(logged_in_client, session):
    gasto = _create_expense(logged_in_client)

    _delete(logged_in_client, gasto["id"])

    session.expire_all()
    fila = session.get(Expense, gasto["id"])
    assert fila is not None
    assert fila.deleted_at is not None
    usuario = session.exec(select(User).where(User.email == EMAIL)).one()
    assert fila.deleted_by_id == usuario.id


def test_delete_cash_expense_voids_its_payment(logged_in_client, session):
    gasto = _create_expense(logged_in_client)

    _delete(logged_in_client, gasto["id"])

    session.expire_all()
    pagos = session.exec(select(ExpensePayment).where(ExpensePayment.gasto_id == gasto["id"])).all()
    # El pago no se borra: queda anulado y ya no cuenta como pagado
    assert [p.estado for p in pagos] == ["anulado"]


def test_delete_expense_keeps_its_document_in_storage(logged_in_client, session, storage):
    gasto = _create_expense(logged_in_client)
    _upload(logged_in_client, gasto["id"], PDF)
    ruta = session.get(Expense, gasto["id"]).adjunto_ruta

    _delete(logged_in_client, gasto["id"])

    assert storage.read(ruta) == PDF


def test_delete_expense_keeps_its_invoice_number_taken(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    gasto = _post(logged_in_client, _expense(logged_in_client, acreedor_id)).json()
    _delete(logged_in_client, gasto["id"])

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id))

    assert response.status_code == 422
    assert response.json()["message"] == "Ya registraste la factura FE-100 de este acreedor"


@pytest.mark.parametrize("caso", ["otra_empresa", "ya_eliminado"])
def test_delete_expense_returns_404_for_another_company_or_already_deleted(
    logged_in_client, session, caso
):
    gasto = _create_expense(logged_in_client)
    if caso == "otra_empresa":
        fila = session.get(Expense, gasto["id"])
        fila.empresa_id = _other_company(session).id
        session.add(fila)
        session.flush()
    else:
        _delete(logged_in_client, gasto["id"])

    response = _delete(logged_in_client, gasto["id"])

    assert response.status_code == 404


def test_delete_expense_requires_authentication(client):
    response = client.delete(f"{URL}/1")

    assert response.status_code == 401


def test_delete_expense_with_payments_voids_them(logged_in_client, session):
    # Decidido en la 9j: un gasto con abonos se elimina, y sus abonos pasan a anulado para que el
    # flujo de caja no cuente plata de un gasto que ya no existe
    gasto = _credit_expense(logged_in_client)
    _pay(logged_in_client, gasto["id"], monto="300000")
    _pay(logged_in_client, gasto["id"], monto="100000")

    response = _delete(logged_in_client, gasto["id"])

    assert response.status_code == 204
    session.expire_all()
    assert [pago.estado for pago in _payment_rows(session, gasto["id"])] == ["anulado", "anulado"]


def test_delete_expense_locks_the_expense(logged_in_client, session, connection):
    # Si un abono y la eliminacion llegan a la vez, uno espera al otro: la eliminacion ve el abono
    # que entro y tambien lo anula (code review del modulo Cuentas por pagar)
    gasto = _credit_expense(logged_in_client)

    with _sql_sent(connection) as enviadas:
        response = _delete(logged_in_client, gasto["id"])

    assert response.status_code == 204
    assert any("FROM gastos" in sql and "FOR UPDATE" in sql for sql, _ in enviadas)
