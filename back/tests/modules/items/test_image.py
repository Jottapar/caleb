from io import BytesIO

from PIL import Image
from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.taxes.models import Tax
from app.modules.users import service as users_service
from tests.items_list import all_items

URL = "/api/v1/items"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _image(width: int, height: int, formato: str = "PNG") -> bytes:
    """Los bytes de una imagen de color liso, del tamano y formato pedidos."""
    buffer = BytesIO()
    Image.new("RGB", (width, height), "red").save(buffer, formato)
    return buffer.getvalue()


def _create_item(logged_in_client, session) -> dict:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    impuesto_id = session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id
    return logged_in_client.post(
        URL,
        json={"contenido": "1", "unidad_inicial": "und", "unidad_venta": "und", "nombre": "Harina de trigo", "impuesto_id": impuesto_id, "sin_codigo_fabricante": True},
        headers=_csrf_headers(logged_in_client),
    ).json()


def _upload(logged_in_client, item_id, contenido: bytes, nombre="harina.png", tipo="image/png"):
    return logged_in_client.put(
        f"{URL}/{item_id}/image",
        files={"file": (nombre, contenido, tipo)},
        headers=_csrf_headers(logged_in_client),
    )


def _producto(logged_in_client, item_id) -> dict:
    return next(i for i in all_items(logged_in_client) if i["id"] == item_id)


def test_uploaded_product_image_can_be_downloaded(logged_in_client, session, storage):
    item = _create_item(logged_in_client, session)
    assert item["imagen_ruta"] == ""

    subida = _upload(logged_in_client, item["id"], _image(100, 100))

    assert subida.status_code == 204
    descarga = logged_in_client.get(f"{URL}/{item['id']}/image")
    assert descarga.status_code == 200
    assert descarga.headers["content-type"] == "image/png"
    assert Image.open(BytesIO(descarga.content)).size == (100, 100)
    assert _producto(logged_in_client, item["id"])["imagen_ruta"] != ""


def test_product_image_is_saved_in_the_company_products_folder(logged_in_client, session, storage):
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    item = _create_item(logged_in_client, session)

    _upload(logged_in_client, item["id"], _image(50, 50))

    ruta = _producto(logged_in_client, item["id"])["imagen_ruta"]
    assert ruta.startswith(f"empresas/panaderia-luna-{empresa.id}/productos/{item['id']}-")
    assert ruta.endswith(".png")
    assert storage.read(ruta) is not None


def test_big_product_image_is_shrunk_to_512_on_its_longest_side(logged_in_client, session, storage):
    item = _create_item(logged_in_client, session)

    _upload(logged_in_client, item["id"], _image(2000, 1000))

    descarga = logged_in_client.get(f"{URL}/{item['id']}/image")
    assert Image.open(BytesIO(descarga.content)).size == (512, 256)


def test_a_file_that_is_not_png_jpg_or_webp_is_rejected_and_the_image_stays(
    logged_in_client, session, storage
):
    item = _create_item(logged_in_client, session)
    _upload(logged_in_client, item["id"], _image(50, 50))
    ruta_antes = _producto(logged_in_client, item["id"])["imagen_ruta"]

    response = _upload(logged_in_client, item["id"], b"no soy una imagen", "notas.txt", "text/plain")

    assert response.status_code == 422
    assert response.json()["message"] == "La imagen debe ser PNG, JPG o WebP"
    assert _producto(logged_in_client, item["id"])["imagen_ruta"] == ruta_antes


def test_a_product_image_over_5_mb_is_rejected_and_the_image_stays(
    logged_in_client, session, storage
):
    item = _create_item(logged_in_client, session)
    _upload(logged_in_client, item["id"], _image(50, 50))
    ruta_antes = _producto(logged_in_client, item["id"])["imagen_ruta"]

    response = _upload(logged_in_client, item["id"], b"\x00" * (5 * 1024 * 1024 + 1))

    assert response.status_code == 422
    assert response.json()["message"] == "La imagen no puede pesar más de 5 MB"
    assert _producto(logged_in_client, item["id"])["imagen_ruta"] == ruta_antes


def test_replacing_the_product_image_deletes_the_previous_file(logged_in_client, session, storage):
    item = _create_item(logged_in_client, session)
    _upload(logged_in_client, item["id"], _image(50, 50))
    ruta_vieja = _producto(logged_in_client, item["id"])["imagen_ruta"]

    _upload(logged_in_client, item["id"], _image(60, 60))

    ruta_nueva = _producto(logged_in_client, item["id"])["imagen_ruta"]
    assert ruta_nueva != ruta_vieja
    assert storage.read(ruta_vieja) is None
    assert storage.read(ruta_nueva) is not None


def test_removing_the_product_image_deletes_the_file_and_leaves_it_without_image(
    logged_in_client, session, storage
):
    item = _create_item(logged_in_client, session)
    _upload(logged_in_client, item["id"], _image(50, 50))
    ruta = _producto(logged_in_client, item["id"])["imagen_ruta"]

    response = logged_in_client.delete(
        f"{URL}/{item['id']}/image", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204
    assert _producto(logged_in_client, item["id"])["imagen_ruta"] == ""
    assert storage.read(ruta) is None
    assert logged_in_client.get(f"{URL}/{item['id']}/image").status_code == 404


def test_another_company_cannot_see_or_change_my_product_image(logged_in_client, session, storage):
    item = _create_item(logged_in_client, session)
    _upload(logged_in_client, item["id"], _image(50, 50))
    ruta = _producto(logged_in_client, item["id"])["imagen_ruta"]
    users_service.create_company_with_owner(
        session,
        company_name="Otra Empresa",
        owner_name="Ana",
        email="ana@example.com",
        password="otra-clave-segura",
    )
    # El login de Ana reemplaza las cookies del cliente: desde aqui actua como ella.
    logged_in_client.post(
        "/api/v1/auth/login", json={"email": "ana@example.com", "password": "otra-clave-segura"}
    )

    assert logged_in_client.get(f"{URL}/{item['id']}/image").status_code == 404
    assert _upload(logged_in_client, item["id"], _image(60, 60)).status_code == 404
    borrar = logged_in_client.delete(
        f"{URL}/{item['id']}/image", headers=_csrf_headers(logged_in_client)
    )
    assert borrar.status_code == 404
    # La imagen sigue intacta en el almacen
    assert storage.read(ruta) is not None
