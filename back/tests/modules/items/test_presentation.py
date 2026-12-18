"""El formulario pregunta en el lenguaje del usuario (decision del 2026-12-17): el nombre del empaque
(`presentacion`) y la cantidad inicial escrita en empaques o en la medida."""

from decimal import Decimal

from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.items.models import InventoryMovement, Item
from app.modules.taxes.models import Tax

URL = "/api/v1/items"
SHEETS_URL = "/api/v1/technical-sheets"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _sin_impuesto_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id


def _post(logged_in_client, session, **overrides):
    """Un jabon que se compra por empaque: botellas de 120 ml a $6.000 cada una."""
    body = {
        "nombre": "Jabon liquido",
        "presentacion": "botella",
        "unidad": "ml",
        "contenido": "120",
        "costo": "6000",
        "impuesto_id": _sin_impuesto_id(session),
        "se_vende": False,
        "es_insumo": True,
        "sin_codigo_fabricante": True,
        "cantidad_inicial": "0",
        "unidad_inicial": "presentacion",
        "unidad_venta": "presentacion",
    }
    body.update(overrides)
    return logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client))


def _patch(logged_in_client, item_id, **cambios):
    return logged_in_client.patch(
        f"{URL}/{item_id}", json=cambios, headers=_csrf_headers(logged_in_client)
    )


def test_create_item_bought_by_package_saves_its_name_and_content(logged_in_client, session):
    response = _post(logged_in_client, session)

    assert response.status_code == 201
    body = response.json()
    assert body["presentacion"] == "botella"
    assert body["unidad"] == "ml"
    assert Decimal(body["contenido"]) == Decimal("120")
    assert Decimal(body["costo"]) == Decimal("6000")
    # $6.000 / 120 ml
    assert Decimal(body["costo_unidad"]) == Decimal("50")


def test_create_item_with_initial_quantity_in_packages_enters_in_its_unit(
    logged_in_client, session
):
    response = _post(logged_in_client, session, cantidad_inicial="12")

    assert response.status_code == 201
    # 12 botellas de 120 ml
    assert Decimal(response.json()["existencias"]) == Decimal("1440")
    [movimiento] = session.exec(
        select(InventoryMovement).where(InventoryMovement.item_id == response.json()["id"])
    ).all()
    assert movimiento.cantidad == Decimal("1440")
    assert movimiento.costo_unitario == Decimal("50")


def test_create_item_bought_by_measure_has_no_package_and_content_one(
    logged_in_client, session
):
    response = _post(
        logged_in_client,
        session,
        nombre="Tela antifluido",
        presentacion="",
        unidad="m",
        contenido="1",
        costo="9000",
        cantidad_inicial="30",
        unidad_inicial="m",
        unidad_venta="m",
    )

    assert response.status_code == 201
    body = response.json()
    assert body["presentacion"] == ""
    assert Decimal(body["contenido"]) == Decimal("1")
    assert Decimal(body["existencias"]) == Decimal("30")


def test_create_item_with_initial_quantity_in_another_unit_of_its_family(
    logged_in_client, session
):
    response = _post(
        logged_in_client,
        session,
        nombre="Harina",
        presentacion="bulto",
        unidad="kg",
        contenido="50",
        costo="150000",
        cantidad_inicial="500",
        unidad_inicial="g",
        unidad_venta="g",
    )

    assert response.status_code == 201
    assert Decimal(response.json()["existencias"]) == Decimal("0.5")


def test_create_item_rejects_initial_unit_of_another_family(logged_in_client, session):
    response = _post(logged_in_client, session, cantidad_inicial="2", unidad_inicial="kg")

    assert response.status_code == 422
    assert response.json()["message"] == (
        "La cantidad inicial no puede ir en «kg» si el producto esta en ml"
    )
    assert session.exec(select(Item)).all() == []


def test_create_item_rejects_initial_unit_outside_the_list(logged_in_client, session):
    response = _post(logged_in_client, session, cantidad_inicial="2", unidad_inicial="caja")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert session.exec(select(Item)).all() == []


def test_create_item_without_initial_unit_is_rejected_even_without_quantity(
    logged_in_client, session
):
    body = {
        "nombre": "Jabon liquido",
        "contenido": "120",
        "unidad": "ml",
        "impuesto_id": _sin_impuesto_id(session),
        "sin_codigo_fabricante": True,
    }

    response = logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client))

    assert response.status_code == 422
    assert session.exec(select(Item)).all() == []


def test_create_item_saves_the_package_name_without_edge_spaces(logged_in_client, session):
    response = _post(logged_in_client, session, presentacion="  rollo  ")

    assert response.status_code == 201
    assert response.json()["presentacion"] == "rollo"


def test_create_item_rejects_a_package_name_longer_than_30(logged_in_client, session):
    response = _post(logged_in_client, session, presentacion="b" * 31)

    assert response.status_code == 422
    assert response.json()["message"] == "El nombre del empaque no puede pasar de 30 caracteres"
    assert session.exec(select(Item)).all() == []


def test_create_item_accepts_a_package_name_of_30(logged_in_client, session):
    response = _post(logged_in_client, session, presentacion="b" * 30)

    assert response.status_code == 201


def test_update_item_completes_the_package_name_of_an_old_item(logged_in_client, session):
    # Un producto de antes: en ml, de 250 ml, sin nombre de empaque
    viejo = _post(
        logged_in_client, session, presentacion="", contenido="250", unidad_inicial="ml"
    ).json()

    response = _patch(logged_in_client, viejo["id"], presentacion=" frasco ")

    assert response.status_code == 200
    assert response.json()["presentacion"] == "frasco"


def test_update_item_without_package_name_keeps_it(logged_in_client, session):
    creado = _post(logged_in_client, session).json()

    response = _patch(logged_in_client, creado["id"], nombre="Jabon de manos")

    assert response.status_code == 200
    assert response.json()["presentacion"] == "botella"


def test_update_item_rejects_a_package_name_longer_than_30(logged_in_client, session):
    creado = _post(logged_in_client, session).json()

    response = _patch(logged_in_client, creado["id"], presentacion="b" * 31)

    assert response.status_code == 422
    assert response.json()["message"] == "El nombre del empaque no puede pasar de 30 caracteres"
    assert session.get(Item, creado["id"]).presentacion == "botella"


def test_sheet_with_20_ml_of_a_120_ml_bottle_of_6000_costs_1000(logged_in_client, session):
    jabon = _post(logged_in_client, session).json()

    response = logged_in_client.post(
        SHEETS_URL,
        json={
            "nombre": "Lavado de manos",
            "impuesto_id": _sin_impuesto_id(session),
            "precio_venta": "3000",
            "insumos": [{"item_id": jabon["id"], "cantidad": "20", "unidad": "ml"}],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    assert response.json()["costo"] == "1000.00"
