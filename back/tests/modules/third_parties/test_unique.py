"""La base frena un documento repetido entre terceros no eliminados del mismo tipo (decision del
2026-12-26). Los primeros tests van directo contra la base. Los de la carrera simulan dos
peticiones a la vez: la busqueda del servicio no encuentra al otro tercero, asi quien frena el
duplicado es la base, como en el test del correo del usuario."""

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError

from app.core.mixins import utc_now
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.models import ThirdParty
from tests.modules.third_parties.test_router import (
    URL,
    _create,
    _csrf_headers,
    _restore,
    _soft_delete,
)


def _copy_of(session, third_party_id: int, **cambios) -> ThirdParty:
    """Un tercero nuevo igual a otro, con los cambios dados, sin pasar por el servicio."""
    original = session.get(ThirdParty, third_party_id)
    datos = original.model_dump(exclude={"id", "created_at", "updated_at"})
    datos.update(cambios)
    return ThirdParty(**datos)


def _blind_search(monkeypatch) -> None:
    """La busqueda del servicio no encuentra a nadie: como dos peticiones a la vez."""
    monkeypatch.setattr(third_parties_service, "_find_with_document", lambda *args, **kwargs: None)


def test_document_repeated_in_the_same_type_is_rejected_by_the_database(logged_in_client, session):
    carlos = _create(logged_in_client, documento="555")

    session.add(_copy_of(session, carlos["id"], nombre="Otro"))

    with pytest.raises(IntegrityError) as error:
        session.flush()
    assert isinstance(error.value.orig, UniqueViolation)
    assert error.value.orig.diag.constraint_name == "uq_terceros_empresa_tipo_documento"


def test_same_document_in_another_type_or_deleted_is_accepted_by_the_database(
    logged_in_client, session
):
    carlos = _create(logged_in_client, documento="555")

    # Un proveedor con el mismo documento, y un cliente eliminado con el mismo documento
    session.add(_copy_of(session, carlos["id"], tipo="proveedor"))
    session.add(_copy_of(session, carlos["id"], deleted_at=utc_now()))
    session.flush()


def test_create_third_party_when_two_requests_race_for_the_same_document_is_rejected(
    logged_in_client, monkeypatch
):
    _create(logged_in_client, documento="555")
    _blind_search(monkeypatch)

    response = logged_in_client.post(
        URL,
        json={
            "tipo": "cliente",
            "nombre": "Otro",
            "documento": "555",
            "email": "otro@example.com",
            "telefono": "3001234567",
            "direccion": "Calle 1 # 2-3",
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya existe un cliente con el documento 555"
    # La sesion sigue sirviendo despues del choque: otro cliente se crea
    _create(logged_in_client, documento="556")


def test_update_third_party_when_two_requests_race_for_the_same_document_is_rejected(
    logged_in_client, session, monkeypatch
):
    _create(logged_in_client, documento="555")
    ana = _create(logged_in_client, nombre="Ana", documento="777")
    _blind_search(monkeypatch)

    # Con la cuenta: el formulario la manda siempre, y reemplazarla consulta la base
    response = logged_in_client.patch(
        f"{URL}/{ana['id']}",
        json={"documento": "555", "cuenta_bancaria": None},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya existe un cliente con el documento 555"
    assert session.get(ThirdParty, ana["id"]).documento == "777"


def test_restore_third_party_when_another_took_its_document_at_the_same_time_is_rejected(
    logged_in_client, session, monkeypatch
):
    carlos = _create(logged_in_client, documento="555")
    _soft_delete(logged_in_client, carlos["id"])
    _create(logged_in_client, nombre="Otro", documento="555")
    _blind_search(monkeypatch)

    response = _restore(logged_in_client, carlos["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede restaurar: ya existe un cliente con el documento 555. "
        "Cambia o elimina ese cliente primero"
    )
    assert session.get(ThirdParty, carlos["id"]).deleted_at is not None
