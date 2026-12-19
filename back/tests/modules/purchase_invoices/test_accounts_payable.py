"""Historia 9: la lista de «Cuentas por pagar». Solo las compras activas, a credito y con deuda; la
deuda (`saldo`) es el total menos los pagos activos, calculada al consultar."""

from datetime import timedelta
from decimal import Decimal

from app.core import dates
from app.modules.items import service as items_service
from app.modules.purchase_invoices import service as purchase_invoices_service
from app.modules.purchase_invoices.schemas import PurchaseInvoiceCreate, PurchaseInvoiceItemCreate
from app.modules.taxes.models import Tax
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from tests.modules.purchase_invoices.test_router import (
    THIRD_PARTY_DATA,
    URL,
    _cancel,
    _clock_at,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _other_company,
    _register,
    _today_in_colombia,
)

ACCOUNTS_PAYABLE_URL = f"{URL}/accounts-payable"


def _vence() -> str:
    """Un vencimiento a credito valido: dentro de 30 dias."""
    return (_today_in_colombia() + timedelta(days=30)).isoformat()


def test_accounts_payable_lists_only_credit_purchases_with_their_debt(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client, nombre="Distribuidora Uno")
    pan = _create_item(logged_in_client, session, nombre="Pan")
    _register(logged_in_client, proveedor_id, [_line(pan)], numero_documento="FAC-CONTADO")
    vence = _vence()
    credito = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        numero_documento="FAC-CREDITO",
        condicion="credito",
        fecha_vencimiento=vence,
    )

    response = logged_in_client.get(ACCOUNTS_PAYABLE_URL)

    assert response.status_code == 200
    cuentas = response.json()
    assert len(cuentas) == 1
    cuenta = cuentas[0]
    assert cuenta["id"] == credito["id"]
    assert cuenta["numero_documento"] == "FAC-CREDITO"
    assert cuenta["proveedor_nombre"] == "Distribuidora Uno"
    assert cuenta["fecha"] == _today_in_colombia().isoformat()
    assert cuenta["fecha_vencimiento"] == vence
    assert cuenta["total"] == "10000.00"
    # Sin abonos, la compra a credito debe todo su total
    assert cuenta["saldo"] == "10000.00"


def _credit_purchase(logged_in_client, proveedor_id, item, numero) -> dict:
    """Una compra a credito de $1.000, con vencimiento dentro de 30 dias."""
    return _register(
        logged_in_client,
        proveedor_id,
        [_line(item)],
        numero_documento=numero,
        condicion="credito",
        fecha_vencimiento=_vence(),
    )


def test_accounts_payable_excludes_cancelled_and_deleted_purchases(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    cancelada = _credit_purchase(logged_in_client, proveedor_id, pan, "FAC-CANCELADA")
    assert _cancel(logged_in_client, cancelada["id"]).status_code == 200
    eliminada = _credit_purchase(logged_in_client, proveedor_id, pan, "FAC-ELIMINADA")
    assert _cancel(logged_in_client, eliminada["id"]).status_code == 200
    borrado = logged_in_client.delete(
        f"{URL}/{eliminada['id']}", headers=_csrf_headers(logged_in_client)
    )
    assert borrado.status_code == 204
    _credit_purchase(logged_in_client, proveedor_id, pan, "FAC-ACTIVA")

    response = logged_in_client.get(ACCOUNTS_PAYABLE_URL)

    assert [cuenta["numero_documento"] for cuenta in response.json()] == ["FAC-ACTIVA"]


def test_accounts_payable_excludes_purchase_changed_from_credit_to_cash(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _credit_purchase(logged_in_client, proveedor_id, pan, "FAC-AHORA-CONTADO")
    cambio = logged_in_client.patch(
        f"{URL}/{compra['id']}",
        json={"condicion": "contado"},
        headers=_csrf_headers(logged_in_client),
    )
    assert cambio.status_code == 200

    response = logged_in_client.get(ACCOUNTS_PAYABLE_URL)

    assert response.json() == []


def test_accounts_payable_returns_only_current_company(logged_in_client, session):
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
    purchase_invoices_service.create_purchase_invoice(
        session,
        otra_empresa.id,
        PurchaseInvoiceCreate(
            tercero_id=ajeno_proveedor.id,
            numero_documento="AJENA-1",
            condicion="credito",
            fecha_vencimiento=_vence(),
            impuestos_total=Decimal(0),
            lineas=[
                PurchaseInvoiceItemCreate(
                    item_id=ajeno_item.id, cantidad=Decimal(1), unidad="und", costo_unitario=Decimal(1000)
                )
            ],
        ),
    )

    response = logged_in_client.get(ACCOUNTS_PAYABLE_URL)

    assert response.status_code == 200
    assert response.json() == []


def test_accounts_payable_lists_most_recent_first(logged_in_client, session, monkeypatch):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    # El vencimiento no puede ser anterior a la compra: uno lejano sirve para todos los dias
    for dia, numero in [("2026-12-01", "FAC-A"), ("2026-12-05", "FAC-B"), ("2026-12-05", "FAC-C")]:
        monkeypatch.setattr(dates, "datetime", _clock_at(dia))
        _register(
            logged_in_client,
            proveedor_id,
            [_line(pan)],
            numero_documento=numero,
            condicion="credito",
            fecha_vencimiento="2027-01-31",
        )

    response = logged_in_client.get(ACCOUNTS_PAYABLE_URL)

    # La del 5 registrada de ultima, la otra del 5 y despues la del 1
    assert [cuenta["numero_documento"] for cuenta in response.json()] == ["FAC-C", "FAC-B", "FAC-A"]


def test_accounts_payable_requires_authentication(client):
    response = client.get(ACCOUNTS_PAYABLE_URL)

    assert response.status_code == 401
