from decimal import Decimal
from io import BytesIO

from PIL import Image
from sqlmodel import select

from app.core.mixins import utc_now
from app.modules.companies.models import Company
from app.modules.items import service as items_service
from app.modules.items.models import Item
from app.modules.taxes.models import Tax
from app.modules.users.models import User
from tests.modules.items.conftest import EMAIL

URL = "/api/v1/items"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _sin_impuesto_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id


def _create_item(logged_in_client, session, **extra) -> dict:
    body = {"nombre": "Harina", "contenido": "1", "impuesto_id": _sin_impuesto_id(session), **extra}
    return logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client)).json()


def _delete(logged_in_client, item_id: int):
    return logged_in_client.delete(f"{URL}/{item_id}", headers=_csrf_headers(logged_in_client))


def _soft_deleted_item_of_another_company(session) -> Item:
    """Un producto soft eliminado de OTRA empresa, creado directo en la base."""
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(impuesto)
    session.flush()
    creado = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=impuesto.id,
        contenido=Decimal(1),
    )
    # create_item devuelve un ItemRead (lo que muestra la API): se busca la fila para marcarla
    ajeno = session.get(Item, creado.id)
    ajeno.deleted_at = utc_now()
    session.add(ajeno)
    session.commit()
    return ajeno


def test_list_deleted_items_returns_only_deleted_ones_of_current_company(
    logged_in_client, session
):
    harina = _create_item(
        logged_in_client, session, nombre="Harina", unidad="kg", cantidad_inicial="5"
    )
    gel = _create_item(logged_in_client, session, nombre="Gel", se_vende=False, es_insumo=True)
    _create_item(logged_in_client, session, nombre="Activo")
    inactivo = _create_item(logged_in_client, session, nombre="Inactivo")
    logged_in_client.patch(
        f"{URL}/{inactivo['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )
    _delete(logged_in_client, harina["id"])
    _delete(logged_in_client, gel["id"])
    _soft_deleted_item_of_another_company(session)

    response = logged_in_client.get(f"{URL}/deleted")

    assert response.status_code == 200
    eliminados = {item["nombre"]: item for item in response.json()}
    # Insumos y de venta juntos; ni los activos, ni los inactivos, ni los de otra empresa
    assert set(eliminados) == {"Harina", "Gel"}
    assert eliminados["Harina"]["codigo"] == harina["codigo"]
    assert eliminados["Harina"]["unidad"] == "kg"
    assert Decimal(eliminados["Harina"]["existencias"]) == Decimal("5")


def test_list_deleted_items_returns_empty_list_when_none_deleted(logged_in_client, session):
    _create_item(logged_in_client, session, nombre="Activo")

    response = logged_in_client.get(f"{URL}/deleted")

    assert response.status_code == 200
    assert response.json() == []


def _restore(logged_in_client, item_id: int):
    return logged_in_client.post(
        f"{URL}/{item_id}/restore", headers=_csrf_headers(logged_in_client)
    )


def test_restore_item_clears_deleted_at_and_deleted_by_and_brings_it_back(
    logged_in_client, session
):
    item = _create_item(logged_in_client, session, nombre="Harina", cantidad_inicial="5")
    _delete(logged_in_client, item["id"])

    response = _restore(logged_in_client, item["id"])

    assert response.status_code == 200
    assert response.json()["id"] == item["id"]
    fila = session.exec(select(Item).where(Item.id == item["id"])).one()
    assert fila.deleted_at is None
    assert fila.deleted_by_id is None
    # Vuelve a la lista normal y sale de la de soft eliminados
    assert item["id"] in [i["id"] for i in logged_in_client.get(URL).json()]
    assert logged_in_client.get(f"{URL}/deleted").json() == []


def test_restore_item_keeps_its_state_code_image_and_stock(logged_in_client, session, storage):
    item = _create_item(
        logged_in_client, session, nombre="Harina", codigo="HAR-001", cantidad_inicial="5"
    )
    headers = _csrf_headers(logged_in_client)
    logged_in_client.patch(f"{URL}/{item['id']}", json={"activo": False}, headers=headers)
    png = BytesIO()
    Image.new("RGB", (20, 20), "red").save(png, "PNG")
    logged_in_client.put(
        f"{URL}/{item['id']}/image", files={"file": ("h.png", png.getvalue(), "image/png")}, headers=headers
    )
    imagen_antes = next(i for i in logged_in_client.get(URL).json() if i["id"] == item["id"])["imagen_ruta"]
    _delete(logged_in_client, item["id"])

    restaurado = _restore(logged_in_client, item["id"]).json()

    # Un inactivo vuelve inactivo: restaurar no cambia `activo`
    assert restaurado["activo"] is False
    assert restaurado["codigo"] == "HAR-001"
    assert Decimal(restaurado["existencias"]) == Decimal("5")
    assert restaurado["imagen_ruta"] == imagen_antes != ""
    assert logged_in_client.get(f"{URL}/{item['id']}/image").status_code == 200


def test_restore_item_that_is_not_deleted_returns_404(logged_in_client, session):
    item = _create_item(logged_in_client, session, nombre="Harina")

    response = _restore(logged_in_client, item["id"])

    assert response.status_code == 404
    assert response.json()["error"] == "not_found"


def test_restore_item_from_other_company_returns_404(logged_in_client, session):
    ajeno = _soft_deleted_item_of_another_company(session)

    response = _restore(logged_in_client, ajeno.id)

    assert response.status_code == 404
    # Sigue soft eliminado: otra empresa no lo puede devolver
    session.refresh(ajeno)
    assert ajeno.deleted_at is not None


MENSAJE_CODIGO_ELIMINADO = (
    "Ya existe un producto con el código HAR-001, pero está eliminado. "
    "Restáuralo desde «Restaurar productos»"
)


def test_creating_an_item_with_the_code_of_a_deleted_one_says_it_is_deleted(
    logged_in_client, session
):
    eliminado = _create_item(logged_in_client, session, nombre="Harina", codigo="HAR-001")
    _delete(logged_in_client, eliminado["id"])

    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "nombre": "Otra harina",
            "codigo": "HAR-001",
            "impuesto_id": _sin_impuesto_id(session),
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert response.json()["message"] == MENSAJE_CODIGO_ELIMINADO


def test_the_message_for_the_code_of_an_active_item_does_not_change(logged_in_client, session):
    _create_item(logged_in_client, session, nombre="Harina", codigo="HAR-001")

    response = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "nombre": "Otra harina",
            "codigo": "HAR-001",
            "impuesto_id": _sin_impuesto_id(session),
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya existe un producto con el codigo HAR-001"


def test_editing_an_item_to_the_code_of_a_deleted_one_says_it_is_deleted(
    logged_in_client, session
):
    eliminado = _create_item(logged_in_client, session, nombre="Harina", codigo="HAR-001")
    _delete(logged_in_client, eliminado["id"])
    otro = _create_item(logged_in_client, session, nombre="Azúcar", codigo="AZU-001")

    response = logged_in_client.patch(
        f"{URL}/{otro['id']}", json={"codigo": "HAR-001"}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["message"] == MENSAJE_CODIGO_ELIMINADO
