"""La base frena un nombre de tipo de entrada repetido en la empresa, sin distinguir mayusculas
(historia 11e). El primer test va directo contra la base. El de la carrera simula dos peticiones a
la vez: la busqueda del servicio no encuentra el otro tipo, asi quien frena el duplicado es la
base, como en los tipos de gasto."""

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError

from app.modules.entry_types import service as entry_types_service
from app.modules.entry_types.models import EntryType
from tests.modules.entry_types.test_router import URL, _nombres, _post


def _empresa_id(logged_in_client, session) -> int:
    """La empresa del usuario logueado, a partir de uno de sus tipos sembrados."""
    tipo_id = logged_in_client.get(URL).json()[0]["id"]
    return session.get(EntryType, tipo_id).empresa_id


def test_name_repeated_in_the_company_is_rejected_by_the_database_ignoring_case(
    logged_in_client, session
):
    # "Préstamo" ya viene sembrado
    session.add(EntryType(empresa_id=_empresa_id(logged_in_client, session), nombre="PRÉSTAMO"))

    with pytest.raises(IntegrityError) as error:
        session.flush()
    assert isinstance(error.value.orig, UniqueViolation)
    assert error.value.orig.diag.constraint_name == "uq_tipos_entrada_empresa_nombre"


def test_create_entry_type_when_two_requests_race_for_the_same_name_returns_409(
    logged_in_client, session, monkeypatch
):
    monkeypatch.setattr(entry_types_service, "_name_taken", lambda *args: False)
    antes = _nombres(logged_in_client)

    response = _post(logged_in_client, "préstamo")

    assert response.status_code == 409
    assert response.json()["message"] == "Tipo de entrada con nombre=préstamo ya existe"
    assert _nombres(logged_in_client) == antes
    # La sesion sigue sirviendo despues del choque: un tipo nuevo se crea
    assert _post(logged_in_client, "Venta de activo").status_code == 201
