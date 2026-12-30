"""La base frena el codigo `P` y el codigo del fabricante repetidos en la empresa (decision del
2026-12-26). Los primeros tests van directo contra la base, sin pasar por el servicio. Los de la
carrera simulan dos peticiones a la vez: la busqueda del servicio no encuentra al otro producto,
asi quien frena el duplicado es la base, como en el test del correo del usuario."""

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from app.modules.items import service as items_service
from app.modules.items.models import Item
from tests.modules.items.test_manufacturer_code import URL, _create, _update
from tests.items_list import all_items

REPETIDO = "Ya hay otro producto con el codigo de barras del fabricante 7702004003508"


def _copy_of(session, item_id: int, **cambios) -> Item:
    """Un producto nuevo igual a otro, con los cambios dados, sin pasar por el servicio."""
    original = session.get(Item, item_id)
    datos = original.model_dump(exclude={"id", "created_at", "updated_at"})
    datos.update(cambios)
    return Item(**datos)


def _rejected_by(session, nombre_del_unique: str) -> None:
    with pytest.raises(IntegrityError) as error:
        session.flush()
    assert isinstance(error.value.orig, UniqueViolation)
    assert error.value.orig.diag.constraint_name == nombre_del_unique


def test_caleb_code_repeated_in_the_company_is_rejected_by_the_database(logged_in_client, session):
    gaseosa = _create(logged_in_client, session, sin_codigo_fabricante=True).json()

    session.add(_copy_of(session, gaseosa["id"], nombre="Otra"))

    _rejected_by(session, "uq_items_empresa_codigo")


def test_manufacturer_code_repeated_in_the_company_is_rejected_by_the_database(
    logged_in_client, session
):
    gaseosa = _create(logged_in_client, session, codigo_fabricante="7702004003508").json()

    session.add(_copy_of(session, gaseosa["id"], codigo="P0099"))

    _rejected_by(session, "uq_items_empresa_codigo_fabricante")


def test_many_products_without_manufacturer_code_are_accepted_by_the_database(
    logged_in_client, session
):
    # El vacio no cuenta: los que no traen codigo de barras son muchos
    gaseosa = _create(logged_in_client, session, sin_codigo_fabricante=True).json()

    session.add(_copy_of(session, gaseosa["id"], codigo="P0099"))
    session.flush()


def test_create_item_when_two_requests_race_for_the_same_manufacturer_code_is_rejected(
    logged_in_client, session, monkeypatch
):
    _create(logged_in_client, session, codigo_fabricante="7702004003508")
    monkeypatch.setattr(items_service, "_manufacturer_code_taken", lambda *args: False)
    productos_antes = len(session.exec(select(Item)).all())

    response = _create(logged_in_client, session, nombre="Otra", codigo_fabricante="7702004003508")

    assert response.status_code == 422
    assert response.json()["message"] == REPETIDO
    assert len(session.exec(select(Item)).all()) == productos_antes
    # La sesion sigue sirviendo despues del choque: otro producto con un codigo nuevo se guarda
    otro = _create(logged_in_client, session, nombre="Otra", codigo_fabricante="7702004003515")
    assert otro.status_code == 201


def test_update_item_when_two_requests_race_for_the_same_manufacturer_code_is_rejected(
    logged_in_client, session, monkeypatch
):
    _create(logged_in_client, session, codigo_fabricante="7702004003508")
    otra = _create(logged_in_client, session, nombre="Otra", sin_codigo_fabricante=True).json()
    monkeypatch.setattr(items_service, "_manufacturer_code_taken", lambda *args: False)

    response = _update(
        logged_in_client,
        otra["id"],
        codigo_fabricante="7702004003508",
        sin_codigo_fabricante=False,
    )

    assert response.status_code == 422
    assert response.json()["message"] == REPETIDO
    guardada = next(i for i in all_items(logged_in_client) if i["id"] == otra["id"])
    assert guardada["codigo_fabricante"] == ""
