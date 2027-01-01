"""Listar las fichas tecnicas de a 10, buscar y filtrar en el backend (historia 7k)."""

from datetime import UTC, datetime
from decimal import Decimal

import pytest
from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.items import service as items_service
from app.modules.taxes.models import Tax
from app.modules.technical_sheets.models import TechnicalSheet

URL = "/api/v1/technical-sheets"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _empresa(session) -> Company:
    return session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()


def _sin_impuesto_id(session) -> int:
    empresa = _empresa(session)
    return session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id


@pytest.fixture
def insumo(session):
    """Un insumo: toda ficha necesita al menos un insumo, servicio u otra ficha."""
    return items_service.create_item(
        session,
        empresa_id=_empresa(session).id,
        nombre="Gel",
        impuesto_id=_sin_impuesto_id(session),
        unidad="und",
        costo=1000,
        se_vende=False,
        es_insumo=True,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )


@pytest.mark.parametrize("params", [{}, {"page": 0}])
def test_list_sheets_rejects_missing_or_invalid_page(logged_in_client, params):
    response = logged_in_client.get(URL, params=params)

    assert response.status_code == 422


# Doce nombres escritos ya en orden alfabetico: el esperado sale de aqui, no de ordenar en el test.
DOCE = [
    "Arepa", "Bunuelo", "Calentado", "Dulce", "Empanada", "Flan",
    "Galleta", "Hamburguesa", "Jugo", "Kumis", "Lasana", "Mazorca",
]


def _create(logged_in_client, session, insumo, nombre: str, **extra) -> dict:
    response = logged_in_client.post(
        URL,
        json={
            "nombre": nombre,
            "impuesto_id": _sin_impuesto_id(session),
            "precio_venta": "10000",
            "insumos": [{"item_id": insumo.id, "cantidad": "1", "unidad": "und"}],
            **extra,
        },
        headers=_csrf_headers(logged_in_client),
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_list_sheets_returns_ten_per_page_sorted_by_name_with_total(
    logged_in_client, session, insumo
):
    # Se crean al reves, para que el orden de creacion no sea el del nombre
    for nombre in reversed(DOCE):
        _create(logged_in_client, session, insumo, nombre)

    first = logged_in_client.get(URL, params={"page": 1}).json()
    second = logged_in_client.get(URL, params={"page": 2}).json()

    assert [f["nombre"] for f in first["items"]] == DOCE[:10]
    assert [f["nombre"] for f in second["items"]] == DOCE[10:]
    assert first["total"] == 12
    assert second["total"] == 12


def test_list_sheets_search_matches_part_of_the_name_ignoring_case_and_accents(
    logged_in_client, session, insumo
):
    for nombre in ["Pan de YUCA", "Yuca frita", "Limonada", "Jugo de piña", "Arepa"]:
        _create(logged_in_client, session, insumo, nombre)

    yuca = logged_in_client.get(URL, params={"page": 1, "search": "yuca"}).json()
    pina = logged_in_client.get(URL, params={"page": 1, "search": "PINA"}).json()

    assert [f["nombre"] for f in yuca["items"]] == ["Pan de YUCA", "Yuca frita"]
    assert yuca["total"] == 2
    assert [f["nombre"] for f in pina["items"]] == ["Jugo de piña"]
    assert pina["total"] == 1


def test_list_sheets_filters_by_active_and_total_counts_only_that_view(
    logged_in_client, session, insumo
):
    for nombre in ["Arepa", "Bunuelo", "Calentado"]:
        _create(logged_in_client, session, insumo, nombre)
    bunuelo = logged_in_client.get(URL, params={"page": 1, "search": "bunuelo"}).json()["items"][0]
    logged_in_client.patch(
        f"{URL}/{bunuelo['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    activas = logged_in_client.get(URL, params={"page": 1, "activo": True}).json()
    inactivas = logged_in_client.get(URL, params={"page": 1, "activo": False}).json()
    todas = logged_in_client.get(URL, params={"page": 1}).json()

    assert [f["nombre"] for f in activas["items"]] == ["Arepa", "Calentado"]
    assert activas["total"] == 2
    assert [f["nombre"] for f in inactivas["items"]] == ["Bunuelo"]
    assert inactivas["total"] == 1
    assert todas["total"] == 3


def test_list_sheets_leaves_out_deleted_ones_and_those_of_other_companies(
    logged_in_client, session, insumo
):
    _create(logged_in_client, session, insumo, "Arepa")
    eliminada = _create(logged_in_client, session, insumo, "Bunuelo")
    logged_in_client.delete(
        f"{URL}/{eliminada['id']}", headers=_csrf_headers(logged_in_client)
    )
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    impuesto = Tax(empresa_id=otra.id, nombre="Sin impuesto", porcentaje=0)
    session.add(impuesto)
    session.flush()
    session.add(
        TechnicalSheet(
            empresa_id=otra.id, codigo="F0001", nombre="Ajena", impuesto_id=impuesto.id
        )
    )
    session.flush()

    body = logged_in_client.get(URL, params={"page": 1}).json()

    assert [f["nombre"] for f in body["items"]] == ["Arepa"]
    assert body["total"] == 1
