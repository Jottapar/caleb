"""La base frena un numero de factura repetido del mismo acreedor, sin distinguir mayusculas
(decision del 2026-12-26). Los primeros tests van directo contra la base. Los de la carrera
simulan dos peticiones a la vez: la busqueda del servicio no encuentra el otro gasto, asi quien
frena el duplicado es la base, como en el test del correo del usuario."""

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from app.modules.expenses import service as expenses_service
from app.modules.expenses.models import Expense
from tests.modules.expenses.test_router import _create_third_party, _expense, _post
from tests.modules.expenses.test_update import _patch

REPETIDA = "Ya registraste la factura FE-100 de este acreedor"


def _copy_of(session, expense_id: int, **cambios) -> Expense:
    """Un gasto nuevo igual a otro, con los cambios dados, sin pasar por el servicio."""
    original = session.get(Expense, expense_id)
    datos = original.model_dump(exclude={"id", "created_at", "updated_at"})
    datos.update(cambios)
    return Expense(**datos)


def _first_expense(logged_in_client) -> dict:
    """Un gasto FE-100 del arrendador."""
    arrendador = _create_third_party(logged_in_client)
    return _post(logged_in_client, _expense(logged_in_client, arrendador)).json()


def test_number_repeated_for_the_same_creditor_is_rejected_by_the_database_ignoring_case(
    logged_in_client, session
):
    gasto = _first_expense(logged_in_client)

    session.add(_copy_of(session, gasto["id"], numero_documento="fe-100"))

    with pytest.raises(IntegrityError) as error:
        session.flush()
    assert isinstance(error.value.orig, UniqueViolation)
    assert error.value.orig.diag.constraint_name == "uq_gastos_empresa_tercero_numero"


def test_same_number_for_another_creditor_is_accepted_by_the_database(logged_in_client, session):
    gasto = _first_expense(logged_in_client)
    otro = _create_third_party(logged_in_client, nombre="Energia", documento="901")

    session.add(_copy_of(session, gasto["id"], tercero_id=otro))
    session.flush()


def test_create_expense_when_two_requests_race_for_the_same_number_is_rejected(
    logged_in_client, session, monkeypatch
):
    gasto = _first_expense(logged_in_client)
    monkeypatch.setattr(expenses_service, "_number_taken", lambda *args: False)
    gastos_antes = len(session.exec(select(Expense)).all())

    response = _post(logged_in_client, _expense(logged_in_client, gasto["tercero_id"]))

    assert response.status_code == 422
    assert response.json()["message"] == REPETIDA
    assert len(session.exec(select(Expense)).all()) == gastos_antes
    # La sesion sigue sirviendo despues del choque: otra factura del mismo acreedor se registra
    otra = _expense(logged_in_client, gasto["tercero_id"], numero_documento="FE-101")
    assert _post(logged_in_client, otra).status_code == 201


def test_change_creditor_when_two_requests_race_for_the_same_number_is_rejected(
    logged_in_client, session, monkeypatch
):
    gasto = _first_expense(logged_in_client)
    otro = _create_third_party(logged_in_client, nombre="Energia", documento="901")
    otra = _post(logged_in_client, _expense(logged_in_client, otro)).json()
    monkeypatch.setattr(expenses_service, "_number_taken", lambda *args: False)

    # El del otro acreedor pasa al arrendador, que ya tiene una FE-100
    response = _patch(logged_in_client, otra["id"], {"tercero_id": gasto["tercero_id"]})

    assert response.status_code == 422
    assert response.json()["message"] == REPETIDA
    assert session.get(Expense, otra["id"]).tercero_id == otro
