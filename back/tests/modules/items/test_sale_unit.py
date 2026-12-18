"""Historia 3y: cada producto dice como se vende (`unidad_venta`) y su precio va por esa unidad."""

from decimal import Decimal

from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.items.models import Item
from app.modules.taxes.models import Tax

URL = "/api/v1/items"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _sin_impuesto_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id


def _post(logged_in_client, session, **overrides):
    """Un jabon que se compra y se vende por botella de 240 ml: cuesta $25.000 y se vende a $50.000."""
    body = {
        "nombre": "Jabon liquido",
        "presentacion": "botella",
        "unidad": "ml",
        "contenido": "240",
        "costo": "25000",
        "unidad_venta": "presentacion",
        "precio_venta": "50000",
        "impuesto_id": _sin_impuesto_id(session),
        "sin_codigo_fabricante": True,
        "cantidad_inicial": "0",
        "unidad_inicial": "presentacion",
    }
    body.update(overrides)
    return logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client))


def test_create_item_saves_sale_unit_and_price_as_written(logged_in_client, session):
    response = _post(logged_in_client, session)

    assert response.status_code == 201
    assert response.json()["unidad_venta"] == "presentacion"
    assert Decimal(response.json()["precio_venta"]) == Decimal("50000")


def test_create_item_sold_by_another_unit_of_its_family(logged_in_client, session):
    # Harina: se compra por bulto de 50 kg y se vende por libra
    response = _post(
        logged_in_client,
        session,
        nombre="Harina",
        presentacion="bulto",
        unidad="kg",
        contenido="50",
        costo="200000",
        unidad_venta="lb",
        precio_venta="2500",
    )

    assert response.status_code == 201
    assert response.json()["unidad_venta"] == "lb"
    assert Decimal(response.json()["precio_venta"]) == Decimal("2500")


def test_create_item_rejects_sale_unit_of_another_family(logged_in_client, session):
    response = _post(logged_in_client, session, unidad_venta="kg")

    assert response.status_code == 422
    assert response.json()["message"] == (
        "El producto no se puede vender en «kg» si esta en ml"
    )
    assert session.exec(select(Item)).all() == []


def test_create_item_without_sale_unit_is_rejected(logged_in_client, session):
    body = {
        "nombre": "Jabon liquido",
        "unidad": "ml",
        "contenido": "240",
        "impuesto_id": _sin_impuesto_id(session),
        "sin_codigo_fabricante": True,
        "unidad_inicial": "presentacion",
    }

    response = logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client))

    assert response.status_code == 422
    assert session.exec(select(Item)).all() == []


def _patch(logged_in_client, item_id, **cambios):
    return logged_in_client.patch(
        f"{URL}/{item_id}", json=cambios, headers=_csrf_headers(logged_in_client)
    )


def test_update_item_changes_sale_unit_and_price(logged_in_client, session):
    # Un producto de antes: se vendia por ml, a $210 el ml
    jabon = _post(logged_in_client, session, unidad_venta="ml", precio_venta="210").json()

    response = _patch(logged_in_client, jabon["id"], unidad_venta="presentacion", precio_venta="50000")

    assert response.status_code == 200
    assert response.json()["unidad_venta"] == "presentacion"
    assert Decimal(response.json()["precio_venta"]) == Decimal("50000")


def test_update_item_rejects_sale_unit_of_another_family(logged_in_client, session):
    jabon = _post(logged_in_client, session).json()

    response = _patch(logged_in_client, jabon["id"], unidad_venta="kg")

    assert response.status_code == 422
    assert response.json()["message"] == "El producto no se puede vender en «kg» si esta en ml"
    assert session.get(Item, jabon["id"]).unidad_venta == "presentacion"


def test_item_shows_cost_of_one_sale_unit(logged_in_client, session):
    jabon = _post(logged_in_client, session).json()
    # $200.000 el bulto de 50 kg = $4.000 el kg = $2.000 la libra colombiana (500 g)
    harina = _post(
        logged_in_client,
        session,
        nombre="Harina",
        presentacion="bulto",
        unidad="kg",
        contenido="50",
        costo="200000",
        unidad_venta="lb",
        precio_venta="2500",
    ).json()

    assert Decimal(jabon["costo_unidad_venta"]) == Decimal("25000")
    assert Decimal(harina["costo_unidad_venta"]) == Decimal("2000")


def test_item_shows_stock_in_purchase_and_sale_units(logged_in_client, session):
    # Tela: se compra por rollo de 50 m y se vende por metro. Hay 2 rollos = 100 m
    response = _post(
        logged_in_client,
        session,
        nombre="Tela antifluido",
        presentacion="rollo",
        unidad="m",
        contenido="50",
        costo="400000",
        unidad_venta="m",
        precio_venta="15000",
        cantidad_inicial="2",
        unidad_inicial="presentacion",
    )

    assert Decimal(response.json()["existencias_compra"]) == Decimal("2")
    assert Decimal(response.json()["existencias_venta"]) == Decimal("100")


def test_item_stock_in_bottles_that_does_not_divide_exactly_has_two_decimals(
    logged_in_client, session
):
    # 2.650 ml en botellas de 240 ml: 11,0416... botellas
    response = _post(logged_in_client, session, cantidad_inicial="2650", unidad_inicial="ml")

    assert Decimal(response.json()["existencias_compra"]) == Decimal("11.04")
    assert Decimal(response.json()["existencias_venta"]) == Decimal("11.04")


def test_item_bought_by_measure_shows_the_same_stock_in_both(logged_in_client, session):
    response = _post(
        logged_in_client,
        session,
        nombre="Pan",
        presentacion="",
        unidad="und",
        contenido="1",
        costo="2000",
        unidad_venta="und",
        precio_venta="5000",
        cantidad_inicial="5",
        unidad_inicial="und",
    )

    assert Decimal(response.json()["existencias_compra"]) == Decimal("5")
    assert Decimal(response.json()["existencias_venta"]) == Decimal("5")
