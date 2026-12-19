"""Historia 9b: abonos a proveedores. Solo a una compra activa, a credito y con deuda; la fecha la
pone el backend con el dia de hoy en Colombia y la deuda baja sola (se calcula, no se guarda)."""

from datetime import timedelta
from decimal import Decimal

import pytest
from sqlmodel import select

from app.modules.items import service as items_service
from app.modules.purchase_invoices import service as purchase_invoices_service
from app.modules.purchase_invoices.models import AccountPayablePayment
from app.modules.purchase_invoices.schemas import PurchaseInvoiceCreate, PurchaseInvoiceItemCreate
from app.modules.taxes.models import Tax
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from tests.modules.purchase_invoices.test_router import (
    THIRD_PARTY_DATA,
    URL,
    _cancel,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _other_company,
    _register,
    _today_in_colombia,
)


def _credit_purchase(logged_in_client, session) -> dict:
    """Una compra a credito de $10.000 (10 panes a $1.000), sin abonos."""
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    return _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento=(_today_in_colombia() + timedelta(days=30)).isoformat(),
    )


def _pay(logged_in_client, invoice_id, **body):
    return logged_in_client.post(
        f"{URL}/{invoice_id}/payments", json=body, headers=_csrf_headers(logged_in_client)
    )


def _payment_rows(session, invoice_id) -> list[AccountPayablePayment]:
    """Los pagos de la compra tal como quedaron en la tabla, del primero al ultimo."""
    return session.exec(
        select(AccountPayablePayment)
        .where(AccountPayablePayment.factura_compra_id == invoice_id)
        .order_by(AccountPayablePayment.id)
    ).all()


def test_register_payment_saves_it_with_today_date_and_lowers_balance(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)

    response = _pay(logged_in_client, compra["id"], monto="2500")

    assert response.status_code == 201
    abonada = response.json()
    # Debia $10.000 y abono $2.500: quedan $7.500
    assert abonada["pagado"] == "2500.00"
    assert abonada["saldo"] == "7500.00"
    assert abonada["pagos"] == [
        {"fecha": _today_in_colombia().isoformat(), "monto": "2500.00", "falta": "7500.00"}
    ]


def test_register_payment_accepts_cents(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)

    response = _pay(logged_in_client, compra["id"], monto="1234.56")

    assert response.status_code == 201
    # $10.000 - $1.234,56
    assert response.json()["saldo"] == "8765.44"


def test_register_payment_saves_its_note_or_empty_when_missing(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)

    _pay(logged_in_client, compra["id"], monto="1000", nota="Le pague por Nequi")
    _pay(logged_in_client, compra["id"], monto="2000")

    assert [pago.nota for pago in _payment_rows(session, compra["id"])] == [
        "Le pague por Nequi",
        "",
    ]


def _assert_rejected(session, response, invoice_id, status_code=422, message=None):
    """El abono se rechazo y no quedo ningun pago en la compra."""
    assert response.status_code == status_code
    if message:
        assert response.json()["message"] == message
    assert _payment_rows(session, invoice_id) == []


def test_register_payment_rejects_note_longer_than_255(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)

    response = _pay(logged_in_client, compra["id"], monto="1000", nota="a" * 256)

    _assert_rejected(
        session, response, compra["id"], message="La nota no puede tener mas de 255 caracteres"
    )


def test_register_payment_rejects_amount_greater_than_balance(logged_in_client, session):
    # Debe $10.000
    compra = _credit_purchase(logged_in_client, session)

    response = _pay(logged_in_client, compra["id"], monto="10000.01")

    _assert_rejected(
        session,
        response,
        compra["id"],
        message="El abono no puede ser mayor que la deuda de la compra",
    )


@pytest.mark.parametrize("monto", ["0", "-100"])
def test_register_payment_rejects_zero_or_negative_amount(logged_in_client, session, monto):
    compra = _credit_purchase(logged_in_client, session)

    response = _pay(logged_in_client, compra["id"], monto=monto)

    _assert_rejected(session, response, compra["id"], message="El abono debe ser mayor que 0")


@pytest.mark.parametrize("monto", ["20.000", "10.100"])
def test_register_payment_with_more_than_two_written_decimals_explains_thousands(
    logged_in_client, session, monto
):
    # "20.000" casi siempre quiso decir veinte mil: se rechaza aunque los decimales sean ceros
    compra = _credit_purchase(logged_in_client, session)

    response = _pay(logged_in_client, compra["id"], monto=monto)

    _assert_rejected(
        session,
        response,
        compra["id"],
        message="Escribe el monto sin puntos de miles, por ejemplo 20000",
    )


def test_register_payment_rejects_cancelled_purchase(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)
    assert _cancel(logged_in_client, compra["id"]).status_code == 200

    response = _pay(logged_in_client, compra["id"], monto="1000")

    _assert_rejected(
        session,
        response,
        compra["id"],
        message="Solo se puede abonar a una compra activa a credito",
    )


def test_register_payment_rejects_cash_purchase(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    # De contado: nace pagada, con su pago automatico por el total
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _pay(logged_in_client, compra["id"], monto="1000")

    assert response.status_code == 422
    assert response.json()["message"] == "Solo se puede abonar a una compra activa a credito"
    # Solo sigue el pago de contado: el abono no se guardo
    assert [pago.monto for pago in _payment_rows(session, compra["id"])] == [Decimal("10000.00")]


def test_register_payment_returns_404_for_deleted_purchase(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)
    assert _cancel(logged_in_client, compra["id"]).status_code == 200
    borrado = logged_in_client.delete(
        f"{URL}/{compra['id']}", headers=_csrf_headers(logged_in_client)
    )
    assert borrado.status_code == 204

    response = _pay(logged_in_client, compra["id"], monto="1000")

    # Para la API una compra eliminada no existe (historia 8e)
    _assert_rejected(session, response, compra["id"], status_code=404)


def test_register_payment_returns_404_for_other_company_purchase(logged_in_client, session):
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
            condicion="credito",
            fecha_vencimiento=_today_in_colombia() + timedelta(days=30),
            impuestos_total=Decimal(0),
            lineas=[
                PurchaseInvoiceItemCreate(
                    item_id=ajeno_item.id, cantidad=Decimal(1), unidad="und", costo_unitario=Decimal(1000)
                )
            ],
        ),
    )

    response = _pay(logged_in_client, ajena.id, monto="500")

    _assert_rejected(session, response, ajena.id, status_code=404)


def test_payment_that_covers_the_debt_keeps_purchase_in_accounts_payable_with_zero_balance(
    logged_in_client, session
):
    compra = _credit_purchase(logged_in_client, session)
    _pay(logged_in_client, compra["id"], monto="4000")

    response = _pay(logged_in_client, compra["id"], monto="6000")

    # Debia $10.000: tras $4.000 y $6.000 no falta nada
    assert response.json()["pagos"][-1]["falta"] == "0.00"
    # Pagada del todo, sigue en la lista: el front la muestra como «Pagado»
    cuentas = logged_in_client.get(f"{URL}/accounts-payable").json()
    assert [(cuenta["id"], cuenta["saldo"]) for cuenta in cuentas] == [(compra["id"], "0.00")]
    # Ya no debe nada: otro abono se rechaza
    otro = _pay(logged_in_client, compra["id"], monto="1")
    assert otro.status_code == 422
    assert otro.json()["message"] == "El abono no puede ser mayor que la deuda de la compra"


def test_register_payment_requires_authentication(client):
    response = client.post(f"{URL}/1/payments", json={"monto": "1000"})

    assert response.status_code == 401
