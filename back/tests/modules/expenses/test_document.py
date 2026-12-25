from datetime import datetime
from io import BytesIO
from zoneinfo import ZoneInfo

import pytest
from PIL import Image
from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.expenses.models import Expense
from app.modules.users import service as users_service
from tests.modules.expenses.test_router import (
    _create_third_party,
    _csrf_headers,
    _expense,
    _list,
    _post,
)

URL = "/api/v1/expenses"
# Un PDF minimo: lo que lo identifica es que sus bytes empiezan con la firma %PDF-
PDF = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"


def _image(width: int, height: int, formato: str = "PNG") -> bytes:
    """Los bytes de una imagen de color liso, del tamano y formato pedidos."""
    buffer = BytesIO()
    Image.new("RGB", (width, height), "red").save(buffer, formato)
    return buffer.getvalue()


def _create_expense(logged_in_client) -> dict:
    acreedor_id = _create_third_party(logged_in_client)
    return _post(logged_in_client, _expense(logged_in_client, acreedor_id)).json()


def _upload(logged_in_client, expense_id, contenido: bytes, nombre="factura.pdf", tipo="application/pdf"):
    return logged_in_client.put(
        f"{URL}/{expense_id}/document",
        files={"file": (nombre, contenido, tipo)},
        headers=_csrf_headers(logged_in_client),
    )


def _gasto(logged_in_client, expense_id) -> dict:
    return next(g for g in _list(logged_in_client) if g["id"] == expense_id)


def test_uploaded_pdf_can_be_downloaded_as_is(logged_in_client, storage):
    gasto = _create_expense(logged_in_client)

    subida = _upload(logged_in_client, gasto["id"], PDF)

    assert subida.status_code == 204
    descarga = logged_in_client.get(f"{URL}/{gasto['id']}/document")
    assert descarga.status_code == 200
    assert descarga.headers["content-type"] == "application/pdf"
    assert descarga.content == PDF


@pytest.mark.parametrize(
    ("formato", "nombre", "tipo"),
    [("JPEG", "factura.jpg", "image/jpeg"), ("PNG", "factura.png", "image/png")],
)
def test_uploaded_jpg_or_png_can_be_downloaded(logged_in_client, storage, formato, nombre, tipo):
    gasto = _create_expense(logged_in_client)

    subida = _upload(logged_in_client, gasto["id"], _image(300, 400, formato), nombre, tipo)

    assert subida.status_code == 204
    descarga = logged_in_client.get(f"{URL}/{gasto['id']}/document")
    assert descarga.headers["content-type"] == tipo
    assert Image.open(BytesIO(descarga.content)).size == (300, 400)


def test_document_is_saved_in_the_company_expenses_folder(logged_in_client, session, storage):
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    gasto = _create_expense(logged_in_client)

    _upload(logged_in_client, gasto["id"], PDF)

    ruta = _gasto(logged_in_client, gasto["id"])["adjunto_ruta"]
    assert ruta.startswith(f"empresas/panaderia-luna-{empresa.id}/gastos/{gasto['id']}-")
    assert ruta.endswith(".pdf")
    assert storage.read(ruta) == PDF


def test_big_image_is_shrunk_to_1600_on_its_longest_side(logged_in_client, storage):
    gasto = _create_expense(logged_in_client)

    _upload(logged_in_client, gasto["id"], _image(2000, 4000), "factura.png", "image/png")

    descarga = logged_in_client.get(f"{URL}/{gasto['id']}/document")
    assert Image.open(BytesIO(descarga.content)).size == (800, 1600)


@pytest.mark.parametrize(
    ("contenido", "nombre", "tipo"),
    [
        (_image(50, 50, "GIF"), "factura.gif", "image/gif"),
        (b"no soy un pdf", "factura.pdf", "application/pdf"),
    ],
    ids=["gif", "texto_que_dice_ser_pdf"],
)
def test_a_file_that_is_not_jpg_png_or_pdf_is_rejected(
    logged_in_client, storage, contenido, nombre, tipo
):
    gasto = _create_expense(logged_in_client)

    response = _upload(logged_in_client, gasto["id"], contenido, nombre, tipo)

    assert response.status_code == 422
    assert response.json()["message"] == "El documento debe ser JPG, PNG, WebP o PDF"
    assert _gasto(logged_in_client, gasto["id"])["adjunto_ruta"] == ""


def test_a_pdf_over_5_mb_is_rejected(logged_in_client, storage):
    gasto = _create_expense(logged_in_client)
    pesado = PDF + b"\x00" * (5 * 1024 * 1024)

    response = _upload(logged_in_client, gasto["id"], pesado)

    assert response.status_code == 422
    assert response.json()["message"] == "El documento no puede pesar mas de 5 MB"
    assert _gasto(logged_in_client, gasto["id"])["adjunto_ruta"] == ""


def test_list_shows_which_expenses_have_a_document(logged_in_client, storage):
    acreedor_id = _create_third_party(logged_in_client)
    con = _post(
        logged_in_client, _expense(logged_in_client, acreedor_id, numero_documento="CON")
    ).json()
    sin = _post(
        logged_in_client, _expense(logged_in_client, acreedor_id, numero_documento="SIN")
    ).json()

    _upload(logged_in_client, con["id"], PDF)

    assert _gasto(logged_in_client, con["id"])["adjunto_ruta"] != ""
    assert _gasto(logged_in_client, sin["id"])["adjunto_ruta"] == ""


def test_get_document_returns_404_when_the_expense_has_none(logged_in_client):
    gasto = _create_expense(logged_in_client)

    response = logged_in_client.get(f"{URL}/{gasto['id']}/document")

    assert response.status_code == 404


def test_another_company_cannot_see_or_upload_my_expense_document(logged_in_client, session, storage):
    gasto = _create_expense(logged_in_client)
    _upload(logged_in_client, gasto["id"], PDF)
    ruta = _gasto(logged_in_client, gasto["id"])["adjunto_ruta"]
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

    assert logged_in_client.get(f"{URL}/{gasto['id']}/document").status_code == 404
    assert _upload(logged_in_client, gasto["id"], PDF).status_code == 404
    # El documento sigue intacto en el almacen
    assert storage.read(ruta) == PDF


def test_a_document_cannot_be_attached_to_a_deleted_expense(logged_in_client, session, storage):
    gasto = _create_expense(logged_in_client)
    # Eliminar un gasto es la 10d: aqui se marca a mano, como lo dejaria el borrado logico
    fila = session.get(Expense, gasto["id"])
    fila.deleted_at = datetime.now(ZoneInfo("UTC"))
    session.add(fila)
    session.flush()

    response = _upload(logged_in_client, gasto["id"], PDF)

    assert response.status_code == 404


# ---------- Cambiar y quitar (historia 10k) ----------


def _remove(logged_in_client, expense_id):
    return logged_in_client.delete(
        f"{URL}/{expense_id}/document", headers=_csrf_headers(logged_in_client)
    )


def test_replacing_the_document_deletes_the_previous_file(logged_in_client, storage):
    gasto = _create_expense(logged_in_client)
    _upload(logged_in_client, gasto["id"], PDF)
    ruta_vieja = _gasto(logged_in_client, gasto["id"])["adjunto_ruta"]

    subida = _upload(logged_in_client, gasto["id"], _image(300, 400), "nueva.png", "image/png")

    assert subida.status_code == 204
    ruta_nueva = _gasto(logged_in_client, gasto["id"])["adjunto_ruta"]
    assert ruta_nueva != ruta_vieja
    assert ruta_nueva.endswith(".png")
    assert storage.read(ruta_vieja) is None
    descarga = logged_in_client.get(f"{URL}/{gasto['id']}/document")
    assert descarga.headers["content-type"] == "image/png"


def test_a_rejected_replacement_keeps_the_previous_document(logged_in_client, storage):
    gasto = _create_expense(logged_in_client)
    _upload(logged_in_client, gasto["id"], PDF)
    ruta = _gasto(logged_in_client, gasto["id"])["adjunto_ruta"]

    response = _upload(logged_in_client, gasto["id"], b"no soy un pdf")

    assert response.status_code == 422
    assert _gasto(logged_in_client, gasto["id"])["adjunto_ruta"] == ruta
    assert storage.read(ruta) == PDF


def test_removing_the_document_deletes_the_file_and_leaves_it_without_document(
    logged_in_client, storage
):
    gasto = _create_expense(logged_in_client)
    _upload(logged_in_client, gasto["id"], PDF)
    ruta = _gasto(logged_in_client, gasto["id"])["adjunto_ruta"]

    response = _remove(logged_in_client, gasto["id"])

    assert response.status_code == 204
    assert _gasto(logged_in_client, gasto["id"])["adjunto_ruta"] == ""
    assert storage.read(ruta) is None
    assert logged_in_client.get(f"{URL}/{gasto['id']}/document").status_code == 404


def test_removing_when_there_is_no_document_does_nothing(logged_in_client, storage):
    gasto = _create_expense(logged_in_client)

    response = _remove(logged_in_client, gasto["id"])

    assert response.status_code == 204
    assert _gasto(logged_in_client, gasto["id"])["adjunto_ruta"] == ""


def test_another_company_cannot_change_or_remove_my_expense_document(
    logged_in_client, session, storage
):
    gasto = _create_expense(logged_in_client)
    _upload(logged_in_client, gasto["id"], PDF)
    ruta = _gasto(logged_in_client, gasto["id"])["adjunto_ruta"]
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

    cambio = _upload(logged_in_client, gasto["id"], _image(50, 50), "otra.png", "image/png")

    assert cambio.status_code == 404
    assert _remove(logged_in_client, gasto["id"]).status_code == 404
    # El documento sigue intacto en el almacen y en el gasto
    assert storage.read(ruta) == PDF
    assert session.get(Expense, gasto["id"]).adjunto_ruta == ruta


def test_a_document_cannot_be_removed_from_a_deleted_expense(logged_in_client, session, storage):
    gasto = _create_expense(logged_in_client)
    _upload(logged_in_client, gasto["id"], PDF)
    ruta = _gasto(logged_in_client, gasto["id"])["adjunto_ruta"]
    # Eliminar un gasto es la 10d: aqui se marca a mano, como lo dejaria el borrado logico
    fila = session.get(Expense, gasto["id"])
    fila.deleted_at = datetime.now(ZoneInfo("UTC"))
    session.add(fila)
    session.flush()

    response = _remove(logged_in_client, gasto["id"])

    assert response.status_code == 404
    assert storage.read(ruta) == PDF
