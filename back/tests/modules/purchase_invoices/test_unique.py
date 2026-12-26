"""La base frena un numero de factura repetido del mismo proveedor, sin distinguir mayusculas
(decision del 2026-12-26). Los primeros tests van directo contra la base. Los de la carrera
simulan dos peticiones a la vez: la busqueda del servicio no encuentra la otra compra, asi quien
frena el duplicado es la base, como en el test del correo del usuario."""

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from app.modules.purchase_invoices import service as purchases_service
from app.modules.purchase_invoices.models import PurchaseInvoice
from tests.modules.purchase_invoices.test_router import (
    URL,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _purchase,
    _register,
)

REPETIDA = "Ya registraste la factura FAC-100 de este proveedor"


def _copy_of(session, invoice_id: int, **cambios) -> PurchaseInvoice:
    """Una compra nueva igual a otra, con los cambios dados, sin pasar por el servicio."""
    original = session.get(PurchaseInvoice, invoice_id)
    datos = original.model_dump(exclude={"id", "created_at", "updated_at"})
    datos.update(cambios)
    return PurchaseInvoice(**datos)


def _first_purchase(logged_in_client, session) -> dict:
    """Una compra FAC-100 del proveedor de prueba."""
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    return _register(logged_in_client, proveedor_id, [_line(pan)], numero_documento="FAC-100")


def test_number_repeated_for_the_same_supplier_is_rejected_by_the_database_ignoring_case(
    logged_in_client, session
):
    compra = _first_purchase(logged_in_client, session)

    session.add(_copy_of(session, compra["id"], numero_documento="fac-100"))

    with pytest.raises(IntegrityError) as error:
        session.flush()
    assert isinstance(error.value.orig, UniqueViolation)
    assert error.value.orig.diag.constraint_name == "uq_facturas_compra_empresa_tercero_numero"


def test_same_number_for_another_supplier_is_accepted_by_the_database(logged_in_client, session):
    compra = _first_purchase(logged_in_client, session)
    otro_proveedor = _create_proveedor(logged_in_client, nombre="Otro", documento="456")

    session.add(_copy_of(session, compra["id"], tercero_id=otro_proveedor))
    session.flush()


def test_create_purchase_when_two_requests_race_for_the_same_number_is_rejected(
    logged_in_client, session, monkeypatch
):
    compra = _first_purchase(logged_in_client, session)
    pan = _create_item(logged_in_client, session, nombre="Queso")
    monkeypatch.setattr(purchases_service, "_number_taken", lambda *args: False)
    compras_antes = len(session.exec(select(PurchaseInvoice)).all())

    response = logged_in_client.post(
        URL,
        json=_purchase(compra["tercero_id"], [_line(pan)], numero_documento="FAC-100"),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == REPETIDA
    assert len(session.exec(select(PurchaseInvoice)).all()) == compras_antes
    # La sesion sigue sirviendo despues del choque: otra factura del mismo proveedor se registra
    _register(logged_in_client, compra["tercero_id"], [_line(pan)], numero_documento="FAC-101")


def test_change_supplier_when_two_requests_race_for_the_same_number_is_rejected(
    logged_in_client, session, monkeypatch
):
    compra = _first_purchase(logged_in_client, session)
    otro_proveedor = _create_proveedor(logged_in_client, nombre="Otro", documento="456")
    pan = _create_item(logged_in_client, session, nombre="Queso")
    otra = _register(logged_in_client, otro_proveedor, [_line(pan)], numero_documento="FAC-100")
    monkeypatch.setattr(purchases_service, "_number_taken", lambda *args: False)

    # La del otro proveedor pasa al primero, que ya tiene una FAC-100
    response = logged_in_client.patch(
        f"{URL}/{otra['id']}",
        json={"tercero_id": compra["tercero_id"]},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == REPETIDA
    assert session.get(PurchaseInvoice, otra["id"]).tercero_id == otro_proveedor
