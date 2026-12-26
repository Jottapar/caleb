from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlmodel import select

from app.modules.expense_types.models import ExpenseType
from app.modules.expenses.models import Expense, ExpensePayment
from tests.modules.expenses.test_router import (
    THIRD_PARTIES_URL,
    _create_third_party,
    _csrf_headers,
    _expense,
    _other_company,
    _post,
    _today_in_colombia,
    _type_id,
)

URL = "/api/v1/expenses"


def _create_expense(logged_in_client, **overrides) -> dict:
    acreedor_id = _create_third_party(logged_in_client)
    return _post(logged_in_client, _expense(logged_in_client, acreedor_id, **overrides)).json()


def _deactivate(logged_in_client, tercero_id: int) -> None:
    logged_in_client.patch(
        f"{THIRD_PARTIES_URL}/{tercero_id}",
        json={"activo": False},
        headers=_csrf_headers(logged_in_client),
    )


def _patch(logged_in_client, expense_id, body: dict):
    return logged_in_client.patch(
        f"{URL}/{expense_id}", json=body, headers=_csrf_headers(logged_in_client)
    )


def test_update_expense_changes_its_data_and_returns_it(logged_in_client):
    gasto = _create_expense(logged_in_client)
    nuevo_acreedor = _create_third_party(logged_in_client, nombre="Imprenta", documento="901")
    marketing = _type_id(logged_in_client, "Marketing")

    response = _patch(
        logged_in_client,
        gasto["id"],
        {
            "fecha": "2026-11-30",
            "tercero_id": nuevo_acreedor,
            "descripcion": "Volantes de navidad",
            "monto": "80000",
            "tipo_gasto_id": marketing,
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["fecha"] == "2026-11-30"
    assert body["tercero_id"] == nuevo_acreedor
    assert body["tercero_nombre"] == "Imprenta"
    assert body["descripcion"] == "Volantes de navidad"
    assert body["monto"] == "80000.00"
    assert body["tipo_gasto_id"] == marketing
    assert body["tipo_gasto_nombre"] == "Marketing"
    # La lista muestra el gasto corregido
    listado = logged_in_client.get(URL).json()
    assert next(g for g in listado if g["id"] == gasto["id"])["descripcion"] == "Volantes de navidad"


def _assert_unchanged(session, response, status_code, gasto: dict, message=None):
    """La edicion rechazada responde el error y deja el gasto y su pago como estaban."""
    assert response.status_code == status_code
    if message is not None:
        assert response.json()["message"] == message
    session.expire_all()
    fila = session.get(Expense, gasto["id"])
    assert fila.descripcion == gasto["descripcion"]
    assert str(fila.monto) == gasto["monto"]
    assert fila.fecha.isoformat() == gasto["fecha"]
    assert fila.tercero_id == gasto["tercero_id"]
    assert fila.tipo_gasto_id == gasto["tipo_gasto_id"]
    pago = session.exec(select(ExpensePayment).where(ExpensePayment.gasto_id == gasto["id"])).one()
    assert str(pago.monto) == gasto["monto"]
    assert pago.fecha.isoformat() == gasto["fecha"]


def test_update_expense_does_not_change_invoice_number_or_condition(logged_in_client):
    gasto = _create_expense(logged_in_client)

    response = _patch(
        logged_in_client,
        gasto["id"],
        {"numero_documento": "OTRO-1", "condicion": "credito", "descripcion": "Arriendo"},
    )

    assert response.status_code == 200
    assert response.json()["numero_documento"] == "FE-100"
    assert response.json()["condicion"] == "contado"
    assert response.json()["descripcion"] == "Arriendo"


def test_update_expense_returns_422_when_amount_is_not_positive(logged_in_client, session):
    gasto = _create_expense(logged_in_client)

    response = _patch(logged_in_client, gasto["id"], {"monto": "0"})

    _assert_unchanged(session, response, 422, gasto, "El monto del gasto debe ser mayor que 0")


def test_update_expense_returns_422_when_date_is_after_today(logged_in_client, session):
    gasto = _create_expense(logged_in_client)
    manana = (_today_in_colombia() + timedelta(days=1)).isoformat()

    response = _patch(logged_in_client, gasto["id"], {"fecha": manana})

    _assert_unchanged(
        session, response, 422, gasto, "La fecha del gasto no puede ser posterior a hoy"
    )


def test_update_expense_returns_422_when_description_is_blank(logged_in_client, session):
    gasto = _create_expense(logged_in_client)

    response = _patch(logged_in_client, gasto["id"], {"descripcion": "   "})

    _assert_unchanged(session, response, 422, gasto, "La descripcion del gasto es obligatoria")


def test_update_expense_returns_422_when_new_creditor_is_inactive(logged_in_client, session):
    gasto = _create_expense(logged_in_client)
    inactivo = _create_third_party(logged_in_client, nombre="Imprenta", documento="901")
    _deactivate(logged_in_client, inactivo)

    response = _patch(logged_in_client, gasto["id"], {"tercero_id": inactivo})

    _assert_unchanged(session, response, 422, gasto, "El acreedor Imprenta esta inactivo")


def test_update_expense_returns_422_when_new_creditor_already_has_that_invoice_number(
    logged_in_client, session
):
    gasto = _create_expense(logged_in_client)
    otro = _create_third_party(logged_in_client, nombre="Imprenta", documento="901")
    _post(logged_in_client, _expense(logged_in_client, otro, numero_documento="fe-100"))

    response = _patch(logged_in_client, gasto["id"], {"tercero_id": otro})

    _assert_unchanged(
        session, response, 422, gasto, "Ya registraste la factura FE-100 de este acreedor"
    )


def test_update_expense_keeps_an_inactive_creditor_that_did_not_change(logged_in_client, session):
    gasto = _create_expense(logged_in_client)
    _deactivate(logged_in_client, gasto["tercero_id"])

    # El formulario manda siempre el acreedor, aunque no se haya cambiado
    response = _patch(
        logged_in_client,
        gasto["id"],
        {"tercero_id": gasto["tercero_id"], "descripcion": "Arriendo corregido"},
    )

    assert response.status_code == 200
    assert response.json()["descripcion"] == "Arriendo corregido"


def test_update_expense_returns_404_when_expense_type_is_from_another_company(
    logged_in_client, session
):
    gasto = _create_expense(logged_in_client)
    tipo_ajeno = ExpenseType(empresa_id=_other_company(session).id, nombre="Ajeno")
    session.add(tipo_ajeno)
    session.flush()

    response = _patch(logged_in_client, gasto["id"], {"tipo_gasto_id": tipo_ajeno.id})

    _assert_unchanged(session, response, 404, gasto)


@pytest.mark.parametrize("caso", ["otra_empresa", "eliminado"])
def test_update_expense_returns_404_for_another_company_or_deleted_expense(
    logged_in_client, session, caso
):
    gasto = _create_expense(logged_in_client)
    fila = session.get(Expense, gasto["id"])
    if caso == "otra_empresa":
        fila.empresa_id = _other_company(session).id
    else:
        fila.deleted_at = datetime.now(ZoneInfo("UTC"))
    session.add(fila)
    session.flush()

    response = _patch(logged_in_client, gasto["id"], {"descripcion": "Ajeno"})

    assert response.status_code == 404
    session.expire_all()
    assert session.get(Expense, gasto["id"]).descripcion == gasto["descripcion"]


def test_update_expense_requires_authentication(client):
    response = client.patch(f"{URL}/1", json={"descripcion": "Sin sesion"})

    assert response.status_code == 401


def test_update_cash_expense_moves_its_payment_and_due_date_to_the_new_amount_and_date(
    logged_in_client, session
):
    gasto = _create_expense(logged_in_client)

    response = _patch(logged_in_client, gasto["id"], {"monto": "90000", "fecha": "2026-11-20"})

    assert response.status_code == 200
    assert response.json()["fecha_vencimiento"] == "2026-11-20"
    # Sigue pagado: el mismo pago, con el monto y la fecha nuevos (no se anula ni se crea otro)
    pagos = session.exec(select(ExpensePayment).where(ExpensePayment.gasto_id == gasto["id"])).all()
    assert len(pagos) == 1
    assert str(pagos[0].monto) == "90000.00"
    assert pagos[0].fecha.isoformat() == "2026-11-20"
    assert pagos[0].estado == "activo"


def test_update_credit_expense_returns_422_when_date_is_after_its_due_date(
    logged_in_client, session
):
    gasto = _create_expense(
        logged_in_client, condicion="credito", fecha="2026-11-01", fecha_vencimiento="2026-11-15"
    )

    response = _patch(logged_in_client, gasto["id"], {"fecha": "2026-11-16"})

    assert response.status_code == 422
    assert response.json()["message"] == "La fecha de vencimiento no puede ser anterior a la fecha del gasto"
    session.expire_all()
    assert session.get(Expense, gasto["id"]).fecha.isoformat() == "2026-11-01"


def test_update_credit_expense_changes_its_due_date(logged_in_client):
    gasto = _create_expense(
        logged_in_client, condicion="credito", fecha="2026-11-01", fecha_vencimiento="2026-11-15"
    )

    # Una fecha ya pasada vale, como al registrar
    response = _patch(logged_in_client, gasto["id"], {"fecha_vencimiento": "2026-11-30"})

    assert response.status_code == 200
    assert response.json()["fecha_vencimiento"] == "2026-11-30"


def test_update_credit_expense_returns_422_when_due_date_is_before_its_date(
    logged_in_client, session
):
    gasto = _create_expense(
        logged_in_client, condicion="credito", fecha="2026-11-01", fecha_vencimiento="2026-11-15"
    )

    response = _patch(logged_in_client, gasto["id"], {"fecha_vencimiento": "2026-10-31"})

    assert response.status_code == 422
    assert response.json()["message"] == "La fecha de vencimiento no puede ser anterior a la fecha del gasto"
    session.expire_all()
    assert session.get(Expense, gasto["id"]).fecha_vencimiento.isoformat() == "2026-11-15"
