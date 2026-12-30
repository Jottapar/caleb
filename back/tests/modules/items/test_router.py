from decimal import Decimal

from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.items import service as items_service
from app.modules.items.models import InventoryMovement, Item
from app.modules.taxes.models import Tax
from app.modules.users.models import User
from tests.modules.items.conftest import EMAIL
from tests.items_list import all_items

URL = "/api/v1/items"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _sin_impuesto_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id


def test_create_item_returns_201_and_saved_data(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina de trigo",
            "costo": "2000",
            "precio_venta": "3500",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    body = response.json()
    assert body["codigo"] == "P0001"
    assert body["nombre"] == "Harina de trigo"
    assert body["costo"] == "2000.00"
    assert body["precio_venta"] == "3500.00"
    assert body["activo"] is True


def test_create_item_without_code_generates_one(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina de trigo",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    assert response.json()["codigo"] != ""


def test_create_item_ignores_a_code_sent_and_generates_the_next_one(logged_in_client, session):
    # El codigo lo genera siempre Caleb (historia 3t): si llega uno, no se usa
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "codigo": "HAR-001",
            "nombre": "Harina de trigo",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    # Es el primer producto de la empresa
    assert response.json()["codigo"] == "P0001"


def test_create_item_with_initial_quantity_shows_in_stock(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina de trigo",
            "impuesto_id": _sin_impuesto_id(session),
            "cantidad_inicial": "10",
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    assert response.json()["existencias"] == "10.0000"


def test_create_item_without_initial_quantity_has_zero_stock(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina de trigo",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    assert response.json()["existencias"] == "0"


def test_create_item_appears_in_list_with_company_data(logged_in_client, session):
    logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina de trigo",
            "costo": "2000",
            "precio_venta": "3500",
            "impuesto_id": _sin_impuesto_id(session),
            "cantidad_inicial": "5",
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.get(URL, params={"page": 1, "pantalla": "productos"})

    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 1
    item = items[0]
    assert item["codigo"] == "P0001"
    assert item["nombre"] == "Harina de trigo"
    assert item["costo"] == "2000.00"
    assert item["precio_venta"] == "3500.00"
    assert item["existencias"] == "5.0000"


def test_list_items_only_returns_current_company(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Item Propio", "impuesto_id": _sin_impuesto_id(session), "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    )

    nombres = [item["nombre"] for item in all_items(logged_in_client)]
    assert "Item Propio" in nombres
    assert "Item Ajeno" not in nombres


def test_create_item_requires_authentication(client):
    response = client.post(URL, json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": 1, "sin_codigo_fabricante": True})

    assert response.status_code == 401


def test_create_item_rejects_unknown_tax(logged_in_client):
    response = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": 99999, "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_item_rejects_both_se_vende_and_es_insumo_false(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina",
            "impuesto_id": _sin_impuesto_id(session),
            "se_vende": False,
            "es_insumo": False,
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_item_rejects_a_unit_outside_the_list(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "litros",
            "unidad_venta": "litros",
            "nombre": "Leche",
            "unidad": "litros",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert "litros" in response.json()["message"]
    assert session.exec(select(Item).where(Item.nombre == "Leche")).first() is None


def test_create_item_saves_a_unit_from_the_list(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "kg",
            "unidad_venta": "kg",
            "nombre": "Harina",
            "unidad": "kg",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    assert response.json()["unidad"] == "kg"
    assert session.get(Item, response.json()["id"]).unidad == "kg"


def test_create_item_without_unit_saves_und(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Pan tajado", "impuesto_id": _sin_impuesto_id(session), "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    assert response.json()["unidad"] == "und"


def test_update_item_does_not_change_the_unit(logged_in_client, session):
    created = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "kg",
            "unidad_venta": "kg",
            "nombre": "Harina",
            "unidad": "kg",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"unidad": "g"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["unidad"] == "kg"
    assert session.get(Item, created["id"]).unidad == "kg"


def test_update_item_returns_200_and_updated_data(logged_in_client, session):
    impuesto_id = _sin_impuesto_id(session)
    created = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": impuesto_id, "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "Harina de trigo", "costo": "2500", "precio_venta": "4000"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["nombre"] == "Harina de trigo"
    assert body["costo"] == "2500.00"
    assert body["precio_venta"] == "4000.00"


def test_update_item_rejects_unknown_tax(logged_in_client, session):
    created = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": _sin_impuesto_id(session), "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"impuesto_id": 99999},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_update_item_from_other_company_returns_404(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )

    response = logged_in_client.patch(
        f"{URL}/{ajeno.id}",
        json={"nombre": "Intento de cambio"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


def test_bulk_add_stock_increases_existencias_for_each_line(logged_in_client, session):
    impuesto_id = _sin_impuesto_id(session)
    harina = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina",
            "impuesto_id": impuesto_id,
            "cantidad_inicial": "5",
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    ).json()
    azucar = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Azúcar", "impuesto_id": impuesto_id, "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.post(
        f"{URL}/stock-movements/bulk",
        json={
            "lineas": [
                {"item_id": harina["id"], "cantidad": "3"},
                {"item_id": azucar["id"], "cantidad": "2"},
            ]
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    existencias = {item["nombre"]: item["existencias"] for item in all_items(logged_in_client)}
    assert existencias["Harina"] == "8.0000"
    assert existencias["Azúcar"] == "2.0000"


def test_bulk_add_stock_rejects_if_any_line_invalid_and_applies_nothing(logged_in_client, session):
    impuesto_id = _sin_impuesto_id(session)
    harina = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": impuesto_id, "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()
    azucar = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Azúcar", "impuesto_id": impuesto_id, "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.post(
        f"{URL}/stock-movements/bulk",
        json={
            "lineas": [
                {"item_id": harina["id"], "cantidad": "3"},
                {"item_id": azucar["id"], "cantidad": "-1"},
            ]
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    existencias = {item["nombre"]: item["existencias"] for item in all_items(logged_in_client)}
    assert existencias["Harina"] == "0"
    assert existencias["Azúcar"] == "0"


def test_bulk_add_stock_item_from_other_company_rejects_all(logged_in_client, session):
    impuesto_id = _sin_impuesto_id(session)
    harina = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": impuesto_id, "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )

    response = logged_in_client.post(
        f"{URL}/stock-movements/bulk",
        json={
            "lineas": [
                {"item_id": harina["id"], "cantidad": "3"},
                {"item_id": ajeno.id, "cantidad": "2"},
            ]
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404
    existencias = {item["nombre"]: item["existencias"] for item in all_items(logged_in_client)}
    assert existencias["Harina"] == "0"


def test_add_stock_increases_existencias(logged_in_client, session):
    created = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina",
            "impuesto_id": _sin_impuesto_id(session),
            "cantidad_inicial": "5",
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.post(
        f"{URL}/{created['id']}/stock-movements",
        json={"cantidad": "3"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["existencias"] == "8.0000"


def test_add_stock_rejects_zero_or_negative_quantity(logged_in_client, session):
    created = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": _sin_impuesto_id(session), "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.post(
        f"{URL}/{created['id']}/stock-movements",
        json={"cantidad": "-1"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert all_items(logged_in_client)[0]["existencias"] == "0"


def test_add_stock_from_other_company_returns_404(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )

    response = logged_in_client.post(
        f"{URL}/{ajeno.id}/stock-movements",
        json={"cantidad": "3"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


def test_delete_item_returns_204_and_removes_it(logged_in_client, session):
    created = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": _sin_impuesto_id(session), "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.delete(
        f"{URL}/{created['id']}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204
    nombres = [item["nombre"] for item in all_items(logged_in_client)]
    assert "Harina" not in nombres


def test_delete_item_from_other_company_returns_404(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )

    response = logged_in_client.delete(
        f"{URL}/{ajeno.id}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 404


def test_update_item_can_deactivate(logged_in_client, session):
    created = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": _sin_impuesto_id(session), "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"activo": False},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["activo"] is False


def test_update_item_can_reactivate(logged_in_client, session):
    created = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": _sin_impuesto_id(session), "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()
    logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"activo": False},
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"activo": True},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["activo"] is True


def test_update_item_only_changes_sent_fields(logged_in_client, session):
    impuesto_id = _sin_impuesto_id(session)
    created = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "Harina",
            "costo": "2000",
            "impuesto_id": impuesto_id,
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "Harina de trigo"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["nombre"] == "Harina de trigo"
    assert body["codigo"] == "P0001"
    assert body["costo"] == "2000.00"


def test_update_item_rejects_empty_name(logged_in_client, session):
    created = logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina", "impuesto_id": _sin_impuesto_id(session), "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "   "},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def _create_item(logged_in_client, session, **extra):
    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": extra.get("unidad", "und"),
            "unidad_venta": extra.get("unidad", "und"),
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": "codigo_fabricante" not in extra,
            **extra,
        },
        headers=_csrf_headers(logged_in_client),
    )
    assert response.status_code == 201
    return response.json()


def test_update_item_ignores_a_code_sent_and_keeps_its_own(logged_in_client, session):
    created = _create_item(logged_in_client, session, nombre="Harina")

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "Harina de trigo", "codigo": "HAR-002"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["nombre"] == "Harina de trigo"
    # Es el primer producto de la empresa: conserva el P0001 que le genero Caleb
    assert response.json()["codigo"] == "P0001"


def test_update_item_can_change_se_vende_and_es_insumo(logged_in_client, session):
    created = _create_item(logged_in_client, session, nombre="Harina")

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"se_vende": False, "es_insumo": True},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["se_vende"] is False
    assert response.json()["es_insumo"] is True


def test_update_item_rejects_leaving_both_marks_false(logged_in_client, session):
    # El producto nace con se_vende=true y es_insumo=false: apagar solo se_vende deja los dos en falso
    created = _create_item(logged_in_client, session, nombre="Harina")

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"se_vende": False},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_item_code_does_not_repeat_after_deleting_one_from_the_middle(
    logged_in_client, session
):
    impuesto_id = _sin_impuesto_id(session)
    creados = [
        logged_in_client.post(
            URL,
            json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": nombre, "impuesto_id": impuesto_id, "sin_codigo_fabricante": True},
            headers=_csrf_headers(logged_in_client),
        ).json()
        for nombre in ("A", "B", "C")
    ]
    assert [c["codigo"] for c in creados] == ["P0001", "P0002", "P0003"]
    logged_in_client.delete(f"{URL}/{creados[0]['id']}", headers=_csrf_headers(logged_in_client))

    nuevo = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "nombre": "D",
            "impuesto_id": impuesto_id,
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    assert nuevo["codigo"] == "P0004"


def _create_item(logged_in_client, session, **overrides) -> dict:
    payload = {
        "nombre": "Harina",
        "contenido": "1",
        "unidad_inicial": overrides.get("unidad", "und"),
        "unidad_venta": overrides.get("unidad", "und"),
        "impuesto_id": _sin_impuesto_id(session),
        "sin_codigo_fabricante": "codigo_fabricante" not in overrides,
        **overrides,
    }
    response = logged_in_client.post(URL, json=payload, headers=_csrf_headers(logged_in_client))
    assert response.status_code == 201, response.json()
    return response.json()


def _user_id(session, email: str) -> int:
    return session.exec(select(User.id).where(User.email == email)).one()


def _item_row(session, item_id: int) -> Item:
    return session.exec(select(Item).where(Item.id == item_id)).one()


def _movement_rows(session, item_id: int) -> list[InventoryMovement]:
    return list(
        session.exec(
            select(InventoryMovement)
            .where(InventoryMovement.item_id == item_id)
            .order_by(InventoryMovement.id)
        ).all()
    )


def test_creating_a_product_saves_the_user_as_author(logged_in_client, session):
    creado = _create_item(logged_in_client, session)

    johan = _user_id(session, EMAIL)
    fila = _item_row(session, creado["id"])
    assert fila.created_by_id == johan
    assert fila.updated_by_id == johan
    assert fila.created_at == fila.updated_at


def test_editing_a_product_saves_the_editor_as_updated_by_and_keeps_the_creator(
    logged_in_client, session, log_in_as_other_admin
):
    creado = _create_item(logged_in_client, session)
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.patch(
        f"{URL}/{creado['id']}",
        json={"nombre": "Harina de trigo"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    fila = _item_row(session, creado["id"])
    assert fila.created_by_id == johan
    assert fila.updated_by_id == maria
    assert fila.updated_at > fila.created_at


def test_creating_a_product_with_initial_quantity_saves_the_user_as_author_of_the_movement(
    logged_in_client, session
):
    creado = _create_item(logged_in_client, session, cantidad_inicial="5")

    johan = _user_id(session, EMAIL)
    movimientos = _movement_rows(session, creado["id"])
    assert len(movimientos) == 1
    assert movimientos[0].created_by_id == johan
    assert movimientos[0].updated_by_id == johan
    assert movimientos[0].created_at == movimientos[0].updated_at


def test_adding_stock_saves_the_user_as_author_of_the_new_movement_and_leaves_the_product_untouched(
    logged_in_client, session, log_in_as_other_admin
):
    creado = _create_item(logged_in_client, session, cantidad_inicial="5")
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.post(
        f"{URL}/{creado['id']}/stock-movements",
        json={"cantidad": "3"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    # El stock no se guarda en el producto: solo se agregó un movimiento. El producto sigue como
    # lo dejó Johan, con la edición igual a la creación.
    producto = _item_row(session, creado["id"])
    assert producto.updated_by_id == johan
    assert producto.updated_at == producto.created_at
    inicial, nuevo = _movement_rows(session, creado["id"])
    assert inicial.created_by_id == johan
    assert nuevo.created_by_id == maria
    assert nuevo.updated_by_id == maria


# --- Costo por contenido (historia 3s) ---


def _shampoo(logged_in_client, session, **extra) -> dict:
    """Un shampoo en ml, con el costo escrito tal como se compra el frasco."""
    response = logged_in_client.post(
        URL,
        json={
            "nombre": "Shampoo",
            "unidad": "ml",
            "contenido": "250",
            "unidad_inicial": extra.get("unidad", "ml"),
            "unidad_venta": extra.get("unidad", "ml"),
            "costo": "19000",
            "se_vende": False,
            "es_insumo": True,
            "impuesto_id": _sin_impuesto_id(session),
            **extra,
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )
    assert response.status_code == 201, response.json()
    return response.json()


def test_create_item_saves_content_and_cost_as_written(logged_in_client, session):
    shampoo = _shampoo(logged_in_client, session)

    assert Decimal(shampoo["contenido"]) == Decimal("250")
    assert Decimal(shampoo["costo"]) == Decimal("19000")
    assert Decimal(shampoo["costo_unidad"]) == Decimal("76")


def test_create_item_without_content_is_rejected(logged_in_client, session):
    response = logged_in_client.post(
        URL,
        json={"nombre": "Shampoo", "costo": "19000", "impuesto_id": _sin_impuesto_id(session)},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Falta el campo «contenido»"


def test_create_item_rejects_zero_or_negative_content(logged_in_client, session):
    for contenido in ("0", "-250"):
        response = logged_in_client.post(
            URL,
            json={
                "nombre": "Shampoo",
                "contenido": contenido,
                "unidad_inicial": "und",
                "unidad_venta": "und",
                "impuesto_id": _sin_impuesto_id(session),
                "sin_codigo_fabricante": True,
            },
            headers=_csrf_headers(logged_in_client),
        )

        assert response.status_code == 422
        assert response.json()["message"] == "El contenido debe ser mayor a cero"


def test_update_item_can_change_content(logged_in_client, session):
    shampoo = _shampoo(logged_in_client, session)

    response = logged_in_client.patch(
        f"{URL}/{shampoo['id']}",
        json={"contenido": "500"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert Decimal(response.json()["contenido"]) == Decimal("500")
    assert Decimal(response.json()["costo_unidad"]) == Decimal("38")


def test_update_item_rejects_zero_or_negative_content(logged_in_client, session):
    shampoo = _shampoo(logged_in_client, session)

    for contenido in ("0", "-1"):
        response = logged_in_client.patch(
            f"{URL}/{shampoo['id']}",
            json={"contenido": contenido},
            headers=_csrf_headers(logged_in_client),
        )

        assert response.status_code == 422
        assert response.json()["message"] == "El contenido debe ser mayor a cero"
    assert Decimal(_item_row(session, shampoo["id"]).contenido) == Decimal("250")


def test_initial_quantity_saves_the_cost_of_one_unit_with_4_decimals(logged_in_client, session):
    # $19.000 por 300 ml = $63,3333 el ml
    shampoo = _shampoo(logged_in_client, session, contenido="300", cantidad_inicial="600")

    (movimiento,) = _movement_rows(session, shampoo["id"])
    assert movimiento.costo_unitario == Decimal("63.3333")


def test_add_stock_saves_the_cost_of_one_unit(logged_in_client, session):
    shampoo = _shampoo(logged_in_client, session)
    headers = _csrf_headers(logged_in_client)

    logged_in_client.post(
        f"{URL}/{shampoo['id']}/stock-movements", json={"cantidad": "250"}, headers=headers
    )
    logged_in_client.post(
        f"{URL}/stock-movements/bulk",
        json={"lineas": [{"item_id": shampoo["id"], "cantidad": "500"}]},
        headers=headers,
    )

    uno, varios = _movement_rows(session, shampoo["id"])
    assert uno.costo_unitario == Decimal("76")
    assert varios.costo_unitario == Decimal("76")


def test_content_that_rounds_to_zero_is_rejected_on_create_and_update(logged_in_client, session):
    # El contenido se guarda con 4 decimales: 0,00001 quedaria en 0 y el costo de una unidad
    # dividiria por cero.
    creado = logged_in_client.post(
        URL,
        json={
            "nombre": "Shampoo",
            "contenido": "0.00001",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
        },
        headers=_csrf_headers(logged_in_client),
    )
    shampoo = _shampoo(logged_in_client, session)
    editado = logged_in_client.patch(
        f"{URL}/{shampoo['id']}",
        json={"contenido": "0.00004"},
        headers=_csrf_headers(logged_in_client),
    )

    for response in (creado, editado):
        assert response.status_code == 422
        assert response.json()["message"] == "El contenido debe ser mayor a cero"


def test_update_item_rejects_null_content(logged_in_client, session):
    shampoo = _shampoo(logged_in_client, session)

    response = logged_in_client.patch(
        f"{URL}/{shampoo['id']}",
        json={"contenido": None},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El contenido debe ser mayor a cero"
    assert Decimal(_item_row(session, shampoo["id"]).contenido) == Decimal("250")


def test_cost_of_one_unit_rounds_the_same_in_the_api_and_in_the_movement(logged_in_client, session):
    # $0,01 por 200 und = $0,00005 la unidad: a 4 decimales, la mitad sube → $0,0001 en los dos
    creado = _shampoo(
        logged_in_client, session, unidad="und", contenido="200", costo="0.01", cantidad_inicial="1"
    )

    (movimiento,) = _movement_rows(session, creado["id"])
    assert creado["costo_unidad"] == "0.0001"
    assert movimiento.costo_unitario == Decimal("0.0001")
