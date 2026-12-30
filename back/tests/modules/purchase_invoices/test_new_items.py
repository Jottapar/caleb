"""Historia 8g: crear un producto o un insumo desde la compra, en la misma peticion y la misma
transaccion que la compra (decision «Compra con item nuevo»)."""

from decimal import Decimal

import pytest
from sqlmodel import select

from app.modules.items.models import Item
from app.modules.purchase_invoices.models import PurchaseInvoice
from tests.items_list import all_items
from tests.modules.purchase_invoices.test_router import (
    ITEMS_URL,
    URL,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _purchase,
    _sin_impuesto_id,
    _stock,
)


def _new_item(session, **overrides) -> dict:
    """Los datos de un producto nuevo, como los manda el formulario de Productos e Insumos."""
    payload = {
        "nombre": "Shampoo",
        "unidad": "ml",
        "contenido": "250",
        "costo": "19000",
        "precio_venta": "25000",
        "impuesto_id": _sin_impuesto_id(session),
        "se_vende": True,
        "es_insumo": False,
        "codigo_fabricante": "",
        "sin_codigo_fabricante": True,
    }
    payload.update(overrides)
    # Se vende en su unidad, como los productos de antes de la 3y, salvo que el test diga otra
    payload.setdefault("unidad_venta", payload["unidad"])
    return payload


def _new_line(posicion=0, cantidad="1", unidad="und", costo_unitario="1000") -> dict:
    """Una linea que apunta a un producto nuevo por su posicion en `items_nuevos`."""
    return {
        "item_nuevo": posicion,
        "cantidad": cantidad,
        "unidad": unidad,
        "costo_unitario": costo_unitario,
    }


def _post(logged_in_client, payload):
    return logged_in_client.post(URL, json=payload, headers=_csrf_headers(logged_in_client))


def _items(logged_in_client) -> list[dict]:
    return all_items(logged_in_client)


def test_create_purchase_invoice_creates_new_item_with_code_and_stock(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    insumo = _new_item(
        session,
        se_vende=False,
        es_insumo=True,
        codigo_fabricante="7702004003508",
        sin_codigo_fabricante=False,
    )

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            # 12 frascos de 250 ml entran como 3.000 ml
            [_new_line(cantidad="12", unidad="presentacion", costo_unitario="19500")],
            items_nuevos=[insumo],
        ),
    )

    assert response.status_code == 201
    [creado] = _items(logged_in_client)
    assert creado["codigo"] == "P0001"
    assert creado["nombre"] == "Shampoo"
    assert creado["codigo_fabricante"] == "7702004003508"
    assert creado["se_vende"] is False
    assert creado["es_insumo"] is True
    assert Decimal(creado["existencias"]) == Decimal("3000")
    assert response.json()["lineas"][0]["item_id"] == creado["id"]


def test_create_purchase_invoice_with_two_lines_of_same_new_item_creates_it_once(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            [
                _new_line(cantidad="2", unidad="presentacion", costo_unitario="19500"),  # 500 ml
                _new_line(cantidad="4", unidad="presentacion", costo_unitario="19000"),  # 1.000 ml
            ],
            items_nuevos=[_new_item(session)],
        ),
    )

    assert response.status_code == 201
    assert len(_items(logged_in_client)) == 1
    assert _stock(logged_in_client, "Shampoo") == Decimal("1500")


def _assert_nothing_saved(logged_in_client, session, response, message, items_antes):
    """Rechazada la compra, no queda ni la factura ni el producto nuevo."""
    assert response.status_code == 422
    assert response.json()["message"] == message
    assert session.exec(select(PurchaseInvoice)).all() == []
    assert len(_items(logged_in_client)) == items_antes


def test_create_purchase_invoice_with_new_item_with_existing_manufacturer_code_saves_nothing(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    _create_item(logged_in_client, session, nombre="Shampoo viejo", codigo_fabricante="770123")

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            [_new_line()],
            items_nuevos=[
                _new_item(session, codigo_fabricante="770123", sin_codigo_fabricante=False)
            ],
        ),
    )

    _assert_nothing_saved(
        logged_in_client,
        session,
        response,
        "Ya hay otro producto con el codigo de barras del fabricante 770123",
        items_antes=1,
    )


def test_create_purchase_invoice_with_new_item_and_repeated_number_saves_nothing(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    _post(logged_in_client, _purchase(proveedor_id, [_line(pan)], numero_documento="FAC-12"))

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            [_new_line()],
            numero_documento="FAC-12",
            items_nuevos=[_new_item(session)],
        ),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya registraste la factura FAC-12 de este proveedor"
    assert len(session.exec(select(PurchaseInvoice)).all()) == 1
    assert [item["nombre"] for item in _items(logged_in_client)] == ["Pan"]


@pytest.mark.parametrize("ambos", [True, False], ids=["los-dos", "ninguno"])
def test_create_purchase_invoice_rejects_line_with_both_or_neither_item_id_and_new_item(
    logged_in_client, session, ambos
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    linea = _line(pan)
    if ambos:
        linea["item_nuevo"] = 0
    else:
        del linea["item_id"]

    response = _post(
        logged_in_client,
        _purchase(proveedor_id, [linea], items_nuevos=[_new_item(session)]),
    )

    _assert_nothing_saved(
        logged_in_client,
        session,
        response,
        "Cada linea debe traer un producto que ya existe o uno nuevo, pero no los dos",
        items_antes=1,
    )


# -1 tambien: en Python lista[-1] es el ultimo, y no debe colarse como valido
@pytest.mark.parametrize("posicion", [1, -1])
def test_create_purchase_invoice_rejects_line_pointing_to_missing_new_item(
    logged_in_client, session, posicion
):
    proveedor_id = _create_proveedor(logged_in_client)

    response = _post(
        logged_in_client,
        _purchase(proveedor_id, [_new_line(posicion)], items_nuevos=[_new_item(session)]),
    )

    _assert_nothing_saved(
        logged_in_client,
        session,
        response,
        "Una linea apunta a un producto nuevo que no viene en la compra",
        items_antes=0,
    )


def test_create_purchase_invoice_rejects_two_new_items_with_same_manufacturer_code(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    con_codigo = {"codigo_fabricante": "770123", "sin_codigo_fabricante": False}

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            [_new_line(0), _new_line(1)],
            items_nuevos=[
                _new_item(session, nombre="Shampoo", **con_codigo),
                _new_item(session, nombre="Champu", **con_codigo),
            ],
        ),
    )

    _assert_nothing_saved(
        logged_in_client,
        session,
        response,
        "Dos productos nuevos de la compra tienen el codigo de barras del fabricante 770123",
        items_antes=0,
    )
    assert session.exec(select(Item)).all() == []



def test_new_item_keeps_the_cost_written_in_the_form(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            # Lo que arma el formulario: 3.000 ml de un frasco de 250 ml → 12 presentaciones
            [_new_line(cantidad="12", unidad="presentacion", costo_unitario="19000")],
            items_nuevos=[_new_item(session, costo="19000")],
        ),
    )

    assert response.status_code == 201
    [creado] = _items(logged_in_client)
    assert Decimal(creado["costo"]) == Decimal("19000")


def test_create_purchase_invoice_rejects_new_item_without_a_line(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = _post(
        logged_in_client,
        _purchase(proveedor_id, [_line(pan)], items_nuevos=[_new_item(session)]),
    )

    _assert_nothing_saved(
        logged_in_client,
        session,
        response,
        "Cada producto nuevo debe ir en al menos una linea de la compra",
        items_antes=1,
    )


def test_new_item_bought_by_package_saves_its_name_and_12_bottles_enter_as_ml(
    logged_in_client, session
):
    # Decision del 2026-12-17: el nombre del empaque viaja con el producto nuevo
    proveedor_id = _create_proveedor(logged_in_client)
    jabon = _new_item(session, nombre="Jabon liquido", presentacion="botella", contenido="120")

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            [_new_line(cantidad="12", unidad="presentacion", costo_unitario="6000")],
            items_nuevos=[jabon],
        ),
    )

    assert response.status_code == 201
    [creado] = _items(logged_in_client)
    assert creado["presentacion"] == "botella"
    assert Decimal(creado["existencias"]) == Decimal("1440")


def test_create_purchase_invoice_rejects_new_item_with_package_name_longer_than_30(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            [_new_line(cantidad="1", unidad="presentacion")],
            items_nuevos=[_new_item(session, presentacion="b" * 31)],
        ),
    )

    _assert_nothing_saved(
        logged_in_client,
        session,
        response,
        "El nombre del empaque no puede pasar de 30 caracteres",
        items_antes=0,
    )


def test_new_item_from_purchase_saves_its_sale_unit(logged_in_client, session):
    # Historia 3y: el producto nuevo de la compra tambien dice como se vende
    proveedor_id = _create_proveedor(logged_in_client)
    jabon = _new_item(
        session,
        nombre="Jabon liquido",
        presentacion="botella",
        contenido="240",
        costo="25000",
        unidad_venta="presentacion",
        precio_venta="50000",
    )

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            [_new_line(cantidad="12", unidad="presentacion", costo_unitario="25000")],
            items_nuevos=[jabon],
        ),
    )

    assert response.status_code == 201
    [creado] = _items(logged_in_client)
    assert creado["unidad_venta"] == "presentacion"
    assert Decimal(creado["precio_venta"]) == Decimal("50000")


def test_rejects_new_item_line_not_in_how_it_is_bought(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)

    response = _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            # El shampoo nuevo se compra por botella de 250 ml: la linea no puede ir en ml
            [_new_line(cantidad="3000", unidad="ml", costo_unitario="76")],
            items_nuevos=[_new_item(session, presentacion="botella")],
        ),
    )

    _assert_nothing_saved(
        logged_in_client,
        session,
        response,
        "Shampoo se compra por botella; la linea no puede ir en «ml»",
        items_antes=0,
    )


def test_new_item_takes_cost_of_its_last_line(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)

    _post(
        logged_in_client,
        _purchase(
            proveedor_id,
            [
                _new_line(cantidad="12", unidad="presentacion", costo_unitario="19000"),
                _new_line(cantidad="6", unidad="presentacion", costo_unitario="20000"),
            ],
            # El formulario dijo $19.000; la ultima linea de la compra dice $20.000
            items_nuevos=[_new_item(session, costo="19000")],
        ),
    )

    assert Decimal(_items(logged_in_client)[0]["costo"]) == Decimal("20000")
