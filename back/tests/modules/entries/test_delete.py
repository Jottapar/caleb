import pytest
from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.entries.models import Entry
from app.modules.users.models import User
from tests.modules.entries.conftest import EMAIL
from tests.modules.entries.test_router import URL, _created_id, _csrf_headers


def _delete(logged_in_client, entry_id):
    return logged_in_client.delete(f"{URL}/{entry_id}", headers=_csrf_headers(logged_in_client))


def test_delete_entry_returns_204_and_hides_it_from_the_list(logged_in_client):
    entrada_id = _created_id(logged_in_client)

    response = _delete(logged_in_client, entrada_id)

    assert response.status_code == 204
    assert logged_in_client.get(URL).json() == []


def test_delete_entry_marks_when_and_who_without_removing_the_row(logged_in_client, session):
    entrada_id = _created_id(logged_in_client)

    _delete(logged_in_client, entrada_id)

    session.expire_all()
    fila = session.get(Entry, entrada_id)
    assert fila is not None
    assert fila.deleted_at is not None
    usuario = session.exec(select(User).where(User.email == EMAIL)).one()
    assert fila.deleted_by_id == usuario.id


@pytest.mark.parametrize("caso", ["otra_empresa", "ya_eliminada"])
def test_delete_entry_returns_404_for_another_company_or_already_deleted(
    logged_in_client, session, caso
):
    entrada_id = _created_id(logged_in_client)
    if caso == "otra_empresa":
        otra = Company(nombre="Otra empresa")
        session.add(otra)
        session.flush()
        fila = session.get(Entry, entrada_id)
        fila.empresa_id = otra.id
        session.add(fila)
        session.flush()
    else:
        _delete(logged_in_client, entrada_id)

    response = _delete(logged_in_client, entrada_id)

    assert response.status_code == 404


def test_delete_entry_requires_authentication(client):
    response = client.delete(f"{URL}/1")

    assert response.status_code == 401
