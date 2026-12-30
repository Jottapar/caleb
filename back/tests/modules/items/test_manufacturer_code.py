from decimal import Decimal

from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.items import service as items_service
from app.modules.taxes.models import Tax
from tests.items_list import all_items

URL = "/api/v1/items"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _sin_impuesto_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id


def _create(logged_in_client, session, **extra):
    body = {"nombre": "Gaseosa", "contenido": "1", "unidad_inicial": extra.get("unidad", "und"), "unidad_venta": extra.get("unidad", "und"), "impuesto_id": _sin_impuesto_id(session), **extra}
    return logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client))


def test_create_item_saves_the_manufacturer_code_without_edge_spaces_and_keeps_its_caleb_code(
    logged_in_client, session
):
    response = _create(logged_in_client, session, codigo_fabricante="  7702004003508 ")

    assert response.status_code == 201
    gaseosa = next(i for i in all_items(logged_in_client) if i["id"] == response.json()["id"])
    assert gaseosa["codigo_fabricante"] == "7702004003508"
    assert gaseosa["codigo"] == "P0001"


def _update(logged_in_client, item_id: int, **cambios):
    return logged_in_client.patch(
        f"{URL}/{item_id}", json=cambios, headers=_csrf_headers(logged_in_client)
    )


def test_create_item_without_manufacturer_code_and_with_the_box_checked_saves_it_empty(
    logged_in_client, session
):
    response = _create(logged_in_client, session, sin_codigo_fabricante=True)

    assert response.status_code == 201
    assert response.json()["codigo_fabricante"] == ""


def test_update_item_changes_the_manufacturer_code_and_keeps_its_caleb_code(
    logged_in_client, session
):
    gaseosa = _create(logged_in_client, session, codigo_fabricante="7702004003508").json()

    response = _update(logged_in_client, gaseosa["id"], codigo_fabricante=" 7702004003515 ")

    assert response.status_code == 200
    assert response.json()["codigo_fabricante"] == "7702004003515"
    assert response.json()["codigo"] == "P0001"


def test_update_item_can_empty_the_manufacturer_code_checking_the_box(logged_in_client, session):
    gaseosa = _create(logged_in_client, session, codigo_fabricante="7702004003508").json()

    response = _update(
        logged_in_client, gaseosa["id"], codigo_fabricante="", sin_codigo_fabricante=True
    )

    assert response.status_code == 200
    assert response.json()["codigo_fabricante"] == ""


def test_manufacturer_code_with_letters_or_symbols_is_rejected_on_create_and_update(
    logged_in_client, session
):
    gaseosa = _create(logged_in_client, session, sin_codigo_fabricante=True).json()

    for codigo in ["ABC123", "770-200", "7702 004"]:
        creado = _create(logged_in_client, session, nombre="Otro", codigo_fabricante=codigo)
        editado = _update(logged_in_client, gaseosa["id"], codigo_fabricante=codigo)

        for response in (creado, editado):
            assert response.status_code == 422
            assert response.json()["message"] == (
                "El codigo de barras del fabricante solo puede tener numeros"
            )
    assert all_items(logged_in_client)[0]["codigo_fabricante"] == ""
    assert len(all_items(logged_in_client)) == 1


REPETIDO = "Ya hay otro producto con el codigo de barras del fabricante 7702004003508"


def test_manufacturer_code_of_another_product_is_rejected_on_create_and_update(
    logged_in_client, session
):
    _create(logged_in_client, session, codigo_fabricante="7702004003508")
    agua = _create(logged_in_client, session, nombre="Agua", sin_codigo_fabricante=True).json()

    creado = _create(logged_in_client, session, nombre="Otra", codigo_fabricante=" 7702004003508")
    editado = _update(logged_in_client, agua["id"], codigo_fabricante="7702004003508")

    for response in (creado, editado):
        assert response.status_code == 422
        assert response.json()["message"] == REPETIDO
    assert len(all_items(logged_in_client)) == 2


def test_update_item_keeping_its_own_manufacturer_code_is_accepted(logged_in_client, session):
    gaseosa = _create(logged_in_client, session, codigo_fabricante="7702004003508").json()

    response = _update(
        logged_in_client, gaseosa["id"], nombre="Gaseosa 400 ml", codigo_fabricante="7702004003508"
    )

    assert response.status_code == 200
    assert response.json()["codigo_fabricante"] == "7702004003508"


def test_manufacturer_code_of_a_soft_deleted_product_is_rejected(logged_in_client, session):
    gaseosa = _create(logged_in_client, session, codigo_fabricante="7702004003508").json()
    logged_in_client.delete(f"{URL}/{gaseosa['id']}", headers=_csrf_headers(logged_in_client))

    response = _create(logged_in_client, session, codigo_fabricante="7702004003508")

    assert response.status_code == 422
    assert response.json()["message"] == REPETIDO


def test_manufacturer_code_of_another_company_is_accepted(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(impuesto)
    session.flush()
    items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Gaseosa ajena",
        impuesto_id=impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        codigo_fabricante="7702004003508",
    )

    response = _create(logged_in_client, session, codigo_fabricante="7702004003508")

    assert response.status_code == 201
    assert response.json()["codigo_fabricante"] == "7702004003508"


def test_manufacturer_code_longer_than_50_numbers_is_rejected_on_create_and_update(
    logged_in_client, session
):
    gaseosa = _create(logged_in_client, session, sin_codigo_fabricante=True).json()

    creado = _create(logged_in_client, session, nombre="Otro", codigo_fabricante="7" * 51)
    editado = _update(logged_in_client, gaseosa["id"], codigo_fabricante="7" * 51)
    # Como el formulario: al poner el codigo se desmarca la casilla
    cincuenta = _update(
        logged_in_client, gaseosa["id"], codigo_fabricante="7" * 50, sin_codigo_fabricante=False
    )

    for response in (creado, editado):
        assert response.status_code == 422
        assert response.json()["message"] == (
            "El codigo de barras del fabricante no puede tener mas de 50 numeros"
        )
    assert cincuenta.status_code == 200


# ---------- Codigo del fabricante obligatorio (historia 3w) ----------

MISSING = "El codigo de barras del fabricante es obligatorio, o marca que no trae codigo de barras"
BOTH = "Un producto con codigo de barras del fabricante no puede estar marcado sin codigo de barras"


def _create_old_item(session) -> int:
    """Un producto de antes de la 3w: sin codigo del fabricante y sin la casilla. La API ya no
    deja crearlo asi, por eso se crea directo en la base."""
    from app.modules.items.models import Item

    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    item = Item(
        empresa_id=empresa.id,
        codigo="P0099",
        nombre="Harina vieja",
        unidad_venta="und",
        impuesto_id=_sin_impuesto_id(session),
        created_by_id=1,
        updated_by_id=1,
    )
    session.add(item)
    session.commit()
    return item.id


def test_create_item_without_manufacturer_code_and_without_the_box_is_rejected(
    logged_in_client, session
):
    response = _create(logged_in_client, session)

    assert response.status_code == 422
    assert response.json()["message"] == MISSING


def test_create_item_with_the_box_checked_saves_it_and_returns_the_box(logged_in_client, session):
    response = _create(logged_in_client, session, sin_codigo_fabricante=True)

    assert response.status_code == 201
    gaseosa = next(i for i in all_items(logged_in_client) if i["id"] == response.json()["id"])
    assert gaseosa["sin_codigo_fabricante"] is True
    assert gaseosa["codigo_fabricante"] == ""


def test_create_item_with_manufacturer_code_and_the_box_is_rejected(logged_in_client, session):
    response = _create(
        logged_in_client, session, codigo_fabricante="7702004003508", sin_codigo_fabricante=True
    )

    assert response.status_code == 422
    assert response.json()["message"] == BOTH


def test_update_item_with_code_checking_only_the_box_is_rejected(logged_in_client, session):
    gaseosa = _create(logged_in_client, session, codigo_fabricante="7702004003508").json()

    response = _update(logged_in_client, gaseosa["id"], sin_codigo_fabricante=True)

    assert response.status_code == 422
    assert response.json()["message"] == BOTH


def test_update_old_item_without_code_and_without_the_box_is_rejected(logged_in_client, session):
    item_id = _create_old_item(session)

    response = _update(
        logged_in_client, item_id, nombre="Harina", codigo_fabricante="", sin_codigo_fabricante=False
    )

    assert response.status_code == 422
    assert response.json()["message"] == MISSING


def test_update_old_item_checking_the_box_is_saved(logged_in_client, session):
    item_id = _create_old_item(session)

    response = _update(
        logged_in_client, item_id, codigo_fabricante="", sin_codigo_fabricante=True
    )

    assert response.status_code == 200
    assert response.json()["sin_codigo_fabricante"] is True


def test_deactivate_old_item_without_code_and_without_the_box_works(logged_in_client, session):
    item_id = _create_old_item(session)

    response = _update(logged_in_client, item_id, activo=False)

    assert response.status_code == 200
    assert response.json()["activo"] is False



def test_update_item_assigning_a_code_to_an_item_with_the_box_checked_unchecks_it(
    logged_in_client, session
):
    # Historia 8h: desde la compra se le asigna el código a un producto que no traía
    harina = _create(logged_in_client, session, sin_codigo_fabricante=True).json()

    response = _update(
        logged_in_client,
        harina["id"],
        codigo_fabricante="7709999999999",
        sin_codigo_fabricante=False,
    )

    assert response.status_code == 200
    assert response.json()["codigo_fabricante"] == "7709999999999"
    assert response.json()["sin_codigo_fabricante"] is False
