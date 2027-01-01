from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlmodel import select

from app.core import dates
from app.modules.banks.models import Bank
from app.modules.companies.models import Company
from app.modules.items import service as items_service
from app.modules.items.models import InventoryMovement
from app.modules.receipts import service as receipts_service
from app.modules.receipts.models import (
    AccountReceivablePayment,
    Receipt,
    ReceiptItemLine,
    ReceiptSheetLine,
)
from app.modules.receipts.schemas import ReceiptItemLineCreate
from app.modules.taxes.models import Tax
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from app.modules.users.models import User
from tests.modules.receipts.conftest import EMAIL, PASSWORD
from tests.items_list import all_items
from tests.sheets_list import all_sheets

URL = "/api/v1/receipts"
ITEMS_URL = "/api/v1/items"
THIRD_PARTIES_URL = "/api/v1/third-parties"
# Los campos obligatorios de un tercero; cada test cambia solo tipo y nombre.
THIRD_PARTY_DATA = {
    "documento": "123",
    "email": "tercero@example.com",
    "telefono": "3001234567",
    "direccion": "Calle 1 # 2-3",
}


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _sin_impuesto_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return (
        session.exec(select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id))
        .one()
        .id
    )


def _create_cliente(logged_in_client) -> int:
    response = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={"tipo": "cliente", "nombre": "Cliente de prueba", **THIRD_PARTY_DATA},
        headers=_csrf_headers(logged_in_client),
    )
    return response.json()["id"]


def _create_item(logged_in_client, session, **overrides) -> dict:
    payload = {
        "nombre": "Pan",
        "contenido": "1",
        "impuesto_id": _sin_impuesto_id(session),
        "precio_venta": "5000",
        "costo": "2000",
        "cantidad_inicial": "10",
        "sin_codigo_fabricante": "codigo_fabricante" not in overrides,
    }
    payload.update(overrides)
    payload.setdefault("unidad_inicial", payload.get("unidad", "und"))
    payload.setdefault("unidad_venta", payload.get("unidad", "und"))
    response = logged_in_client.post(ITEMS_URL, json=payload, headers=_csrf_headers(logged_in_client))
    return response.json()


def test_create_receipt_returns_201_with_generated_number_and_totals(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    body = response.json()
    assert body["numero"] == "R-0001"
    assert body["subtotal"] == "10000.00"
    assert body["impuestos_total"] == "0.00"
    assert body["total"] == "10000.00"


def test_create_receipt_decreases_item_stock(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="10")

    logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "3", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    existencias = {
        producto["nombre"]: producto["existencias"]
        for producto in all_items(logged_in_client)
    }
    assert existencias["Pan"] == "7.0000"


def test_create_receipt_registers_automatic_payment_for_full_total(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    receipt_id = response.json()["id"]
    pago = session.exec(
        select(AccountReceivablePayment).where(AccountReceivablePayment.recibo_id == receipt_id)
    ).one()
    assert str(pago.monto) == response.json()["total"]


def test_create_receipt_rejects_empty_lines(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)

    response = logged_in_client.post(
        URL,
        json={"tercero_id": cliente_id, "lineas": []},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_receipt_rejects_item_not_marked_for_sale(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, se_vende=False, es_insumo=True)

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_receipt_rejects_quantity_greater_than_available_stock(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="2")

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "5", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_list_receipts_returns_only_current_company_with_number(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        precio_venta=Decimal("1000"),
        cantidad_inicial=Decimal("5"),
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    ajeno_tercero = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="cliente", nombre="Cliente Ajeno", **THIRD_PARTY_DATA),
    )
    receipts_service.create_receipt(
        session,
        empresa_id=otra_empresa.id,
        tercero_id=ajeno_tercero.id,
        lineas=[
            ReceiptItemLineCreate(
                item_id=ajeno_item.id,
                unidad=ajeno_item.unidad_venta,
                cantidad=Decimal("1"),
                precio_unitario=ajeno_item.precio_venta,
            )
        ],
    )

    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.get(URL)

    assert response.status_code == 200
    recibos = response.json()
    assert len(recibos) == 1
    assert recibos[0]["numero"] == "R-0001"


def test_create_receipt_rejects_unknown_third_party(logged_in_client, session):
    item = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": 99999,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


def test_create_receipt_rejects_third_party_of_type_proveedor(logged_in_client, session):
    item = _create_item(logged_in_client, session)
    proveedor = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={"tipo": "proveedor", "nombre": "Proveedor de prueba", **THIRD_PARTY_DATA},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": proveedor["id"],
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El tercero del recibo debe ser un cliente"


def test_create_receipt_rejects_creditor(logged_in_client, session):
    # Historia 2m: a un acreedor se le paga un gasto, nunca se le vende.
    item = _create_item(logged_in_client, session)
    acreedor = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={"tipo": "acreedor", "nombre": "Acreedor de prueba", **THIRD_PARTY_DATA},
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": acreedor["id"],
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El tercero del recibo debe ser un cliente"


def test_create_receipt_rejects_item_from_other_company(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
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

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": ajeno_item.id, "unidad": ajeno_item.unidad_venta, "cantidad": "1", "precio_unitario": str(ajeno_item.precio_venta)}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


def test_get_receipt_returns_detail_with_lines(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    created = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.get(f"{URL}/{created['id']}")

    assert response.status_code == 200
    body = response.json()
    assert len(body["lineas"]) == 1
    assert body["lineas"][0]["descripcion"] == "Pan"
    assert body["lineas"][0]["cantidad"] == "2.0000"


def test_get_receipt_from_other_company_returns_404(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        precio_venta=Decimal("1000"),
        cantidad_inicial=Decimal("5"),
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    ajeno_tercero = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="cliente", nombre="Cliente Ajeno", **THIRD_PARTY_DATA),
    )
    ajeno_recibo = receipts_service.create_receipt(
        session,
        empresa_id=otra_empresa.id,
        tercero_id=ajeno_tercero.id,
        lineas=[
            ReceiptItemLineCreate(
                item_id=ajeno_item.id,
                unidad=ajeno_item.unidad_venta,
                cantidad=Decimal("1"),
                precio_unitario=ajeno_item.precio_venta,
            )
        ],
    )

    response = logged_in_client.get(f"{URL}/{ajeno_recibo.id}")

    assert response.status_code == 404


def test_create_receipt_requires_authentication(client):
    response = client.post(
        URL,
        json={
            "tercero_id": 1,
            "lineas": [
                {"item_id": 1, "unidad": "und", "cantidad": "1", "precio_unitario": "1000"}
            ],
        },
    )

    assert response.status_code == 401


def test_cancel_receipt_reverts_stock_and_cancels_payment(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="10")
    created = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "3", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.post(
        f"{URL}/{created['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    assert response.json()["estado"] == "anulado"
    existencias = {
        producto["nombre"]: producto["existencias"]
        for producto in all_items(logged_in_client)
    }
    assert existencias["Pan"] == "10.0000"
    pago = session.exec(
        select(AccountReceivablePayment).where(AccountReceivablePayment.recibo_id == created["id"])
    ).one()
    assert pago.estado == "anulado"


def test_cancel_receipt_already_cancelled_rejects(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    created = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()
    logged_in_client.post(f"{URL}/{created['id']}/cancel", headers=_csrf_headers(logged_in_client))

    response = logged_in_client.post(
        f"{URL}/{created['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_cancel_receipt_from_other_company_returns_404(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        precio_venta=Decimal("1000"),
        cantidad_inicial=Decimal("5"),
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    ajeno_tercero = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="cliente", nombre="Cliente Ajeno", **THIRD_PARTY_DATA),
    )
    ajeno_recibo = receipts_service.create_receipt(
        session,
        empresa_id=otra_empresa.id,
        tercero_id=ajeno_tercero.id,
        lineas=[
            ReceiptItemLineCreate(
                item_id=ajeno_item.id,
                unidad=ajeno_item.unidad_venta,
                cantidad=Decimal("1"),
                precio_unitario=ajeno_item.precio_venta,
            )
        ],
    )

    response = logged_in_client.post(
        f"{URL}/{ajeno_recibo.id}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 404


def test_cancel_receipt_requires_authentication(client):
    response = client.post(f"{URL}/1/cancel")

    assert response.status_code == 401


def test_create_credit_receipt_does_not_register_payment(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="10")

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "condicion": "credito",
            "fecha_vencimiento": "2026-12-01",
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "3", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    receipt_id = response.json()["id"]
    pago = session.exec(
        select(AccountReceivablePayment).where(AccountReceivablePayment.recibo_id == receipt_id)
    ).first()
    assert pago is None
    existencias = {
        producto["nombre"]: producto["existencias"]
        for producto in all_items(logged_in_client)
    }
    assert existencias["Pan"] == "7.0000"


def test_create_credit_receipt_requires_fecha_vencimiento(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "condicion": "credito",
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_contado_receipt_has_zero_balance(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.json()["saldo"] == "0.00"


def test_accounts_receivable_lists_only_credit_receipts(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="20")
    logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )
    credito = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "condicion": "credito",
            "fecha_vencimiento": "2026-12-01",
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.get(f"{URL}/accounts-receivable")

    assert response.status_code == 200
    cuentas = response.json()
    assert len(cuentas) == 1
    assert cuentas[0]["id"] == credito["id"]
    assert cuentas[0]["saldo"] == credito["total"]
    assert cuentas[0]["fecha_vencimiento"] == "2026-12-01"


def test_accounts_receivable_returns_only_current_company(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        precio_venta=Decimal("1000"),
        cantidad_inicial=Decimal("5"),
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    ajeno_tercero = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="cliente", nombre="Cliente Ajeno", **THIRD_PARTY_DATA),
    )
    receipts_service.create_receipt(
        session,
        empresa_id=otra_empresa.id,
        tercero_id=ajeno_tercero.id,
        condicion="credito",
        fecha_vencimiento=date(2026, 12, 1),
        lineas=[
            ReceiptItemLineCreate(
                item_id=ajeno_item.id,
                unidad=ajeno_item.unidad_venta,
                cantidad=Decimal("1"),
                precio_unitario=ajeno_item.precio_venta,
            )
        ],
    )

    response = logged_in_client.get(f"{URL}/accounts-receivable")

    assert response.status_code == 200
    assert response.json() == []


def test_accounts_receivable_requires_authentication(client):
    response = client.get(f"{URL}/accounts-receivable")

    assert response.status_code == 401


# ---------- Resumen de pago (historia 5c) ----------


def test_credit_receipt_in_accounts_receivable_returns_zero_paid_and_full_balance(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    # 2 panes de $5.000: total $10.000
    item = _create_item(logged_in_client, session, precio_venta="5000")
    logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "condicion": "credito",
            "fecha_vencimiento": "2026-12-01",
            "lineas": [{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": "5000"}],
        },
        headers=_csrf_headers(logged_in_client),
    )

    cuenta = logged_in_client.get(f"{URL}/accounts-receivable").json()[0]

    # Sin abonos todavia: no se ha pagado nada y se debe todo
    assert cuenta["total"] == "10000.00"
    assert cuenta["pagado"] == "0.00"
    assert cuenta["saldo"] == "10000.00"


def test_cash_receipt_returns_paid_equal_to_total(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, precio_venta="5000")

    # De contado (la condicion por defecto de la API): 2 panes de $5.000, pagados al vender
    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": "5000"}],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.json()["pagado"] == "10000.00"
    assert response.json()["saldo"] == "0.00"


def test_cancelled_receipt_does_not_count_cancelled_payments_as_paid(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, precio_venta="5000")
    created = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": "5000"}],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    response = logged_in_client.post(
        f"{URL}/{created['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    # El pago de contado quedo anulado: ya no cuenta como pagado
    assert response.json()["pagado"] == "0.00"


def test_accounts_receivable_returns_active_payments_oldest_first_with_remaining_balance(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, precio_venta="5000")
    credito = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "condicion": "credito",
            "fecha_vencimiento": "2026-12-31",
            "lineas": [{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": "5000"}],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()
    empresa_id = session.get(Receipt, credito["id"]).empresa_id
    # Todavia no hay forma de abonar por la API (historia 6): los pagos se crean en la base.
    # Se crean desordenados para probar que el orden sale de la fecha.
    for monto, fecha, estado in [
        ("2000.00", date(2026, 12, 5), "activo"),
        ("3000.00", date(2026, 12, 1), "activo"),
        ("1000.00", date(2026, 12, 3), "anulado"),
    ]:
        session.add(
            AccountReceivablePayment(
                empresa_id=empresa_id,
                recibo_id=credito["id"],
                monto=Decimal(monto),
                fecha=fecha,
                estado=estado,
                medio="Efectivo",
            )
        )
    session.flush()

    cuenta = logged_in_client.get(f"{URL}/accounts-receivable").json()[0]

    # Total $10.000: tras el abono de $3.000 faltan $7.000, y tras el de $2.000, $5.000.
    # El anulado no aparece ni cuenta.
    sin_banco = {"medio": "Efectivo", "numero_cuenta": "", "referencia": ""}
    assert cuenta["pagos"] == [
        {"fecha": "2026-12-01", "monto": "3000.00", "falta": "7000.00", **sin_banco},
        {"fecha": "2026-12-05", "monto": "2000.00", "falta": "5000.00", **sin_banco},
    ]


# ---------- Fichas tecnicas en el recibo ----------
SHEETS_URL = "/api/v1/technical-sheets"
SERVICES_URL = "/api/v1/services"


def _create_servicio(logged_in_client, costo="8000") -> dict:
    return logged_in_client.post(
        SERVICES_URL,
        json={"nombre": "Corte de pelo", "costo": costo},
        headers=_csrf_headers(logged_in_client),
    ).json()


def _create_sheet(logged_in_client, session, insumos, **overrides) -> dict:
    """Una ficha 'Corte completo' con un servicio y los insumos dados: [(item, cantidad), ...]."""
    servicio = _create_servicio(logged_in_client)
    body = {
        "nombre": "Corte completo",
        "impuesto_id": _sin_impuesto_id(session),
        "precio_venta": "25000",
        "insumos": [
            {"item_id": item["id"], "cantidad": str(cantidad), "unidad": item["unidad"]}
            for item, cantidad in insumos
        ],
        "servicios": [{"servicio_id": servicio["id"], "cantidad": "1"}],
    }
    body.update(overrides)
    return logged_in_client.post(
        SHEETS_URL, json=body, headers=_csrf_headers(logged_in_client)
    ).json()


def _gel(logged_in_client, session, cantidad_inicial="10") -> dict:
    return _create_item(
        logged_in_client,
        session,
        nombre="Gel",
        costo="1000",
        se_vende=False,
        es_insumo=True,
        cantidad_inicial=cantidad_inicial,
    )


def _post_receipt(logged_in_client, cliente_id, **body):
    return logged_in_client.post(
        URL,
        json={"tercero_id": cliente_id, **body},
        headers=_csrf_headers(logged_in_client),
    )


def _existencias(logged_in_client, item_id) -> Decimal:
    items = all_items(logged_in_client)
    return Decimal(next(i for i in items if i["id"] == item_id)["existencias"])


def test_receipt_sells_a_sheet_with_its_price_and_discounts_its_supplies(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, "0.5")])

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "3", "precio_unitario": ficha["precio_venta"]}
        ],
    )

    assert response.status_code == 201
    body = response.json()
    assert body["lineas"] == []
    assert len(body["lineas_fichas"]) == 1
    linea = body["lineas_fichas"][0]
    assert linea["descripcion"] == "Corte completo"
    assert linea["precio_unitario"] == "25000.00"
    assert linea["total_linea"] == "75000.00"
    assert body["total"] == "75000.00"
    # 0,5 de gel por ficha x 3 fichas = 1,5 de gel menos
    assert _existencias(logged_in_client, gel["id"]) == Decimal("8.5")


def test_receipt_can_mix_items_and_sheets(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    pan = _create_item(logged_in_client, session)
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, 1)])

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": pan["id"], "unidad": pan["unidad_venta"], "cantidad": "2", "precio_unitario": pan["precio_venta"]}],
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": ficha["precio_venta"]}
        ],
    )

    assert response.status_code == 201
    # 2 x 5.000 (pan) + 1 x 25.000 (ficha)
    assert response.json()["total"] == "35000.00"


def test_receipt_rejects_without_any_line(logged_in_client):
    cliente_id = _create_cliente(logged_in_client)

    response = _post_receipt(logged_in_client, cliente_id)

    assert response.status_code == 422


def test_receipt_rejects_sheet_when_a_supply_has_not_enough_stock_and_writes_nothing(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    gel = _gel(logged_in_client, session, cantidad_inicial="2")
    ficha = _create_sheet(logged_in_client, session, [(gel, 1)])

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "3", "precio_unitario": ficha["precio_venta"]}
        ],
    )

    assert response.status_code == 422
    assert "Gel" in response.json()["message"]
    assert _existencias(logged_in_client, gel["id"]) == Decimal("2")
    assert logged_in_client.get(URL).json() == []


def test_stock_is_validated_adding_up_the_whole_receipt(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    # El gel se vende suelto y tambien es insumo de la ficha: hay 10 en total
    gel = _create_item(
        logged_in_client, session, nombre="Gel", se_vende=True, es_insumo=True,
        cantidad_inicial="10", costo="1000",
    )
    ficha = _create_sheet(logged_in_client, session, [(gel, 1)])

    # 6 sueltos + 6 por las fichas = 12 > 10, aunque cada linea sola si alcanzaria
    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": gel["id"], "unidad": gel["unidad_venta"], "cantidad": "6", "precio_unitario": gel["precio_venta"]}],
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "6", "precio_unitario": ficha["precio_venta"]}
        ],
    )

    assert response.status_code == 422
    assert _existencias(logged_in_client, gel["id"]) == Decimal("10")


def test_receipt_rejects_an_inactive_sheet(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, 1)])
    logged_in_client.patch(
        f"{SHEETS_URL}/{ficha['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": ficha["precio_venta"]}
        ],
    )

    assert response.status_code == 422
    assert "inactiva" in response.json()["message"]


def test_receipt_rejects_an_inactive_item(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    pan = _create_item(logged_in_client, session)
    logged_in_client.patch(
        f"{ITEMS_URL}/{pan['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[
            {"item_id": pan["id"], "unidad": pan["unidad_venta"], "cantidad": "1", "precio_unitario": pan["precio_venta"]}
        ],
    )

    assert response.status_code == 422
    assert "inactivo" in response.json()["message"]


def test_receipt_rejects_a_sheet_from_another_company(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[{"ficha_tecnica_id": 9999, "cantidad": "1", "precio_unitario": "1000"}],
    )

    assert response.status_code == 404


def test_cancel_receipt_gives_back_the_supplies_of_its_sheets(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, 2)])
    recibo = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "3", "precio_unitario": ficha["precio_venta"]}
        ],
    ).json()
    assert _existencias(logged_in_client, gel["id"]) == Decimal("4")

    response = logged_in_client.post(
        f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    assert _existencias(logged_in_client, gel["id"]) == Decimal("10")


def test_cancel_gives_back_what_was_discounted_even_if_the_sheet_changed_later(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, 2)])
    recibo = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": ficha["precio_venta"]}
        ],
    ).json()
    # La ficha se edita despues de la venta: ahora gasta 5 de gel
    editada = logged_in_client.put(
        f"{SHEETS_URL}/{ficha['id']}",
        json={
            "nombre": ficha["nombre"],
            "impuesto_id": ficha["impuesto_id"],
            "precio_venta": "25000",
            "se_vende": True,
            "insumos": [{"item_id": gel["id"], "cantidad": "5", "unidad": "und"}],
        },
        headers=_csrf_headers(logged_in_client),
    )
    assert editada.status_code == 200

    logged_in_client.post(f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client))

    # Se devuelven los 2 que realmente se descontaron, no los 5 de la ficha nueva
    assert _existencias(logged_in_client, gel["id"]) == Decimal("10")


def test_a_sheet_in_a_canceled_receipt_can_be_deleted_and_the_receipt_still_shows_it(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, 1)])
    recibo = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": ficha["precio_venta"]}
        ],
    ).json()
    logged_in_client.post(f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client))

    response = logged_in_client.delete(
        f"{SHEETS_URL}/{ficha['id']}", headers=_csrf_headers(logged_in_client)
    )

    # Borrado logico (historia 7d): una ficha con historia ya se puede eliminar
    assert response.status_code == 204
    detalle = logged_in_client.get(f"{URL}/{recibo['id']}").json()
    linea = detalle["lineas_fichas"][0]
    assert linea["ficha_tecnica_id"] == ficha["id"]
    assert linea["descripcion"] == "Corte completo"
    assert linea["precio_unitario"] == "25000.00"


def _credit_receipt(logged_in_client, session, cantidad="3") -> dict:
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="10")
    return logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "condicion": "credito",
            "fecha_vencimiento": "2026-12-01",
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": cantidad, "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()


def test_cancel_credit_receipt_reverts_stock_and_leaves_accounts_receivable(
    logged_in_client, session
):
    recibo = _credit_receipt(logged_in_client, session)
    assert [r["id"] for r in logged_in_client.get(f"{URL}/accounts-receivable").json()] == [
        recibo["id"]
    ]

    response = logged_in_client.post(
        f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    assert response.json()["estado"] == "anulado"
    existencias = {p["nombre"]: p["existencias"] for p in all_items(logged_in_client)}
    assert existencias["Pan"] == "10.0000"
    # Un recibo anulado deja de ser una cuenta por cobrar
    assert logged_in_client.get(f"{URL}/accounts-receivable").json() == []


def test_cancel_credit_receipt_cancels_every_payment(logged_in_client, session):
    recibo = _credit_receipt(logged_in_client, session)
    for monto in ("5000", "2000"):
        _post_payment(logged_in_client, recibo["id"], monto=monto)

    logged_in_client.post(f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client))

    pagos = session.exec(
        select(AccountReceivablePayment).where(AccountReceivablePayment.recibo_id == recibo["id"])
    ).all()
    assert len(pagos) == 2  # no se borran
    assert {pago.estado for pago in pagos} == {"anulado"}


def test_a_receipt_and_its_cancellation_save_each_user_as_author_of_the_stock_movements(
    logged_in_client, session, log_in_as_other_admin
):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="10")
    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    # Johan crea a María (Admin) y la sesión pasa a ser la de ella: ella hace la venta.
    maria = log_in_as_other_admin(logged_in_client)
    recibo = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "3", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()

    # Johan vuelve a entrar y cancela el recibo de María.
    logged_in_client.post("/api/v1/auth/login", json={"email": EMAIL, "password": PASSWORD})
    logged_in_client.post(
        f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    movimientos = session.exec(
        select(InventoryMovement)
        .where(InventoryMovement.item_id == item["id"])
        .order_by(InventoryMovement.id)
    ).all()
    # Cantidad inicial (Johan), salida de la venta (María) y entrada de la cancelación (Johan).
    assert [(m.tipo, m.created_by_id) for m in movimientos] == [
        ("entrada", johan),
        ("salida", maria),
        ("entrada", johan),
    ]


def _receipt_rows(session, receipt_id: int):
    """El recibo y todas sus líneas (de productos y de fichas), para revisar su auditoría."""
    recibo = session.exec(select(Receipt).where(Receipt.id == receipt_id)).one()
    items = session.exec(
        select(ReceiptItemLine).where(ReceiptItemLine.recibo_id == receipt_id)
    ).all()
    fichas = session.exec(
        select(ReceiptSheetLine).where(ReceiptSheetLine.recibo_id == receipt_id)
    ).all()
    return recibo, list(items), list(fichas)


def _receipt_with_item_and_sheet(logged_in_client, session) -> dict:
    cliente_id = _create_cliente(logged_in_client)
    pan = _create_item(logged_in_client, session, cantidad_inicial="10")
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, "0.5")])
    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": pan["id"], "unidad": pan["unidad_venta"], "cantidad": "2", "precio_unitario": pan["precio_venta"]}],
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": ficha["precio_venta"]}
        ],
    )
    assert response.status_code == 201, response.json()
    return response.json()


def test_creating_a_receipt_saves_the_user_as_author_of_the_receipt_and_all_its_lines(
    logged_in_client, session
):
    creado = _receipt_with_item_and_sheet(logged_in_client, session)

    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    recibo, items, fichas = _receipt_rows(session, creado["id"])
    assert len(items) == 1 and len(fichas) == 1
    for fila in (recibo, *items, *fichas):
        assert fila.created_by_id == johan
        assert fila.updated_by_id == johan
        assert fila.created_at == fila.updated_at


def test_cancelling_a_receipt_saves_the_canceller_as_updated_by_and_leaves_its_lines_untouched(
    logged_in_client, session, log_in_as_other_admin
):
    creado = _receipt_with_item_and_sheet(logged_in_client, session)
    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.post(
        f"{URL}/{creado['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    recibo, items, fichas = _receipt_rows(session, creado["id"])
    assert recibo.created_by_id == johan
    assert recibo.updated_by_id == maria
    assert recibo.updated_at > recibo.created_at
    # Cancelar no toca las líneas: siguen como las dejó Johan.
    for linea in (*items, *fichas):
        assert linea.updated_by_id == johan
        assert linea.updated_at == linea.created_at


def test_cancelling_a_credit_receipt_saves_the_canceller_as_updated_by(
    logged_in_client, session, log_in_as_other_admin
):
    creado = _credit_receipt(logged_in_client, session)
    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.post(
        f"{URL}/{creado['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    recibo, _, _ = _receipt_rows(session, creado["id"])
    assert recibo.condicion == "credito"
    assert recibo.created_by_id == johan
    assert recibo.updated_by_id == maria
    assert recibo.updated_at > recibo.created_at


def _payment_rows(session, receipt_id: int) -> list[AccountReceivablePayment]:
    return list(
        session.exec(
            select(AccountReceivablePayment)
            .where(AccountReceivablePayment.recibo_id == receipt_id)
            .order_by(AccountReceivablePayment.id)
        ).all()
    )


def _cash_receipt(logged_in_client, session) -> dict:
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="10")
    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[
            {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": item["precio_venta"]}
        ],
    )
    assert response.status_code == 201, response.json()
    return response.json()


def test_creating_a_cash_receipt_saves_the_user_as_author_of_its_payment(logged_in_client, session):
    creado = _cash_receipt(logged_in_client, session)

    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    pagos = _payment_rows(session, creado["id"])
    assert len(pagos) == 1
    assert pagos[0].created_by_id == johan
    assert pagos[0].updated_by_id == johan
    assert pagos[0].created_at == pagos[0].updated_at


def test_cancelling_a_cash_receipt_saves_the_canceller_as_updated_by_of_its_payment(
    logged_in_client, session, log_in_as_other_admin
):
    creado = _cash_receipt(logged_in_client, session)
    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.post(
        f"{URL}/{creado['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    pagos = _payment_rows(session, creado["id"])
    assert len(pagos) == 1
    assert pagos[0].estado == "anulado"
    assert pagos[0].created_by_id == johan
    assert pagos[0].updated_by_id == maria
    assert pagos[0].updated_at > pagos[0].created_at


def test_cancelling_a_credit_receipt_saves_the_canceller_as_updated_by_of_every_payment(
    logged_in_client, session, log_in_as_other_admin
):
    recibo = _credit_receipt(logged_in_client, session)
    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    # Johan registra los dos abonos; después entra María y cancela el recibo.
    for monto in ("5000", "2000"):
        _post_payment(logged_in_client, recibo["id"], monto=monto)
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.post(
        f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    pagos = _payment_rows(session, recibo["id"])
    assert len(pagos) == 2
    for pago in pagos:
        assert pago.estado == "anulado"
        assert pago.created_by_id == johan
        assert pago.updated_by_id == maria
        assert pago.updated_at > pago.created_at


def test_delete_third_party_with_receipts_returns_204(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{cliente_id}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204


def test_create_receipt_rejects_deleted_client(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{cliente_id}", headers=_csrf_headers(logged_in_client)
    )

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


def test_receipt_still_shows_client_name_after_deleting_the_client(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )
    logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{cliente_id}", headers=_csrf_headers(logged_in_client)
    )

    recibos = logged_in_client.get(URL).json()

    assert recibos[0]["cliente_nombre"] == "Cliente de prueba"


def test_create_receipt_accepts_a_restored_client(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{cliente_id}", headers=_csrf_headers(logged_in_client)
    )
    logged_in_client.post(
        f"{THIRD_PARTIES_URL}/{cliente_id}/restore", headers=_csrf_headers(logged_in_client)
    )

    response = logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201


# --- Unidad de los insumos de una ficha (historia 3l) ---


def _harina_en_kg(logged_in_client, session, cantidad_inicial) -> dict:
    return _create_item(
        logged_in_client,
        session,
        nombre="Harina",
        unidad="kg",
        costo="4000",
        se_vende=False,
        es_insumo=True,
        cantidad_inicial=cantidad_inicial,
    )


def _ficha_pan_con_250_g(logged_in_client, session, harina) -> dict:
    return logged_in_client.post(
        SHEETS_URL,
        json={
            "nombre": "Pan",
            "impuesto_id": _sin_impuesto_id(session),
            "precio_venta": "1000",
            "insumos": [{"item_id": harina["id"], "cantidad": "250", "unidad": "g"}],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()


def test_receipt_discounts_sheet_supplies_converted_to_their_unit(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    harina = _harina_en_kg(logged_in_client, session, cantidad_inicial="10")
    ficha = _ficha_pan_con_250_g(logged_in_client, session, harina)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "21", "precio_unitario": ficha["precio_venta"]}
        ],
    )

    assert response.status_code == 201
    # 21 panes de 250 g = 5,25 kg: de 10 kg quedan 4,75 kg
    assert _existencias(logged_in_client, harina["id"]) == Decimal("4.75")


def test_receipt_rejects_sheet_when_converted_supply_stock_is_not_enough(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    harina = _harina_en_kg(logged_in_client, session, cantidad_inicial="5")
    ficha = _ficha_pan_con_250_g(logged_in_client, session, harina)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "21", "precio_unitario": ficha["precio_venta"]}
        ],
    )

    # 21 panes de 250 g piden 5,25 kg y solo hay 5 kg
    assert response.status_code == 422
    assert _existencias(logged_in_client, harina["id"]) == Decimal("5")


# --- Productos eliminados (historia 3h) ---


def _delete_item(logged_in_client, item_id):
    return logged_in_client.delete(f"{ITEMS_URL}/{item_id}", headers=_csrf_headers(logged_in_client))


def test_receipt_rejects_a_deleted_item(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    _delete_item(logged_in_client, item["id"])

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[
            {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
        ],
    )

    assert response.status_code == 404
    assert response.json()["error"] == "not_found"


def test_receipt_of_a_deleted_item_still_shows_its_name_and_data(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, cantidad_inicial="10")
    recibo = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[
            {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": item["precio_venta"]}
        ],
    ).json()
    _delete_item(logged_in_client, item["id"])

    detalle = logged_in_client.get(f"{URL}/{recibo['id']}").json()
    en_lista = next(r for r in logged_in_client.get(URL).json() if r["id"] == recibo["id"])

    for vista in (detalle, en_lista):
        linea = vista["lineas"][0]
        assert linea["item_id"] == item["id"]
        assert linea["descripcion"] == "Pan"
        assert linea["precio_unitario"] == "5000.00"
        assert linea["total_linea"] == "10000.00"


# --- Fichas dentro de fichas (historia 7f) ---


def _tomate_en_kg(logged_in_client, session, cantidad_inicial) -> dict:
    return _create_item(
        logged_in_client,
        session,
        nombre="Tomate",
        unidad="kg",
        costo="6000",
        se_vende=True,
        es_insumo=True,
        cantidad_inicial=cantidad_inicial,
    )


def _hamburguesa_con_salsa(logged_in_client, session, tomate, pan) -> dict:
    """«Salsa de la casa» lleva 200 g de tomate; «Hamburguesa» lleva 1 pan y 0,05 de salsa."""
    salsa = logged_in_client.post(
        SHEETS_URL,
        json={
            "nombre": "Salsa de la casa",
            "impuesto_id": _sin_impuesto_id(session),
            "insumos": [{"item_id": tomate["id"], "cantidad": "200", "unidad": "g"}],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()
    return _create_sheet(
        logged_in_client,
        session,
        [(pan, 1)],
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    )


def test_selling_a_parent_sheet_also_deducts_the_supplies_of_its_children(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    tomate = _tomate_en_kg(logged_in_client, session, cantidad_inicial="10")
    pan = _create_item(logged_in_client, session, es_insumo=True, cantidad_inicial="20")
    hamburguesa = _hamburguesa_con_salsa(logged_in_client, session, tomate, pan)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": hamburguesa["id"], "cantidad": "10", "precio_unitario": hamburguesa["precio_venta"]}
        ],
    )

    assert response.status_code == 201
    # 10 hamburguesas x 0,05 de salsa x 200 g = 100 g: de 10 kg quedan 9,9 kg
    assert _existencias(logged_in_client, tomate["id"]) == Decimal("9.9")
    # Y los insumos propios de la hamburguesa: 10 panes
    assert _existencias(logged_in_client, pan["id"]) == Decimal("10")


def test_selling_a_parent_sheet_rejects_when_the_whole_receipt_needs_more_than_the_stock(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    tomate = _tomate_en_kg(logged_in_client, session, cantidad_inicial="1")
    pan = _create_item(logged_in_client, session, es_insumo=True, cantidad_inicial="20")
    hamburguesa = _hamburguesa_con_salsa(logged_in_client, session, tomate, pan)

    # 0,95 kg de tomate suelto + 10 hamburguesas x 0,05 x 200 g (0,1 kg) = 1,05 kg > 1 kg,
    # aunque cada linea sola si alcanzaria
    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[
            {"item_id": tomate["id"], "unidad": tomate["unidad_venta"], "cantidad": "0.95", "precio_unitario": tomate["precio_venta"]}
        ],
        lineas_fichas=[
            {"ficha_tecnica_id": hamburguesa["id"], "cantidad": "10", "precio_unitario": hamburguesa["precio_venta"]}
        ],
    )

    assert response.status_code == 422
    assert "Tomate" in response.json()["message"]
    assert _existencias(logged_in_client, tomate["id"]) == Decimal("1")
    assert _existencias(logged_in_client, pan["id"]) == Decimal("20")


# --- Costo por contenido (historia 3s) ---


def _shampoo_de_300_ml(logged_in_client, session, **overrides) -> dict:
    """$19.000 por 300 ml: el ml cuesta $63,3333."""
    return _create_item(
        logged_in_client,
        session,
        nombre="Shampoo",
        unidad="ml",
        contenido="300",
        costo="19000",
        cantidad_inicial="900",
        **overrides,
    )


def _salida_del_recibo(session, item_id: int) -> InventoryMovement:
    return session.exec(
        select(InventoryMovement).where(
            InventoryMovement.item_id == item_id,
            InventoryMovement.tipo == "salida",
            InventoryMovement.origen == "recibo",
        )
    ).one()


def test_selling_a_sheet_saves_the_supply_exit_with_the_cost_of_one_unit(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    shampoo = _shampoo_de_300_ml(logged_in_client, session, se_vende=False, es_insumo=True)
    ficha = _create_sheet(logged_in_client, session, [(shampoo, "10")])

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "2", "precio_unitario": ficha["precio_venta"]}
        ],
    )

    assert response.status_code == 201
    assert _salida_del_recibo(session, shampoo["id"]).costo_unitario == Decimal("63.3333")


def test_selling_a_product_saves_the_exit_with_the_cost_of_one_unit(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    shampoo = _shampoo_de_300_ml(logged_in_client, session)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[
            {"item_id": shampoo["id"], "unidad": shampoo["unidad_venta"], "cantidad": "300", "precio_unitario": shampoo["precio_venta"]}
        ],
    )

    assert response.status_code == 201
    assert _salida_del_recibo(session, shampoo["id"]).costo_unitario == Decimal("63.3333")


# --- Ficha tecnica que no se vende (historia 7g) ---


def _salsa_que_no_se_vende(logged_in_client, session, tomate) -> dict:
    return logged_in_client.post(
        SHEETS_URL,
        json={
            "nombre": "Salsa de la casa",
            "impuesto_id": _sin_impuesto_id(session),
            "se_vende": False,
            "insumos": [{"item_id": tomate["id"], "cantidad": "200", "unidad": "g"}],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()


def test_receipt_rejects_a_sheet_that_is_not_sold(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    tomate = _tomate_en_kg(logged_in_client, session, cantidad_inicial="10")
    salsa = _salsa_que_no_se_vende(logged_in_client, session, tomate)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": salsa["id"], "cantidad": "1", "precio_unitario": salsa["precio_venta"]}
        ],
    )

    assert response.status_code == 422
    assert response.json()["message"] == "La ficha tecnica Salsa de la casa no se vende"
    assert _existencias(logged_in_client, tomate["id"]) == Decimal("10")


def test_selling_a_parent_deducts_the_supplies_of_a_child_that_is_not_sold(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    tomate = _tomate_en_kg(logged_in_client, session, cantidad_inicial="10")
    pan = _create_item(logged_in_client, session, es_insumo=True, cantidad_inicial="20")
    salsa = _salsa_que_no_se_vende(logged_in_client, session, tomate)
    hamburguesa = _create_sheet(
        logged_in_client,
        session,
        [(pan, 1)],
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    )

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": hamburguesa["id"], "cantidad": "10", "precio_unitario": hamburguesa["precio_venta"]}
        ],
    )

    assert response.status_code == 201
    # 10 hamburguesas x 0,05 de salsa x 200 g = 100 g: de 10 kg quedan 9,9 kg
    assert _existencias(logged_in_client, tomate["id"]) == Decimal("9.9")


# --- Precio de la línea (historia 4e) ---


def _iva_19_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return (
        session.exec(select(Tax).where(Tax.nombre == "IVA 19%", Tax.empresa_id == empresa.id))
        .one()
        .id
    )


def test_create_receipt_uses_the_price_of_the_line_for_the_totals(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session, impuesto_id=_iva_19_id(session))

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "2", "precio_unitario": "4000"}],
    )

    assert response.status_code == 201
    # 2 x $4.000 = $8.000, más el 19 % ($1.520) = $9.520; el precio del producto ($5.000) no cuenta
    body = response.json()
    assert body["subtotal"] == "8000.00"
    assert body["impuestos_total"] == "1520.00"
    assert body["total"] == "9520.00"
    detalle = logged_in_client.get(f"{URL}/{body['id']}").json()
    assert detalle["lineas"][0]["precio_unitario"] == "4000.00"
    assert detalle["lineas"][0]["total_linea"] == "8000.00"


def test_create_receipt_uses_the_price_of_the_line_for_a_sheet(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    ficha = _create_sheet(
        logged_in_client, session, [(_gel(logged_in_client, session), 1)], impuesto_id=_iva_19_id(session)
    )

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[{"ficha_tecnica_id": ficha["id"], "cantidad": "2", "precio_unitario": "20000"}],
    )

    assert response.status_code == 201
    # 2 x $20.000 = $40.000, más el 19 % ($7.600) = $47.600; el precio de la ficha ($25.000) no cuenta
    body = response.json()
    assert body["subtotal"] == "40000.00"
    assert body["impuestos_total"] == "7600.00"
    assert body["total"] == "47600.00"
    detalle = logged_in_client.get(f"{URL}/{body['id']}").json()
    assert detalle["lineas_fichas"][0]["precio_unitario"] == "20000.00"
    assert detalle["lineas_fichas"][0]["total_linea"] == "40000.00"


def test_selling_at_another_price_keeps_the_price_of_the_product_and_the_sheet(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(_gel(logged_in_client, session), 1)])

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": "4000"}],
        lineas_fichas=[{"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": "20000"}],
    )

    assert response.status_code == 201
    items = all_items(logged_in_client)
    assert next(i for i in items if i["id"] == item["id"])["precio_venta"] == "5000.00"
    fichas = all_sheets(logged_in_client)
    assert next(f for f in fichas if f["id"] == ficha["id"])["precio_venta"] == "25000.00"


def test_create_receipt_accepts_a_price_of_zero(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": "0"}],
    )

    assert response.status_code == 201
    assert response.json()["total"] == "0.00"


def test_create_receipt_rejects_a_negative_price_and_writes_nothing(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(_gel(logged_in_client, session), 1)])

    for linea in [
        {"lineas": [{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": "-1"}]},
        {"lineas_fichas": [{"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": "-1"}]},
    ]:
        response = _post_receipt(logged_in_client, cliente_id, **linea)

        assert response.status_code == 422
        assert response.json()["message"] == "El precio de cada linea no puede ser negativo"
    assert logged_in_client.get(URL).json() == []
    assert _existencias(logged_in_client, item["id"]) == Decimal("10")


def test_create_receipt_rejects_a_line_without_price(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    item = _create_item(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(_gel(logged_in_client, session), 1)])

    for linea in [
        {"lineas": [{"item_id": item["id"], "cantidad": "1"}]},
        {"lineas_fichas": [{"ficha_tecnica_id": ficha["id"], "cantidad": "1"}]},
    ]:
        response = _post_receipt(logged_in_client, cliente_id, **linea)

        assert response.status_code == 422


# --- Costo y margen en el recibo (historia 4j) ---


def test_receipt_line_of_a_product_copies_its_unit_cost(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    shampoo = _shampoo_de_300_ml(logged_in_client, session)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": shampoo["id"], "unidad": shampoo["unidad_venta"], "cantidad": "10", "precio_unitario": "100"}],
    )

    assert response.status_code == 201
    linea = logged_in_client.get(f"{URL}/{response.json()['id']}").json()["lineas"][0]
    # $19.000 / 300 ml = $63,3333 el ml; 10 ml cuestan $633,33
    assert linea["costo_unitario"] == "63.3333"
    assert linea["costo_total"] == "633.33"


def test_receipt_line_of_a_sheet_copies_its_cost_with_supplies_services_and_children(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    tomate = _tomate_en_kg(logged_in_client, session, cantidad_inicial="10")
    pan = _create_item(logged_in_client, session, es_insumo=True, cantidad_inicial="20")
    hamburguesa = _hamburguesa_con_salsa(logged_in_client, session, tomate, pan)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas_fichas=[
            {"ficha_tecnica_id": hamburguesa["id"], "cantidad": "2", "precio_unitario": "25000"}
        ],
    )

    assert response.status_code == 201
    linea = logged_in_client.get(f"{URL}/{response.json()['id']}").json()["lineas_fichas"][0]
    # 1 pan ($2.000) + el corte ($8.000) + 0,05 de salsa (200 g de tomate a $6.000 el kg = $1.200,
    # x 0,05 = $60) = $10.060 la hamburguesa; 2 cuestan $20.120
    assert linea["costo_unitario"] == "10060.0000"
    assert linea["costo_total"] == "20120.00"


def test_receipt_keeps_its_cost_when_the_product_and_sheet_costs_change_later(
    logged_in_client, session
):
    cliente_id = _create_cliente(logged_in_client)
    pan = _create_item(logged_in_client, session)
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, 1)])
    recibo = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": pan["id"], "unidad": pan["unidad_venta"], "cantidad": "1", "precio_unitario": "5000"}],
        lineas_fichas=[{"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": "25000"}],
    ).json()

    for item_id in (pan["id"], gel["id"]):
        logged_in_client.patch(
            f"{ITEMS_URL}/{item_id}", json={"costo": "9999"}, headers=_csrf_headers(logged_in_client)
        )

    detalle = logged_in_client.get(f"{URL}/{recibo['id']}").json()
    # El pan costaba $2.000; la ficha, 1 gel ($1.000) + el corte ($8.000) = $9.000
    assert detalle["lineas"][0]["costo_unitario"] == "2000.0000"
    assert detalle["lineas_fichas"][0]["costo_unitario"] == "9000.0000"


def test_receipt_returns_the_margin_of_each_line_and_of_the_total(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    camisa = _create_item(
        logged_in_client, session, nombre="Camisa", costo="32600", impuesto_id=_iva_19_id(session)
    )
    pan = _create_item(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(_gel(logged_in_client, session), 1)])

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[
            {"item_id": camisa["id"], "unidad": camisa["unidad_venta"], "cantidad": "1", "precio_unitario": "50000"},
            {"item_id": pan["id"], "unidad": pan["unidad_venta"], "cantidad": "1", "precio_unitario": "5000"},
        ],
        lineas_fichas=[{"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": "12000"}],
    )

    assert response.status_code == 201
    detalle = logged_in_client.get(f"{URL}/{response.json()['id']}").json()
    margenes = {linea["descripcion"]: linea["margen"] for linea in detalle["lineas"]}
    # (50.000 - 32.600) / 50.000 = 34,8 %: el IVA no cuenta, el margen es antes de impuesto
    assert margenes["Camisa"] == "34.80"
    # (5.000 - 2.000) / 5.000 = 60 %
    assert margenes["Pan"] == "60.00"
    # (12.000 - 9.000) / 12.000 = 25 %
    assert detalle["lineas_fichas"][0]["margen"] == "25.00"
    # Costo total 32.600 + 2.000 + 9.000 = 43.600; subtotal 67.000; (67.000 - 43.600) / 67.000
    assert detalle["costo_total"] == "43600.00"
    assert detalle["margen"] == "34.93"


def test_margin_is_empty_when_the_price_is_zero(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": pan["id"], "unidad": pan["unidad_venta"], "cantidad": "1", "precio_unitario": "0"}],
    )

    assert response.status_code == 201
    detalle = logged_in_client.get(f"{URL}/{response.json()['id']}").json()
    assert detalle["lineas"][0]["margen"] is None
    assert detalle["margen"] is None
    assert detalle["costo_total"] == "2000.00"


def test_receipt_is_created_when_a_line_is_sold_below_its_cost(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = _post_receipt(
        logged_in_client,
        cliente_id,
        lineas=[{"item_id": pan["id"], "unidad": pan["unidad_venta"], "cantidad": "1", "precio_unitario": "1500"}],
    )

    assert response.status_code == 201
    # (1.500 - 2.000) / 1.500 = -33,33 %: a perdida, pero se crea
    assert response.json()["lineas"][0]["margen"] == "-33.33"
    assert response.json()["margen"] == "-33.33"


def _create_receipt_for(logged_in_client, session, cliente_id) -> dict:
    item = _create_item(logged_in_client, session)
    return logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()


def test_receipt_returns_the_client_document_email_phone_and_address(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    created = _create_receipt_for(logged_in_client, session, cliente_id)

    body = logged_in_client.get(f"{URL}/{created['id']}").json()

    # Los mismos valores con que se creó el cliente (THIRD_PARTY_DATA)
    assert body["cliente_documento"] == "123"
    assert body["cliente_email"] == "tercero@example.com"
    assert body["cliente_telefono"] == "3001234567"
    assert body["cliente_direccion"] == "Calle 1 # 2-3"


def test_receipt_still_shows_client_data_after_deleting_the_client(logged_in_client, session):
    cliente_id = _create_cliente(logged_in_client)
    created = _create_receipt_for(logged_in_client, session, cliente_id)
    logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{cliente_id}", headers=_csrf_headers(logged_in_client)
    )

    body = logged_in_client.get(f"{URL}/{created['id']}").json()

    assert body["cliente_nombre"] == "Cliente de prueba"
    assert body["cliente_documento"] == "123"
    assert body["cliente_email"] == "tercero@example.com"
    assert body["cliente_telefono"] == "3001234567"
    assert body["cliente_direccion"] == "Calle 1 # 2-3"


# ---------- Abonos de clientes (historia 6) ----------


def _post_payment(logged_in_client, receipt_id: int, **body):
    # El medio es obligatorio desde la historia 6b; los tests que no lo prueban pagan en efectivo
    body.setdefault("medio", "Efectivo")
    return logged_in_client.post(
        f"{URL}/{receipt_id}/payments", json=body, headers=_csrf_headers(logged_in_client)
    )


class _RelojA11pmEnBogota(datetime):
    """Un reloj quieto en el 10 de diciembre de 2026 a las 11 p. m. en Bogotá.

    En UTC ya es el 11 de diciembre a las 4 a. m.: si el abono tomara la fecha en UTC, quedaría
    con el día siguiente.
    """

    @classmethod
    def now(cls, tz=None):
        return datetime(2026, 12, 11, 4, 0, tzinfo=UTC).astimezone(tz)


def test_register_payment_saves_it_with_today_date_and_lowers_balance(
    logged_in_client, session, monkeypatch
):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    # 3 panes de $5.000 a crédito: debe $15.000
    recibo = _credit_receipt(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto="5000")

    assert response.status_code == 201
    body = response.json()
    assert body["pagado"] == "5000.00"
    assert body["saldo"] == "10000.00"
    assert body["pagos"] == [
        {
            "fecha": "2026-12-10",
            "monto": "5000.00",
            "falta": "10000.00",
            "medio": "Efectivo",
            "numero_cuenta": "",
            "referencia": "",
        }
    ]


def test_register_payment_accepts_cents(logged_in_client, session):
    recibo = _credit_receipt(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto="1234.56")

    assert response.status_code == 201
    # $15.000 − $1.234,56
    assert response.json()["saldo"] == "13765.44"


def test_register_payment_saves_its_note_or_empty_when_missing(logged_in_client, session):
    recibo = _credit_receipt(logged_in_client, session)

    _post_payment(logged_in_client, recibo["id"], monto="1000", nota="Pagó por Nequi")
    _post_payment(logged_in_client, recibo["id"], monto="2000")

    pagos = _payment_rows(session, recibo["id"])
    assert [pago.nota for pago in pagos] == ["Pagó por Nequi", ""]


def test_register_payment_rejects_note_longer_than_255(logged_in_client, session):
    recibo = _credit_receipt(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto="1000", nota="a" * 256)

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert _payment_rows(session, recibo["id"]) == []


def test_register_payment_rejects_amount_greater_than_balance(logged_in_client, session):
    # Debe $15.000
    recibo = _credit_receipt(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto="15000.01")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert _payment_rows(session, recibo["id"]) == []


@pytest.mark.parametrize("monto", ["0", "-1000"])
def test_register_payment_rejects_zero_or_negative_amount(logged_in_client, session, monto):
    recibo = _credit_receipt(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto=monto)

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert _payment_rows(session, recibo["id"]) == []


def test_register_payment_rejects_more_than_two_decimals(logged_in_client, session):
    recibo = _credit_receipt(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto="1000.005")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert _payment_rows(session, recibo["id"]) == []


@pytest.mark.parametrize("monto", ["20.000", "10.100"])
def test_register_payment_with_more_than_two_written_decimals_explains_thousands(
    logged_in_client, session, monto
):
    # "20.000" casi siempre quiso decir veinte mil: se rechaza aunque los decimales sean ceros
    recibo = _credit_receipt(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto=monto)

    assert response.status_code == 422
    assert response.json()["message"] == "Escribe el monto sin puntos de miles, por ejemplo 20000"
    assert _payment_rows(session, recibo["id"]) == []


def test_paid_credit_receipt_stays_in_accounts_receivable_with_zero_balance(
    logged_in_client, session
):
    recibo = _credit_receipt(logged_in_client, session)
    _post_payment(logged_in_client, recibo["id"], monto="5000")

    response = _post_payment(logged_in_client, recibo["id"], monto="10000")

    assert response.json()["pagos"][-1]["falta"] == "0.00"
    # Pagado del todo, sigue en la lista: el front lo muestra como «Pagado»
    cuentas = logged_in_client.get(f"{URL}/accounts-receivable").json()
    assert [(cuenta["id"], cuenta["saldo"]) for cuenta in cuentas] == [(recibo["id"], "0.00")]


def test_register_payment_rejects_cancelled_receipt(logged_in_client, session):
    recibo = _credit_receipt(logged_in_client, session)
    logged_in_client.post(f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client))

    response = _post_payment(logged_in_client, recibo["id"], monto="1000")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert _payment_rows(session, recibo["id"]) == []


def test_register_payment_rejects_cash_receipt(logged_in_client, session):
    recibo = _cash_receipt(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto="1000")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    # Solo queda el pago de contado que se creó al vender
    assert len(_payment_rows(session, recibo["id"])) == 1


def test_register_payment_returns_404_for_other_company_receipt(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        precio_venta=Decimal("1000"),
        cantidad_inicial=Decimal("5"),
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    ajeno_tercero = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="cliente", nombre="Cliente Ajeno", **THIRD_PARTY_DATA),
    )
    ajeno = receipts_service.create_receipt(
        session,
        empresa_id=otra_empresa.id,
        tercero_id=ajeno_tercero.id,
        condicion="credito",
        fecha_vencimiento=date(2026, 12, 1),
        lineas=[
            ReceiptItemLineCreate(
                item_id=ajeno_item.id,
                unidad=ajeno_item.unidad_venta, cantidad=Decimal("1"), precio_unitario=Decimal("1000")
            )
        ],
    )

    response = _post_payment(logged_in_client, ajeno.id, monto="500")

    assert response.status_code == 404
    assert _payment_rows(session, ajeno.id) == []


def test_register_payment_requires_authentication(client):
    response = client.post(f"{URL}/1/payments", json={"monto": "1000"})

    assert response.status_code == 401


def test_registering_a_payment_saves_the_user_as_its_author(logged_in_client, session):
    recibo = _credit_receipt(logged_in_client, session)

    _post_payment(logged_in_client, recibo["id"], monto="1000")

    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    pagos = _payment_rows(session, recibo["id"])
    assert len(pagos) == 1
    assert pagos[0].created_by_id == johan
    assert pagos[0].updated_by_id == johan
    assert pagos[0].created_at == pagos[0].updated_at


# ---------- Cambiar el vencimiento (historia 14) ----------


def _patch_due_date(logged_in_client, receipt_id: int, **body):
    return logged_in_client.patch(
        f"{URL}/{receipt_id}/due-date", json=body, headers=_csrf_headers(logged_in_client)
    )


def test_change_due_date_saves_it_and_accounts_receivable_shows_it(
    logged_in_client, session, monkeypatch
):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    # Vence el 2026-12-01; hoy en Bogotá es el 2026-12-10
    recibo = _credit_receipt(logged_in_client, session)

    response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-24")

    assert response.status_code == 200
    assert response.json()["fecha_vencimiento"] == "2026-12-24"
    cuentas = logged_in_client.get(f"{URL}/accounts-receivable").json()
    assert [(c["id"], c["fecha_vencimiento"]) for c in cuentas] == [(recibo["id"], "2026-12-24")]


def test_change_due_date_accepts_today_in_colombia(logged_in_client, session, monkeypatch):
    # En Bogotá todavía es el 10; en UTC ya es el 11. El 10 tiene que valer.
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    recibo = _credit_receipt(logged_in_client, session)

    response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-10")

    assert response.status_code == 200
    assert response.json()["fecha_vencimiento"] == "2026-12-10"


def test_change_due_date_accepts_a_date_earlier_than_the_current_one(
    logged_in_client, session, monkeypatch
):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    recibo = _credit_receipt(logged_in_client, session)
    _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-31")

    # Adelantar: del 31 al 15
    response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-15")

    assert response.status_code == 200
    assert response.json()["fecha_vencimiento"] == "2026-12-15"


def test_change_due_date_rejects_a_past_date(logged_in_client, session, monkeypatch):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    recibo = _credit_receipt(logged_in_client, session)

    response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-09")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert logged_in_client.get(f"{URL}/{recibo['id']}").json()["fecha_vencimiento"] == "2026-12-01"


def test_change_due_date_requires_the_date(logged_in_client, session):
    recibo = _credit_receipt(logged_in_client, session)

    response = _patch_due_date(logged_in_client, recibo["id"])

    assert response.status_code == 422
    assert logged_in_client.get(f"{URL}/{recibo['id']}").json()["fecha_vencimiento"] == "2026-12-01"


def test_change_due_date_rejects_paid_receipt(logged_in_client, session, monkeypatch):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    # Debe $15.000 y se le abona todo
    recibo = _credit_receipt(logged_in_client, session)
    _post_payment(logged_in_client, recibo["id"], monto="15000")

    response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-24")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert logged_in_client.get(f"{URL}/{recibo['id']}").json()["fecha_vencimiento"] == "2026-12-01"


def test_change_due_date_rejects_cancelled_receipt(logged_in_client, session, monkeypatch):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    recibo = _credit_receipt(logged_in_client, session)
    logged_in_client.post(f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client))

    response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-24")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert logged_in_client.get(f"{URL}/{recibo['id']}").json()["fecha_vencimiento"] == "2026-12-01"


def test_change_due_date_rejects_cash_receipt(logged_in_client, session, monkeypatch):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    recibo = _cash_receipt(logged_in_client, session)

    response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-24")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    # Un recibo de contado vence el mismo día en que se hizo: no cambia
    detalle = logged_in_client.get(f"{URL}/{recibo['id']}").json()
    assert detalle["fecha_vencimiento"] == recibo["fecha_vencimiento"]


def test_change_due_date_returns_404_for_other_company_receipt(
    logged_in_client, session, monkeypatch
):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        precio_venta=Decimal("1000"),
        cantidad_inicial=Decimal("5"),
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    ajeno_tercero = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="cliente", nombre="Cliente Ajeno", **THIRD_PARTY_DATA),
    )
    ajeno = receipts_service.create_receipt(
        session,
        empresa_id=otra_empresa.id,
        tercero_id=ajeno_tercero.id,
        condicion="credito",
        fecha_vencimiento=date(2026, 12, 1),
        lineas=[
            ReceiptItemLineCreate(
                item_id=ajeno_item.id,
                unidad=ajeno_item.unidad_venta, cantidad=Decimal("1"), precio_unitario=Decimal("1000")
            )
        ],
    )

    response = _patch_due_date(logged_in_client, ajeno.id, fecha_vencimiento="2026-12-24")

    assert response.status_code == 404
    fila = session.get(Receipt, ajeno.id)
    session.refresh(fila)
    assert fila.fecha_vencimiento == date(2026, 12, 1)


def test_change_due_date_requires_authentication(client):
    response = client.patch(f"{URL}/1/due-date", json={"fecha_vencimiento": "2026-12-24"})

    assert response.status_code == 401


def test_changing_due_date_saves_the_editor_as_updated_by(
    logged_in_client, session, monkeypatch, log_in_as_other_admin
):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    recibo = _credit_receipt(logged_in_client, session)
    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    maria = log_in_as_other_admin(logged_in_client)

    response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-24")

    assert response.status_code == 200
    fila, _, _ = _receipt_rows(session, recibo["id"])
    assert fila.created_by_id == johan
    assert fila.updated_by_id == maria
    assert fila.updated_at > fila.created_at


# ---------- Recibos vencidos (historia 5g) ----------
# Con el reloj quieto, hoy en Bogotá es el 2026-12-10 (en UTC ya es el 11).


def test_accounts_receivable_marks_overdue_receipt_with_debt(
    logged_in_client, session, monkeypatch
):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    # Vence el 2026-12-01 y no tiene abonos: debe y ya venció
    recibo = _credit_receipt(logged_in_client, session)

    cuentas = logged_in_client.get(f"{URL}/accounts-receivable").json()

    assert [(c["id"], c["vencido"]) for c in cuentas] == [(recibo["id"], True)]


def test_accounts_receivable_receipt_due_today_is_not_overdue(
    logged_in_client, session, monkeypatch
):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    recibo = _credit_receipt(logged_in_client, session)
    # Vence hoy en Bogotá: todavía no está vencido (lo estará desde mañana)
    _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-10")

    cuentas = logged_in_client.get(f"{URL}/accounts-receivable").json()

    assert [(c["id"], c["vencido"]) for c in cuentas] == [(recibo["id"], False)]


def test_accounts_receivable_paid_receipt_with_past_due_date_is_not_overdue(
    logged_in_client, session, monkeypatch
):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    # Vence el 2026-12-01, pero un abono de $15.000 cubre los 3 panes de $5.000
    recibo = _credit_receipt(logged_in_client, session)
    _post_payment(logged_in_client, recibo["id"], monto="15000")

    cuentas = logged_in_client.get(f"{URL}/accounts-receivable").json()

    assert [(c["id"], c["saldo"], c["vencido"]) for c in cuentas] == [
        (recibo["id"], "0.00", False)
    ]


def test_cash_receipt_is_never_overdue(logged_in_client, session, monkeypatch):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    cliente_id = _create_cliente(logged_in_client)
    recibo = _create_receipt_for(logged_in_client, session, cliente_id)
    # Una venta de contado vieja: su vencimiento es la fecha de la venta, que ya pasó. La API
    # no deja crear un recibo con fecha pasada, así que se ajusta directo en la base.
    fila = session.get(Receipt, recibo["id"])
    fila.fecha = date(2026, 12, 1)
    fila.fecha_vencimiento = date(2026, 12, 1)
    session.add(fila)
    session.commit()

    response = logged_in_client.get(f"{URL}/{recibo['id']}")

    assert response.json()["vencido"] is False


def test_cancelled_receipt_is_never_overdue(logged_in_client, session, monkeypatch):
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    # Vence el 2026-12-01 y se anula: al anularlo vuelve a "deber" su total, pero no está vencido
    recibo = _credit_receipt(logged_in_client, session)
    logged_in_client.post(f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client))

    response = logged_in_client.get(f"{URL}/{recibo['id']}")

    assert (response.json()["estado"], response.json()["vencido"]) == ("anulado", False)


# ---------- Fecha del recibo: hoy en Colombia ----------


def test_create_receipt_uses_today_in_colombia(logged_in_client, session, monkeypatch):
    # En Bogotá todavía es el 2026-12-10 a las 11 p. m.; en UTC ya es el 11
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    cliente_id = _create_cliente(logged_in_client)

    recibo = _create_receipt_for(logged_in_client, session, cliente_id)

    # De contado: la fecha va también al vencimiento y al pago de contado
    assert (recibo["fecha"], recibo["fecha_vencimiento"], recibo["pagos"][0]["fecha"]) == (
        "2026-12-10",
        "2026-12-10",
        "2026-12-10",
    )


# ---------- Medio de pago y referencia del abono (historia 6b) ----------


def _credit_receipt_with_account(logged_in_client, session) -> dict:
    """Un recibo a credito de $15.000 cuyo cliente tiene cuenta Bancolombia · 0123456789."""
    bancolombia = Bank(nombre="Bancolombia")
    session.add(bancolombia)
    session.add(Bank(nombre="Nequi"))
    session.commit()
    cliente_id = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={
            "tipo": "cliente",
            "nombre": "Cliente con cuenta",
            **THIRD_PARTY_DATA,
            "documento": "456",  # el documento no se repite: distinto al de _create_cliente
            "cuenta_bancaria": {
                "banco_id": bancolombia.id,
                "tipo_cuenta": "ahorros",
                "numero_cuenta": "0123456789",
            },
        },
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]
    item = _create_item(logged_in_client, session, cantidad_inicial="10")
    return logged_in_client.post(
        URL,
        json={
            "tercero_id": cliente_id,
            "condicion": "credito",
            "fecha_vencimiento": "2026-12-01",
            "lineas": [
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "3", "precio_unitario": item["precio_venta"]}
            ],
        },
        headers=_csrf_headers(logged_in_client),
    ).json()


def test_register_payment_with_client_account_saves_medio_cuenta_and_referencia(
    logged_in_client, session
):
    recibo = _credit_receipt_with_account(logged_in_client, session)

    response = _post_payment(
        logged_in_client,
        recibo["id"],
        monto="5000",
        medio="Bancolombia",
        numero_cuenta="0123456789",
        referencia="TRX-88213",
    )

    assert response.status_code == 201
    pago = response.json()["pagos"][0]
    assert (pago["medio"], pago["numero_cuenta"], pago["referencia"]) == (
        "Bancolombia",
        "0123456789",
        "TRX-88213",
    )


def test_register_payment_in_cash_without_referencia(logged_in_client, session):
    recibo = _credit_receipt_with_account(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto="5000", medio="Efectivo")

    assert response.status_code == 201
    pago = response.json()["pagos"][0]
    assert (pago["medio"], pago["numero_cuenta"], pago["referencia"]) == ("Efectivo", "", "")


def test_register_payment_with_another_active_bank(logged_in_client, session):
    # La cuenta del cliente es Bancolombia, pero pagó por Nequi: no se sabe el número
    recibo = _credit_receipt_with_account(logged_in_client, session)

    response = _post_payment(
        logged_in_client, recibo["id"], monto="5000", medio="Nequi", referencia="M-55120"
    )

    assert response.status_code == 201
    pago = response.json()["pagos"][0]
    assert (pago["medio"], pago["numero_cuenta"], pago["referencia"]) == ("Nequi", "", "M-55120")


def test_register_payment_rejects_empty_medio(logged_in_client, session):
    # El front manda "" cuando no se eligió ningún medio
    recibo = _credit_receipt_with_account(logged_in_client, session)

    response = _post_payment(logged_in_client, recibo["id"], monto="5000", medio="")

    assert response.status_code == 422
    assert response.json()["message"] == "El medio de pago es obligatorio"
    assert _payment_rows(session, recibo["id"]) == []


@pytest.mark.parametrize("medio", ["Banco Inventado", "Banco Cerrado", "Sin registrar"])
def test_register_payment_rejects_invalid_medio(logged_in_client, session, medio):
    # Solo valen "Efectivo" o un banco activo; "Sin registrar" no lo elige nadie
    recibo = _credit_receipt_with_account(logged_in_client, session)
    session.add(Bank(nombre="Banco Cerrado", activo=False))
    session.commit()

    response = _post_payment(logged_in_client, recibo["id"], monto="5000", medio=medio)

    assert response.status_code == 422
    assert response.json()["message"] == "Medio de pago invalido"
    assert _payment_rows(session, recibo["id"]) == []


@pytest.mark.parametrize(
    ("medio", "numero_cuenta"),
    [
        ("Bancolombia", "9999999999"),  # el banco del cliente, pero otro número
        ("Nequi", "0123456789"),  # el número del cliente, pero otro banco
        ("Efectivo", "0123456789"),  # en efectivo no hay cuenta
    ],
)
def test_register_payment_rejects_account_that_is_not_the_clients(
    logged_in_client, session, medio, numero_cuenta
):
    # La cuenta del cliente es Bancolombia · 0123456789
    recibo = _credit_receipt_with_account(logged_in_client, session)

    response = _post_payment(
        logged_in_client, recibo["id"], monto="5000", medio=medio, numero_cuenta=numero_cuenta
    )

    assert response.status_code == 422
    assert response.json()["message"] == "La cuenta no es la del cliente"
    assert _payment_rows(session, recibo["id"]) == []


def test_register_payment_rejects_referencia_longer_than_100(logged_in_client, session):
    recibo = _credit_receipt_with_account(logged_in_client, session)

    response = _post_payment(
        logged_in_client, recibo["id"], monto="5000", medio="Nequi", referencia="x" * 101
    )

    assert response.status_code == 422
    assert response.json()["message"] == "La referencia no puede tener mas de 100 caracteres"
    assert _payment_rows(session, recibo["id"]) == []


def test_cash_receipt_payment_is_sin_registrar(logged_in_client, session):
    # Al vender de contado todavía no se pide el medio
    cliente_id = _create_cliente(logged_in_client)

    recibo = _create_receipt_for(logged_in_client, session, cliente_id)

    pago = recibo["pagos"][0]
    assert (pago["medio"], pago["numero_cuenta"], pago["referencia"]) == ("Sin registrar", "", "")


def test_receipt_returns_client_bank_account(logged_in_client, session):
    con_cuenta = _credit_receipt_with_account(logged_in_client, session)
    sin_cuenta = _credit_receipt(logged_in_client, session)

    cuentas = {
        c["id"]: c["cliente_cuenta"]
        for c in logged_in_client.get(f"{URL}/accounts-receivable").json()
    }

    assert cuentas == {
        con_cuenta["id"]: {"banco": "Bancolombia", "numero_cuenta": "0123456789"},
        sin_cuenta["id"]: None,
    }


def test_register_payment_accepts_client_account_whose_bank_was_deactivated(
    logged_in_client, session
):
    # La cuenta del cliente es Bancolombia · 0123456789; después el catálogo desactiva Bancolombia
    recibo = _credit_receipt_with_account(logged_in_client, session)
    bancolombia = session.exec(select(Bank).where(Bank.nombre == "Bancolombia")).one()
    bancolombia.activo = False
    session.add(bancolombia)
    session.commit()

    response = _post_payment(
        logged_in_client,
        recibo["id"],
        monto="5000",
        medio="Bancolombia",
        numero_cuenta="0123456789",
    )

    assert response.status_code == 201
    pago = response.json()["pagos"][0]
    assert (pago["medio"], pago["numero_cuenta"]) == ("Bancolombia", "0123456789")
