from io import BytesIO

from PIL import Image
from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.taxes.models import Tax
from app.modules.users import service as users_service
from tests.sheets_list import all_sheets

URL = "/api/v1/technical-sheets"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _image(width: int, height: int, formato: str = "PNG") -> bytes:
    """Los bytes de una imagen de color liso, del tamano y formato pedidos."""
    buffer = BytesIO()
    Image.new("RGB", (width, height), "red").save(buffer, formato)
    return buffer.getvalue()


def _create_sheet(logged_in_client, session) -> dict:
    """La ficha «Corte de pelo», con un servicio para que tenga al menos una linea."""
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    impuesto_id = session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id
    headers = _csrf_headers(logged_in_client)
    servicio = logged_in_client.post(
        "/api/v1/services", json={"nombre": "Corte", "costo": "8000"}, headers=headers
    ).json()
    return logged_in_client.post(
        URL,
        json={
            "nombre": "Corte de pelo",
            "impuesto_id": impuesto_id,
            "servicios": [{"servicio_id": servicio["id"], "cantidad": "1"}],
        },
        headers=headers,
    ).json()


def _upload(logged_in_client, sheet_id, contenido: bytes, nombre="corte.png", tipo="image/png"):
    return logged_in_client.put(
        f"{URL}/{sheet_id}/image",
        files={"file": (nombre, contenido, tipo)},
        headers=_csrf_headers(logged_in_client),
    )


def _ficha(logged_in_client, sheet_id) -> dict:
    return next(f for f in all_sheets(logged_in_client) if f["id"] == sheet_id)


def test_uploaded_sheet_image_can_be_downloaded(logged_in_client, session, storage):
    ficha = _create_sheet(logged_in_client, session)
    assert ficha["imagen_ruta"] == ""

    subida = _upload(logged_in_client, ficha["id"], _image(100, 100))

    assert subida.status_code == 204
    descarga = logged_in_client.get(f"{URL}/{ficha['id']}/image")
    assert descarga.status_code == 200
    assert descarga.headers["content-type"] == "image/png"
    assert Image.open(BytesIO(descarga.content)).size == (100, 100)
    assert _ficha(logged_in_client, ficha["id"])["imagen_ruta"] != ""


def test_sheet_image_is_saved_in_the_company_sheets_folder(logged_in_client, session, storage):
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    ficha = _create_sheet(logged_in_client, session)

    _upload(logged_in_client, ficha["id"], _image(50, 50))

    ruta = _ficha(logged_in_client, ficha["id"])["imagen_ruta"]
    assert ruta.startswith(f"empresas/panaderia-luna-{empresa.id}/fichas/{ficha['id']}-")
    assert ruta.endswith(".png")
    assert storage.read(ruta) is not None


def test_a_file_that_is_not_png_jpg_or_webp_is_rejected_for_a_sheet(
    logged_in_client, session, storage
):
    ficha = _create_sheet(logged_in_client, session)
    _upload(logged_in_client, ficha["id"], _image(50, 50))
    ruta = _ficha(logged_in_client, ficha["id"])["imagen_ruta"]

    gif = _image(50, 50, "GIF")
    response = _upload(logged_in_client, ficha["id"], gif, "corte.gif", "image/gif")

    assert response.status_code == 422
    assert response.json()["message"] == "La imagen debe ser PNG, JPG o WebP"
    assert _ficha(logged_in_client, ficha["id"])["imagen_ruta"] == ruta


def test_replacing_the_sheet_image_deletes_the_previous_file(logged_in_client, session, storage):
    ficha = _create_sheet(logged_in_client, session)
    _upload(logged_in_client, ficha["id"], _image(50, 50))
    ruta_vieja = _ficha(logged_in_client, ficha["id"])["imagen_ruta"]

    _upload(logged_in_client, ficha["id"], _image(60, 60))

    ruta_nueva = _ficha(logged_in_client, ficha["id"])["imagen_ruta"]
    assert ruta_nueva != ruta_vieja
    assert storage.read(ruta_vieja) is None
    assert storage.read(ruta_nueva) is not None


def test_removing_the_sheet_image_deletes_the_file(logged_in_client, session, storage):
    ficha = _create_sheet(logged_in_client, session)
    _upload(logged_in_client, ficha["id"], _image(50, 50))
    ruta = _ficha(logged_in_client, ficha["id"])["imagen_ruta"]

    response = logged_in_client.delete(
        f"{URL}/{ficha['id']}/image", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204
    assert _ficha(logged_in_client, ficha["id"])["imagen_ruta"] == ""
    assert storage.read(ruta) is None
    assert logged_in_client.get(f"{URL}/{ficha['id']}/image").status_code == 404


def test_deleting_a_sheet_keeps_its_image(logged_in_client, session, storage):
    # Borrado logico (historia 7d): restaurarla la trae completa
    ficha = _create_sheet(logged_in_client, session)
    _upload(logged_in_client, ficha["id"], _image(50, 50))
    ruta = _ficha(logged_in_client, ficha["id"])["imagen_ruta"]

    response = logged_in_client.delete(
        f"{URL}/{ficha['id']}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204
    assert storage.read(ruta) is not None


def test_another_company_cannot_see_or_change_my_sheet_image(logged_in_client, session, storage):
    ficha = _create_sheet(logged_in_client, session)
    _upload(logged_in_client, ficha["id"], _image(50, 50))
    ruta = _ficha(logged_in_client, ficha["id"])["imagen_ruta"]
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

    assert logged_in_client.get(f"{URL}/{ficha['id']}/image").status_code == 404
    assert _upload(logged_in_client, ficha["id"], _image(60, 60)).status_code == 404
    borrar = logged_in_client.delete(
        f"{URL}/{ficha['id']}/image", headers=_csrf_headers(logged_in_client)
    )
    assert borrar.status_code == 404
    # La imagen sigue intacta en el almacen
    assert storage.read(ruta) is not None
