"""Historia 3y: el recibo vende un producto en su unidad de venta (por botella, por libra)."""

from decimal import Decimal

from sqlmodel import select

from app.modules.receipts.models import Receipt
from tests.items_list import all_items
from tests.modules.receipts.test_router import (
    ITEMS_URL,
    URL,
    _create_cliente,
    _csrf_headers,
    _sin_impuesto_id,
)


def _jabon(logged_in_client, session, cantidad_inicial="12") -> dict:
    """Jabon por botella de 240 ml: cuesta $25.000 la botella y se vende a $50.000. Por defecto
    hay 12 botellas (2.880 ml)."""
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
        "cantidad_inicial": cantidad_inicial,
        "unidad_inicial": "presentacion",
    }
    return logged_in_client.post(
        ITEMS_URL, json=body, headers=_csrf_headers(logged_in_client)
    ).json()


def _receipt(logged_in_client, lineas):
    return logged_in_client.post(
        URL,
        json={"tercero_id": _create_cliente(logged_in_client), "lineas": lineas},
        headers=_csrf_headers(logged_in_client),
    )


def _line(item, cantidad, unidad="presentacion", precio="50000") -> dict:
    return {
        "item_id": item["id"],
        "cantidad": cantidad,
        "unidad": unidad,
        "precio_unitario": precio,
    }


def test_receipt_line_by_bottle_totals_the_bottle_price(logged_in_client, session):
    jabon = _jabon(logged_in_client, session)

    response = _receipt(logged_in_client, [_line(jabon, "1")])

    assert response.status_code == 201
    assert Decimal(response.json()["total"]) == Decimal("50000")
    [linea] = response.json()["lineas"]
    assert linea["unidad"] == "presentacion"
    assert Decimal(linea["cantidad"]) == Decimal("1")


def _stock(logged_in_client, item) -> Decimal:
    items = all_items(logged_in_client)
    return Decimal(next(i for i in items if i["id"] == item["id"])["existencias"])


def test_receipt_line_by_bottle_takes_its_ml_from_stock(logged_in_client, session):
    jabon = _jabon(logged_in_client, session)  # 12 botellas = 2.880 ml

    response = _receipt(logged_in_client, [_line(jabon, "1")])

    assert response.status_code == 201
    assert _stock(logged_in_client, jabon) == Decimal("2640")


def test_receipt_rejects_more_bottles_than_stock(logged_in_client, session):
    # 500 ml alcanzan para 2 botellas de 240 ml, no para 3
    jabon = _jabon(logged_in_client, session, cantidad_inicial="0")
    logged_in_client.post(
        f"{ITEMS_URL}/{jabon['id']}/stock-movements",
        json={"cantidad": "500"},
        headers=_csrf_headers(logged_in_client),
    )

    response = _receipt(logged_in_client, [_line(jabon, "3")])

    assert response.status_code == 422
    assert response.json()["message"] == "No hay existencias suficientes de Jabon liquido"
    assert session.exec(select(Receipt)).all() == []
    assert _stock(logged_in_client, jabon) == Decimal("500")


def test_receipt_line_by_bottle_copies_the_cost_of_a_bottle(logged_in_client, session):
    jabon = _jabon(logged_in_client, session)

    response = _receipt(logged_in_client, [_line(jabon, "1")])

    [linea] = response.json()["lineas"]
    # $25.000 la botella contra $50.000 la botella: la mitad es ganancia
    assert Decimal(linea["costo_unitario"]) == Decimal("25000")
    assert Decimal(linea["margen"]) == Decimal("50")


def test_receipt_line_by_pound_of_an_item_in_kg(logged_in_client, session):
    # Harina en kg que se vende por libra (500 g): 2 libras sacan 1 kg
    harina = logged_in_client.post(
        ITEMS_URL,
        json={
            "nombre": "Harina",
            "presentacion": "bulto",
            "unidad": "kg",
            "contenido": "50",
            "costo": "200000",
            "unidad_venta": "lb",
            "precio_venta": "2500",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
            "cantidad_inicial": "1",
            "unidad_inicial": "presentacion",
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = _receipt(logged_in_client, [_line(harina, "2", unidad="lb", precio="2500")])

    assert response.status_code == 201
    assert Decimal(response.json()["total"]) == Decimal("5000")
    assert _stock(logged_in_client, harina) == Decimal("49")


def test_cancel_receipt_by_bottle_returns_the_ml(logged_in_client, session):
    jabon = _jabon(logged_in_client, session)  # 2.880 ml
    recibo = _receipt(logged_in_client, [_line(jabon, "2")]).json()

    response = logged_in_client.post(
        f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    assert _stock(logged_in_client, jabon) == Decimal("2880")


def test_receipt_rejects_line_in_a_unit_that_is_not_the_sale_unit(logged_in_client, session):
    # Se vende por botella: una linea en ml (un carrito viejo, o la 3m antes de tiempo) no pasa
    jabon = _jabon(logged_in_client, session)

    response = _receipt(logged_in_client, [_line(jabon, "240", unidad="ml", precio="210")])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "Jabon liquido se vende en «presentacion»: la linea no puede ir en «ml»"
    )
    assert session.exec(select(Receipt)).all() == []
    assert _stock(logged_in_client, jabon) == Decimal("2880")
