"""Historia 8d: editar el encabezado de una compra (numero de factura, proveedor y notas), sin
tocar las lineas, los totales, las existencias ni los pagos."""

from decimal import Decimal

import pytest
from sqlmodel import select

from app.modules.items import service as items_service
from app.modules.items.models import InventoryMovement
from app.modules.purchase_invoices import service as purchase_invoices_service
from app.modules.purchase_invoices.models import AccountPayablePayment, PurchaseInvoice
from app.modules.purchase_invoices.schemas import PurchaseInvoiceCreate, PurchaseInvoiceItemCreate
from app.modules.taxes.models import Tax
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from tests.modules.purchase_invoices.test_router import (
    THIRD_PARTIES_URL,
    THIRD_PARTY_DATA,
    URL,
    _cancel,
    _client,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _deleted_supplier,
    _inactive_supplier,
    _line,
    _other_company,
    _other_company_supplier,
    _register,
)


def _update(logged_in_client, invoice_id, **data):
    return logged_in_client.patch(
        f"{URL}/{invoice_id}", json=data, headers=_csrf_headers(logged_in_client)
    )


def _movements(session, invoice_id) -> list[tuple[str, Decimal]]:
    return [
        (movimiento.tipo, movimiento.cantidad)
        for movimiento in session.exec(
            select(InventoryMovement).where(
                InventoryMovement.origen == "compra", InventoryMovement.origen_id == invoice_id
            )
        ).all()
    ]


def _payments(session, invoice_id) -> list[tuple[Decimal, str]]:
    return [
        (pago.monto, pago.estado)
        for pago in session.exec(
            select(AccountPayablePayment).where(
                AccountPayablePayment.factura_compra_id == invoice_id
            )
        ).all()
    ]


def test_update_changes_supplier_and_notes_only(logged_in_client, session):
    uno = _create_proveedor(logged_in_client, nombre="Distribuidora Uno", documento="1")
    dos = _create_proveedor(logged_in_client, nombre="Distribuidora Dos", documento="2")
    pan = _create_item(logged_in_client, session)
    # 10 panes a $1.000, de contado: $10.000 pagados y 10 panes en el inventario
    compra = _register(
        logged_in_client, uno, [_line(pan, cantidad="10", costo_unitario="1000")], notas="Vieja"
    )

    response = _update(logged_in_client, compra["id"], tercero_id=dos, notas="Nueva")

    assert response.status_code == 200
    editada = response.json()
    assert editada["tercero_id"] == dos
    assert editada["proveedor_nombre"] == "Distribuidora Dos"
    assert editada["notas"] == "Nueva"
    # Lo demas queda como estaba, tambien el numero de factura
    for campo in (
        "numero_documento",
        "fecha",
        "condicion",
        "fecha_vencimiento",
        "estado",
        "subtotal",
        "total",
        "lineas",
    ):
        assert editada[campo] == compra[campo]
    assert _movements(session, compra["id"]) == [("entrada", Decimal("10"))]
    assert _payments(session, compra["id"]) == [(Decimal("10000"), "activo")]
    # La lista muestra lo nuevo
    assert logged_in_client.get(URL).json()[0]["proveedor_nombre"] == "Distribuidora Dos"


def test_update_ignores_number(logged_in_client, session):
    """El numero de factura no se edita: identifica la compra (decision 7 del 2026-12-18)."""
    uno = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, uno, [_line(pan)], numero_documento="FAC-100")

    response = _update(logged_in_client, compra["id"], numero_documento="FAC-999", notas="Otra")

    assert response.status_code == 200
    assert response.json()["numero_documento"] == "FAC-100"
    assert response.json()["notas"] == "Otra"


def _assert_unchanged(logged_in_client, compra):
    """La compra rechazada queda como estaba."""
    guardada = next(c for c in logged_in_client.get(URL).json() if c["id"] == compra["id"])
    assert guardada == compra


@pytest.mark.parametrize("cancelada", [False, True], ids=["activa", "cancelada"])
def test_update_rejects_new_supplier_that_already_has_the_number(
    logged_in_client, session, cancelada
):
    uno = _create_proveedor(logged_in_client, nombre="Distribuidora Uno", documento="1")
    dos = _create_proveedor(logged_in_client, nombre="Distribuidora Dos", documento="2")
    pan = _create_item(logged_in_client, session)
    # Dos tiene su FAC-100; la de Uno tambien se llama FAC-100, y eso esta bien mientras sea de Uno
    de_dos = _register(logged_in_client, dos, [_line(pan)], numero_documento="FAC-100")
    if cancelada:
        # El numero de una compra cancelada sigue ocupado (decision 3 de la 8k)
        _cancel(logged_in_client, de_dos["id"])
    compra = _register(logged_in_client, uno, [_line(pan)], numero_documento="FAC-100")

    response = _update(logged_in_client, compra["id"], tercero_id=dos)

    assert response.status_code == 422
    assert response.json()["message"] == "Ya registraste la factura FAC-100 de este proveedor"
    _assert_unchanged(logged_in_client, compra)


@pytest.mark.parametrize(
    ("crear_tercero", "status_code", "message"),
    [
        (_inactive_supplier, 422, "El proveedor Proveedor de prueba esta inactivo"),
        (_deleted_supplier, 404, "Proveedor con id {id} no encontrado"),
        (_other_company_supplier, 404, "Proveedor con id {id} no encontrado"),
        (_client, 422, "El tercero de la compra debe ser un proveedor"),
    ],
    ids=["inactivo", "eliminado", "de_otra_empresa", "cliente"],
)
def test_update_rejects_inactive_new_supplier(
    logged_in_client, session, crear_tercero, status_code, message
):
    uno = _create_proveedor(logged_in_client, nombre="Distribuidora Uno", documento="1")
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, uno, [_line(pan)])
    tercero_id = crear_tercero(logged_in_client, session)

    response = _update(logged_in_client, compra["id"], tercero_id=tercero_id)

    assert response.status_code == status_code
    assert response.json()["message"] == message.format(id=tercero_id)
    _assert_unchanged(logged_in_client, compra)


def test_update_keeps_current_supplier_even_if_inactive(logged_in_client, session):
    uno = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, uno, [_line(pan)])
    # Despues de registrar la compra, el proveedor se desactiva
    logged_in_client.patch(
        f"{THIRD_PARTIES_URL}/{uno}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    # El formulario manda el proveedor y las notas, tambien el proveedor que ya tenia
    response = _update(logged_in_client, compra["id"], tercero_id=uno, notas="Corregida")

    assert response.status_code == 200
    assert response.json()["notas"] == "Corregida"


def test_update_keeps_current_supplier_even_if_deleted(logged_in_client, session):
    # Historia 2g: eliminar el proveedor no impide corregir sus compras viejas
    uno = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, uno, [_line(pan)])
    eliminado = logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{uno}", headers=_csrf_headers(logged_in_client)
    )
    assert eliminado.status_code == 204

    # El formulario manda el proveedor y las notas, tambien el proveedor que ya tenia
    response = _update(logged_in_client, compra["id"], tercero_id=uno, notas="Corregida")

    assert response.status_code == 200
    assert response.json()["notas"] == "Corregida"
    assert response.json()["tercero_id"] == uno


def test_update_rejects_cancelled_purchase(logged_in_client, session):
    uno = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, uno, [_line(pan)], notas="Vieja")
    compra = _cancel(logged_in_client, compra["id"]).json()

    response = _update(logged_in_client, compra["id"], notas="Nueva")

    assert response.status_code == 422
    assert response.json()["message"] == "Solo se puede editar una compra activa"
    _assert_unchanged(logged_in_client, compra)


def test_update_purchase_of_other_company_returns_404(logged_in_client, session):
    otra_empresa = _other_company(session)
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_proveedor = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="proveedor", nombre="Proveedor Ajeno", **THIRD_PARTY_DATA),
    )
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    ajena = purchase_invoices_service.create_purchase_invoice(
        session,
        otra_empresa.id,
        PurchaseInvoiceCreate(
            tercero_id=ajeno_proveedor.id,
            numero_documento="AJENA-1",
            condicion="contado",
            impuestos_total=Decimal(0),
            lineas=[
                PurchaseInvoiceItemCreate(
                    item_id=ajeno_item.id, cantidad=Decimal(1), unidad="und", costo_unitario=Decimal(1000)
                )
            ],
        ),
    )

    response = _update(logged_in_client, ajena.id, notas="Mia")

    assert response.status_code == 404
    session.refresh(session.get(PurchaseInvoice, ajena.id))
    assert session.get(PurchaseInvoice, ajena.id).notas == ""


def test_update_rejects_notes_longer_than_their_column(logged_in_client, session):
    uno = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, uno, [_line(pan)])

    response = _update(logged_in_client, compra["id"], notas="x" * 256)

    assert response.status_code == 422
    assert response.json()["message"] == "Las notas no pueden tener mas de 255 caracteres"
    _assert_unchanged(logged_in_client, compra)
