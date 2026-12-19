"""Historia 8n: corregir las lineas y el impuesto de una compra activa. Rehace las entradas al
inventario, el costo del producto sigue la 8c (si es su ultima compra) y el pago de contado pasa a
ser el total nuevo."""

from decimal import Decimal

import pytest
from sqlmodel import select

from app.modules.items.models import InventoryMovement
from app.modules.purchase_invoices.models import AccountPayablePayment
from tests.modules.purchase_invoices.test_router import (
    ITEMS_URL,
    URL,
    _cancel,
    _client,
    _cost,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _register,
    _sell,
    _stock,
)


def _update(logged_in_client, invoice_id, **data):
    return logged_in_client.patch(
        f"{URL}/{invoice_id}", json=data, headers=_csrf_headers(logged_in_client)
    )


def _lines(compra) -> list[tuple[str, Decimal, Decimal, Decimal]]:
    """Las lineas de una compra como (nombre, cantidad, costo unitario, total de la linea)."""
    return [
        (
            linea["descripcion"],
            Decimal(linea["cantidad"]),
            Decimal(linea["costo_unitario"]),
            Decimal(linea["total_linea"]),
        )
        for linea in compra["lineas"]
    ]


def test_update_lines_changes_quantity_cost_and_totals(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    queso = _create_item(logged_in_client, session, nombre="Queso")
    # 10 panes a $1.000 y 2 quesos a $1.500: $13.000
    compra = _register(
        logged_in_client,
        proveedor_id,
        [
            _line(pan, cantidad="10", costo_unitario="1000"),
            _line(queso, cantidad="2", costo_unitario="1500"),
        ],
    )

    # El pan se corrige a 6 a $1.200; el queso queda igual
    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[
            _line(pan, cantidad="6", costo_unitario="1200"),
            _line(queso, cantidad="2", costo_unitario="1500"),
        ],
        impuestos_total="0",
    )

    assert response.status_code == 200
    corregida = response.json()
    assert _lines(corregida) == [
        ("Pan", Decimal("6"), Decimal("1200"), Decimal("7200")),
        ("Queso", Decimal("2"), Decimal("1500"), Decimal("3000")),
    ]
    assert Decimal(corregida["subtotal"]) == Decimal("10200")
    assert Decimal(corregida["total"]) == Decimal("10200")
    # La lista tambien la muestra corregida, sin las lineas viejas
    [en_lista] = logged_in_client.get(URL).json()
    assert _lines(en_lista) == _lines(corregida)


def test_update_lines_changes_tax_and_total(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    # 10 panes a $1.000, sin IVA: $10.000
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    # La factura traia $1.900 de IVA
    response = _update(logged_in_client, compra["id"], impuestos_total="1900")

    assert response.status_code == 200
    corregida = response.json()
    assert Decimal(corregida["subtotal"]) == Decimal("10000")
    assert Decimal(corregida["impuestos_total"]) == Decimal("1900")
    assert Decimal(corregida["total"]) == Decimal("11900")


def test_update_lines_adjusts_stock_to_new_quantity(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    # Entran 10 panes
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad="6", costo_unitario="1000")],
        impuestos_total="0",
    )

    assert response.status_code == 200
    # De verdad entraron 6
    assert _stock(logged_in_client, "Pan") == Decimal("6")


def test_update_lines_adds_and_removes_lines(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    queso = _create_item(logged_in_client, session, nombre="Queso")
    leche = _create_item(logged_in_client, session, nombre="Leche")
    # Entran 10 panes y 2 quesos
    compra = _register(
        logged_in_client,
        proveedor_id,
        [
            _line(pan, cantidad="10", costo_unitario="1000"),
            _line(queso, cantidad="2", costo_unitario="1500"),
        ],
    )

    # El queso no venia en la factura; la leche si
    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[
            _line(pan, cantidad="10", costo_unitario="1000"),
            _line(leche, cantidad="4", costo_unitario="3000"),
        ],
        impuestos_total="0",
    )

    assert response.status_code == 200
    assert [nombre for nombre, *_ in _lines(response.json())] == ["Pan", "Leche"]
    assert _stock(logged_in_client, "Pan") == Decimal("10")
    assert _stock(logged_in_client, "Queso") == Decimal("0")
    assert _stock(logged_in_client, "Leche") == Decimal("4")


def test_update_lines_sets_cash_payment_to_new_total(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    # De contado: 10 panes a $1.000, pagados $10.000 hoy
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad="6", costo_unitario="1000")],
        impuestos_total="500",
    )

    assert response.status_code == 200
    pagos = session.exec(
        select(AccountPayablePayment).where(AccountPayablePayment.factura_compra_id == compra["id"])
    ).all()
    # Un solo pago, activo, por el total nuevo ($6.000 + $500) y con la fecha de la compra
    assert [(pago.monto, pago.estado, pago.fecha.isoformat()) for pago in pagos] == [
        (Decimal("6500"), "activo", compra["fecha"])
    ]


def test_update_lines_rejects_empty_lines(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _update(logged_in_client, compra["id"], lineas=[], impuestos_total="0")

    assert response.status_code == 422
    assert response.json()["message"] == "La compra debe tener al menos una linea"
    # La compra queda como estaba
    [en_lista] = logged_in_client.get(URL).json()
    assert _lines(en_lista) == [("Pan", Decimal("10"), Decimal("1000"), Decimal("10000"))]
    assert _stock(logged_in_client, "Pan") == Decimal("10")


def test_update_lines_rejects_inactive_product(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    queso = _create_item(logged_in_client, session, nombre="Queso")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )
    logged_in_client.patch(
        f"{ITEMS_URL}/{queso['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[
            _line(pan, cantidad="6", costo_unitario="1000"),
            _line(queso, cantidad="2", costo_unitario="1500"),
        ],
        impuestos_total="0",
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El producto Queso esta inactivo"
    # La compra queda como estaba: ni la linea del pan cambio
    [en_lista] = logged_in_client.get(URL).json()
    assert _lines(en_lista) == [("Pan", Decimal("10"), Decimal("1000"), Decimal("10000"))]
    assert _stock(logged_in_client, "Pan") == Decimal("10")


def _movements(session, invoice_id) -> list[tuple[str, Decimal]]:
    return [
        (movimiento.tipo, movimiento.cantidad)
        for movimiento in session.exec(
            select(InventoryMovement)
            .where(InventoryMovement.origen == "compra", InventoryMovement.origen_id == invoice_id)
            .order_by(InventoryMovement.id)
        ).all()
    ]


def test_update_with_same_lines_does_not_touch_inventory(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    # El formulario manda siempre las lineas y el impuesto, aunque solo cambien las notas
    response = _update(
        logged_in_client,
        compra["id"],
        notas="Llego tarde",
        lineas=[_line(pan, cantidad="10", costo_unitario="1000")],
        impuestos_total="0",
    )

    assert response.status_code == 200
    assert response.json()["notas"] == "Llego tarde"
    # La misma linea (no una copia nueva) y solo la entrada de cuando se registro
    assert [linea["id"] for linea in response.json()["lineas"]] == [
        linea["id"] for linea in compra["lineas"]
    ]
    assert _movements(session, compra["id"]) == [("entrada", Decimal("10"))]


def test_update_lines_sets_product_cost_when_latest_purchase(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    # Era la unica compra del pan: el pan venia a $1.200, no a $1.000
    _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad="10", costo_unitario="1200")],
        impuestos_total="0",
    )

    assert _cost(logged_in_client, "Pan") == Decimal("1200")


def test_update_lines_keeps_product_cost_when_newer_purchase_exists(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    vieja = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        numero_documento="FAC-1",
    )
    # Despues llego otra compra de pan, a $1.500: ese es el ultimo costo
    _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="5", costo_unitario="1500")],
        numero_documento="FAC-2",
    )

    _update(
        logged_in_client,
        vieja["id"],
        lineas=[_line(pan, cantidad="10", costo_unitario="1200")],
        impuestos_total="0",
    )

    assert _cost(logged_in_client, "Pan") == Decimal("1500")


def test_update_lines_ignores_cancelled_newer_purchase_for_cost(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    vieja = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        numero_documento="FAC-1",
    )
    # La compra mas reciente se cancelo: la ultima compra activa del pan vuelve a ser la vieja
    nueva = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="5", costo_unitario="1500")],
        numero_documento="FAC-2",
    )
    _cancel(logged_in_client, nueva["id"])

    _update(
        logged_in_client,
        vieja["id"],
        lineas=[_line(pan, cantidad="10", costo_unitario="1200")],
        impuestos_total="0",
    )

    assert _cost(logged_in_client, "Pan") == Decimal("1200")


def test_update_lines_rejects_returning_more_than_stock(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    cliente_id = _client(logged_in_client, session)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    queso = _create_item(logged_in_client, session, nombre="Queso")
    compra = _register(
        logged_in_client,
        proveedor_id,
        [
            _line(pan, cantidad="10", costo_unitario="1000"),
            _line(queso, cantidad="2", costo_unitario="1500"),
        ],
    )
    # Entraron 10 panes y se vendieron 8: quedan 2
    _sell(logged_in_client, cliente_id, pan, "8")

    # Bajar a 5 exige devolver 5 panes, y solo hay 2
    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[
            _line(pan, cantidad="5", costo_unitario="1000"),
            _line(queso, cantidad="1", costo_unitario="1500"),
        ],
        impuestos_total="0",
    )

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede corregir la compra: ya se usaron existencias de Pan"
    )
    # La compra queda como estaba, tambien el queso que si alcanzaba
    [en_lista] = logged_in_client.get(URL).json()
    assert _lines(en_lista) == [
        ("Pan", Decimal("10"), Decimal("1000"), Decimal("10000")),
        ("Queso", Decimal("2"), Decimal("1500"), Decimal("3000")),
    ]
    assert _stock(logged_in_client, "Pan") == Decimal("2")
    assert _stock(logged_in_client, "Queso") == Decimal("2")


def test_update_lines_allows_decrease_within_stock(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    cliente_id = _client(logged_in_client, session)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )
    # Entraron 10 y se vendieron 3: quedan 7
    _sell(logged_in_client, cliente_id, pan, "3")

    # Bajar a 5 devuelve 5, y hay 7
    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad="5", costo_unitario="1000")],
        impuestos_total="0",
    )

    assert response.status_code == 200
    # Entraron 5 y se vendieron 3
    assert _stock(logged_in_client, "Pan") == Decimal("2")


def test_update_lines_allows_cost_change_after_stock_used(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    cliente_id = _client(logged_in_client, session)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )
    # Se vendieron 8 de los 10
    _sell(logged_in_client, cliente_id, pan, "8")

    # Solo cambia el costo: no se devuelve nada
    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad="10", costo_unitario="1200")],
        impuestos_total="0",
    )

    assert response.status_code == 200
    assert _stock(logged_in_client, "Pan") == Decimal("2")
    assert _cost(logged_in_client, "Pan") == Decimal("1200")


def test_cancel_after_update_returns_only_current_lines(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )
    # Se corrigio a 6: lo que la compra tiene adentro son 6 panes
    _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad="6", costo_unitario="1000")],
        impuestos_total="0",
    )

    response = _cancel(logged_in_client, compra["id"])

    assert response.status_code == 200
    # Salen los 6, no los 10 de antes: el inventario queda en 0, no en negativo
    assert _stock(logged_in_client, "Pan") == Decimal("0")


def test_update_lines_rejects_negative_tax(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _update(logged_in_client, compra["id"], impuestos_total="-1")

    assert response.status_code == 422
    assert response.json()["message"] == "El impuesto de la compra no puede ser negativo"
    [en_lista] = logged_in_client.get(URL).json()
    assert Decimal(en_lista["total"]) == Decimal("10000")


@pytest.mark.parametrize(
    ("cantidad", "costo", "message"),
    [
        ("0", "1000", "La cantidad de cada linea debe ser mayor a cero"),
        ("-1", "1000", "La cantidad de cada linea debe ser mayor a cero"),
        ("6", "0", "El costo de cada linea debe ser mayor a cero"),
        ("6", "-500", "El costo de cada linea debe ser mayor a cero"),
    ],
)
def test_update_lines_rejects_zero_or_negative_quantity_or_cost(
    logged_in_client, session, cantidad, costo, message
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[_line(pan, cantidad=cantidad, costo_unitario=costo)],
        impuestos_total="0",
    )

    assert response.status_code == 422
    assert response.json()["message"] == message
    [en_lista] = logged_in_client.get(URL).json()
    assert _lines(en_lista) == [("Pan", Decimal("10"), Decimal("1000"), Decimal("10000"))]
    assert _stock(logged_in_client, "Pan") == Decimal("10")


def test_update_lines_rejects_line_not_in_how_the_product_is_bought(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    # La harina se compra por kilo: la linea va en kg, aunque la factura diga gramos
    harina = _create_item(logged_in_client, session, nombre="Harina", unidad="kg")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[
            _line(pan, cantidad="10", costo_unitario="1000"),
            _line(harina, cantidad="500", unidad="g", costo_unitario="3"),
        ],
        impuestos_total="0",
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Harina se compra por kg; la linea no puede ir en «g»"
    assert _stock(logged_in_client, "Harina") == Decimal("0")


def _pan_and_cheese_purchase(logged_in_client, session) -> tuple[dict, dict, dict]:
    """Una compra de 10 panes a $1.000 y 2 quesos a $1.500; devuelve (compra, pan, queso)."""
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    queso = _create_item(logged_in_client, session, nombre="Queso")
    compra = _register(
        logged_in_client,
        proveedor_id,
        [
            _line(pan, cantidad="10", costo_unitario="1000"),
            _line(queso, cantidad="2", costo_unitario="1500"),
        ],
    )
    return compra, pan, queso


def test_update_lines_keeps_unchanged_line_of_inactive_product(logged_in_client, session):
    compra, pan, queso = _pan_and_cheese_purchase(logged_in_client, session)
    # Despues de la compra, el queso se desactivo
    logged_in_client.patch(
        f"{ITEMS_URL}/{queso['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    # Solo cambia el pan; la linea del queso llega igual, como la manda el formulario
    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[
            _line(pan, cantidad="6", costo_unitario="1000"),
            _line(queso, cantidad="2", costo_unitario="1500"),
        ],
        impuestos_total="0",
    )

    assert response.status_code == 200
    assert _lines(response.json()) == [
        ("Pan", Decimal("6"), Decimal("1000"), Decimal("6000")),
        ("Queso", Decimal("2"), Decimal("1500"), Decimal("3000")),
    ]
    assert _stock(logged_in_client, "Pan") == Decimal("6")


def test_update_lines_keeps_unchanged_line_of_deleted_product(logged_in_client, session):
    compra, pan, queso = _pan_and_cheese_purchase(logged_in_client, session)
    # Despues de la compra, el queso cambio de nombre y se elimino
    logged_in_client.patch(
        f"{ITEMS_URL}/{queso['id']}",
        json={"nombre": "Queso campesino"},
        headers=_csrf_headers(logged_in_client),
    )
    logged_in_client.delete(f"{ITEMS_URL}/{queso['id']}", headers=_csrf_headers(logged_in_client))

    response = _update(
        logged_in_client,
        compra["id"],
        lineas=[
            _line(pan, cantidad="6", costo_unitario="1000"),
            _line(queso, cantidad="2", costo_unitario="1500"),
        ],
        impuestos_total="0",
    )

    assert response.status_code == 200
    # La linea del queso conserva el nombre que copio al comprar
    assert _lines(response.json()) == [
        ("Pan", Decimal("6"), Decimal("1000"), Decimal("6000")),
        ("Queso", Decimal("2"), Decimal("1500"), Decimal("3000")),
    ]


@pytest.mark.parametrize("campo", ["notas", "impuestos_total", "tercero_id", "condicion", "lineas"])
def test_update_rejects_explicit_nulls(logged_in_client, session, campo):
    compra, _, _ = _pan_and_cheese_purchase(logged_in_client, session)

    # La API no completa datos: un null no es "no cambiar", se rechaza
    response = _update(logged_in_client, compra["id"], **{campo: None})

    assert response.status_code == 422
    assert response.json()["message"] == f"El campo {campo} no puede ser nulo"


@pytest.mark.parametrize("referencia", ["solo_nuevo", "los_dos"])
def test_update_lines_rejects_new_item_reference(logged_in_client, session, referencia):
    compra, pan, _ = _pan_and_cheese_purchase(logged_in_client, session)
    # Crear un producto desde la compra (8g) es solo al registrar, no al corregir
    linea = {"item_nuevo": 0, "cantidad": "1", "unidad": "und", "costo_unitario": "1000"}
    if referencia == "los_dos":
        linea["item_id"] = pan["id"]

    response = _update(logged_in_client, compra["id"], lineas=[linea], impuestos_total="0")

    assert response.status_code == 422
    assert response.json()["message"] == (
        "Al corregir, cada linea debe traer un producto que ya existe"
    )
