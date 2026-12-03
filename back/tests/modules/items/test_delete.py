from io import BytesIO

from PIL import Image
from sqlmodel import select

from app.modules.companies.models import Company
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


def _png() -> bytes:
    """Una imagen valida: el servicio la revisa antes de buscar el producto."""
    buffer = BytesIO()
    Image.new("RGB", (20, 20), "red").save(buffer, "PNG")
    return buffer.getvalue()


def _delete(logged_in_client, item_id: int):
    return logged_in_client.delete(f"{URL}/{item_id}", headers=_csrf_headers(logged_in_client))


def test_delete_item_with_movements_marks_it_deleted_and_keeps_the_row(logged_in_client, session):
    # cantidad_inicial crea un movimiento de inventario: antes de la 3h esto impedia eliminar
    item = _create_item(logged_in_client, session, cantidad_inicial="5")

    response = _delete(logged_in_client, item["id"])

    assert response.status_code == 204
    # La fila sigue en la base, marcada con la fecha y el usuario que la elimino
    fila = session.exec(select(Item).where(Item.id == item["id"])).one()
    usuario = session.exec(select(User).where(User.email == EMAIL)).one()
    assert fila.deleted_at is not None
    assert fila.deleted_by_id == usuario.id
    # Y desaparece de la lista
    ids = [i["id"] for i in logged_in_client.get(URL).json()]
    assert item["id"] not in ids


def test_deleting_an_already_deleted_item_returns_404(logged_in_client, session):
    item = _create_item(logged_in_client, session)
    _delete(logged_in_client, item["id"])

    response = _delete(logged_in_client, item["id"])

    assert response.status_code == 404


def test_a_deleted_item_cannot_be_edited_receive_stock_or_set_an_image(
    logged_in_client, session, storage
):
    item = _create_item(logged_in_client, session)
    _delete(logged_in_client, item["id"])
    headers = _csrf_headers(logged_in_client)

    editar = logged_in_client.patch(f"{URL}/{item['id']}", json={"nombre": "Otro"}, headers=headers)
    existencias = logged_in_client.post(
        f"{URL}/{item['id']}/stock-movements", json={"cantidad": "3"}, headers=headers
    )
    imagen = logged_in_client.put(
        f"{URL}/{item['id']}/image",
        files={"file": ("harina.png", _png(), "image/png")},
        headers=headers,
    )

    assert editar.status_code == 404
    assert existencias.status_code == 404
    assert imagen.status_code == 404


def test_item_read_no_longer_reports_tiene_movimientos(logged_in_client, session):
    # Solo servia para decidir si la pantalla mostraba «Eliminar»; ahora se elimina todo producto
    creado = _create_item(logged_in_client, session, cantidad_inicial="5")

    listado = logged_in_client.get(URL).json()

    assert "tiene_movimientos" not in creado
    assert all("tiene_movimientos" not in item for item in listado)


def test_the_code_of_a_deleted_item_stays_reserved(logged_in_client, session):
    # Las etiquetas ya impresas y los recibos viejos apuntan a ese codigo: no se reutiliza
    escrito = _create_item(logged_in_client, session, nombre="Harina", codigo="HAR-001")
    mas_alto = _create_item(logged_in_client, session, nombre="Pan")
    assert mas_alto["codigo"] == "P-0001"
    _delete(logged_in_client, escrito["id"])
    _delete(logged_in_client, mas_alto["id"])

    repetido = logged_in_client.post(
        URL,
        json={
            "contenido": "1",
            "nombre": "Otra harina",
            "codigo": "HAR-001",
            "impuesto_id": _sin_impuesto_id(session),
        },
        headers=_csrf_headers(logged_in_client),
    )
    siguiente = _create_item(logged_in_client, session, nombre="Azúcar")

    assert repetido.status_code == 422
    assert siguiente["codigo"] == "P-0002"  # P-0001 estaba eliminado, y no se vuelve a asignar
