"""El contenido de un producto no se cambia si ya tiene movimientos de inventario (code review de
Compras, 2026-12-18): cancelar y corregir una compra convierten lo que entro con el contenido de
hoy. Si cambio el contenido, es otro producto."""

from decimal import Decimal

from tests.modules.items.test_presentation import _patch, _post
from tests.items_list import all_items


def test_update_item_rejects_content_change_when_it_has_movements(logged_in_client, session):
    # Entran 2 botellas de 120 ml: ya tiene un movimiento
    jabon = _post(logged_in_client, session, cantidad_inicial="2").json()

    response = _patch(logged_in_client, jabon["id"], contenido="250")

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede cambiar el contenido de Jabon liquido porque ya tiene movimientos de "
        "inventario. Si cambio el contenido, es otro producto: crealo aparte"
    )
    [guardado] = all_items(logged_in_client)
    assert Decimal(guardado["contenido"]) == Decimal("120")


def test_update_item_allows_content_change_without_movements(logged_in_client, session):
    # Creado sin existencias: todavia no tiene movimientos, se puede corregir
    jabon = _post(logged_in_client, session, cantidad_inicial="0").json()

    response = _patch(logged_in_client, jabon["id"], contenido="250")

    assert response.status_code == 200
    assert Decimal(response.json()["contenido"]) == Decimal("250")


def test_update_item_with_movements_accepts_the_same_content(logged_in_client, session):
    # El formulario manda siempre el contenido: el mismo no es un cambio
    jabon = _post(logged_in_client, session, cantidad_inicial="2").json()

    response = _patch(logged_in_client, jabon["id"], contenido="120", nombre="Jabon de manos")

    assert response.status_code == 200
    assert response.json()["nombre"] == "Jabon de manos"
