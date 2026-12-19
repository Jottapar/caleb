"""Historia 8e: eliminar una compra cancelada. Es un borrado logico que la oculta de la lista; no
toca existencias ni pagos (cancelar ya los devolvio) y su numero sigue ocupado."""

from decimal import Decimal

import pytest
from sqlmodel import select

from app.modules.purchase_invoices.models import AccountPayablePayment, PurchaseInvoice
from tests.modules.purchase_invoices.test_router import (
    URL,
    _cancel,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _other_company,
    _purchase,
    _register,
    _stock,
)


def _delete(logged_in_client, invoice_id):
    return logged_in_client.delete(f"{URL}/{invoice_id}", headers=_csrf_headers(logged_in_client))


def _payment_states(session, invoice_id) -> list[str]:
    return [
        pago.estado
        for pago in session.exec(
            select(AccountPayablePayment).where(
                AccountPayablePayment.factura_compra_id == invoice_id
            )
        ).all()
    ]


def _cancelled_purchase(logged_in_client, session) -> dict:
    """Una compra de contado de 10 panes, cancelada: los panes salieron y el pago quedo anulado."""
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )
    assert _cancel(logged_in_client, compra["id"]).status_code == 200
    return compra


def test_delete_cancelled_purchase_hides_it_from_the_list(logged_in_client, session):
    compra = _cancelled_purchase(logged_in_client, session)

    response = _delete(logged_in_client, compra["id"])

    assert response.status_code == 204
    assert logged_in_client.get(URL).json() == []
    # Cancelar ya devolvio lo que entro y anulo el pago: eliminar no toca nada mas
    assert _stock(logged_in_client, "Pan") == Decimal("0")
    assert _payment_states(session, compra["id"]) == ["anulado"]


def test_delete_rejects_active_purchase(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _delete(logged_in_client, compra["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "Solo se puede eliminar una compra cancelada; primero cancelala"
    )
    assert [en_lista["id"] for en_lista in logged_in_client.get(URL).json()] == [compra["id"]]
    assert _stock(logged_in_client, "Pan") == Decimal("10")


@pytest.mark.parametrize(
    "accion",
    [
        lambda client, invoice_id: client.patch(
            f"{URL}/{invoice_id}", json={"notas": "Nueva"}, headers=_csrf_headers(client)
        ),
        lambda client, invoice_id: _cancel(client, invoice_id),
        lambda client, invoice_id: _delete(client, invoice_id),
    ],
    ids=["editar", "cancelar", "eliminar"],
)
def test_deleted_purchase_cannot_be_updated_cancelled_or_deleted_again(
    logged_in_client, session, accion
):
    compra = _cancelled_purchase(logged_in_client, session)
    _delete(logged_in_client, compra["id"])

    response = accion(logged_in_client, compra["id"])

    # Para la API una compra eliminada no existe
    assert response.status_code == 404


def test_delete_purchase_of_other_company_returns_404(logged_in_client, session):
    compra = _cancelled_purchase(logged_in_client, session)
    # La compra pasa a otra empresa: quien esta logueado no la ve
    invoice = session.get(PurchaseInvoice, compra["id"])
    invoice.empresa_id = _other_company(session).id
    session.add(invoice)
    session.commit()

    response = _delete(logged_in_client, compra["id"])

    assert response.status_code == 404
    assert session.get(PurchaseInvoice, compra["id"]).deleted_at is None


def test_deleted_purchase_number_stays_taken(logged_in_client, session):
    compra = _cancelled_purchase(logged_in_client, session)
    _delete(logged_in_client, compra["id"])

    # Otra vez la FAC-100 del mismo proveedor
    response = logged_in_client.post(
        URL,
        json=_purchase(compra["tercero_id"], [_line({"id": compra["lineas"][0]["item_id"]})]),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya registraste la factura FAC-100 de este proveedor"


def test_fcc_consecutive_counts_deleted_purchases(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    # La primera sin numero recibe FCC0001; se cancela y se elimina
    primera = _register(logged_in_client, proveedor_id, [_line(pan)], numero_documento="")
    assert primera["numero_documento"] == "FCC0001"
    _cancel(logged_in_client, primera["id"])
    _delete(logged_in_client, primera["id"])

    segunda = _register(logged_in_client, proveedor_id, [_line(pan)], numero_documento="")

    # El FCC0001 sigue ocupado: la siguiente es FCC0002
    assert segunda["numero_documento"] == "FCC0002"
