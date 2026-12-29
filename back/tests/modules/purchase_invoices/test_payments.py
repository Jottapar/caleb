"""Historia 9b: abonos a proveedores. Solo a una compra activa, a credito y con deuda; la fecha la
pone el backend con el dia de hoy en Colombia y la deuda baja sola (se calcula, no se guarda)."""

from datetime import timedelta
from decimal import Decimal

import pytest
from sqlmodel import select

from app.modules.banks.models import Bank
from app.modules.items import service as items_service
from app.modules.purchase_invoices import service as purchase_invoices_service
from app.modules.purchase_invoices.models import AccountPayablePayment
from app.modules.purchase_invoices.schemas import PurchaseInvoiceCreate, PurchaseInvoiceItemCreate
from app.modules.taxes.models import Tax
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from tests.modules.purchase_invoices.test_router import (
    THIRD_PARTIES_URL,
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
    # El medio es obligatorio desde la historia 9f: los tests de la 9b abonan en efectivo
    body.setdefault("medio", "Efectivo")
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
    # Desde la historia 9o cada abono trae su id, para quitarlo
    [pago] = _payment_rows(session, compra["id"])
    assert abonada["pagos"] == [
        {
            "id": pago.id,
            "fecha": _today_in_colombia().isoformat(),
            "monto": "2500.00",
            "falta": "7500.00",
            "medio": "Efectivo",
            "numero_cuenta": "",
            "referencia": "",
        }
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


# ---------- Medio de pago y referencia (historia 9f) ----------


def _credit_purchase_with_account(logged_in_client, session) -> dict:
    """Una compra a credito de $10.000 cuyo proveedor tiene cuenta Bancolombia · 0123456789. En el
    catalogo tambien esta Nequi, activo."""
    bancolombia = Bank(nombre="Bancolombia")
    session.add(bancolombia)
    session.add(Bank(nombre="Nequi"))
    session.commit()
    proveedor_id = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={
            "tipo": "proveedor",
            "nombre": "Proveedor con cuenta",
            **THIRD_PARTY_DATA,
            "documento": "456",
            "cuenta_bancaria": {
                "banco_id": bancolombia.id,
                "tipo_cuenta": "ahorros",
                "numero_cuenta": "0123456789",
            },
        },
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]
    pan = _create_item(logged_in_client, session, nombre="Pan")
    return _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento=(_today_in_colombia() + timedelta(days=30)).isoformat(),
    )


def _medio_of_first_payment(response) -> tuple[str, str, str]:
    pago = response.json()["pagos"][0]
    return (pago["medio"], pago["numero_cuenta"], pago["referencia"])


def test_register_payment_with_supplier_account_saves_medio_cuenta_and_referencia(
    logged_in_client, session
):
    compra = _credit_purchase_with_account(logged_in_client, session)

    response = _pay(
        logged_in_client,
        compra["id"],
        monto="5000",
        medio="Bancolombia",
        numero_cuenta="0123456789",
        referencia="TRX-88213",
    )

    assert response.status_code == 201
    assert _medio_of_first_payment(response) == ("Bancolombia", "0123456789", "TRX-88213")


def test_register_payment_in_cash_without_account(logged_in_client, session):
    compra = _credit_purchase_with_account(logged_in_client, session)

    response = _pay(logged_in_client, compra["id"], monto="5000", medio="Efectivo")

    assert response.status_code == 201
    assert _medio_of_first_payment(response) == ("Efectivo", "", "")


def test_register_payment_with_another_active_bank(logged_in_client, session):
    # La cuenta del proveedor es Bancolombia, pero se le pagó por Nequi: no se sabe el número
    compra = _credit_purchase_with_account(logged_in_client, session)

    response = _pay(
        logged_in_client, compra["id"], monto="5000", medio="Nequi", referencia="M-55120"
    )

    assert response.status_code == 201
    assert _medio_of_first_payment(response) == ("Nequi", "", "M-55120")


def test_register_payment_rejects_empty_medio(logged_in_client, session):
    # El front manda "" cuando no se eligió ningún medio
    compra = _credit_purchase_with_account(logged_in_client, session)

    response = _pay(logged_in_client, compra["id"], monto="5000", medio="")

    _assert_rejected(session, response, compra["id"], message="El medio de pago es obligatorio")


@pytest.mark.parametrize("medio", ["Banco Inventado", "Banco Cerrado", "Sin registrar"])
def test_register_payment_rejects_invalid_medio(logged_in_client, session, medio):
    # Solo valen "Efectivo" o un banco activo; "Sin registrar" no lo elige nadie
    compra = _credit_purchase_with_account(logged_in_client, session)
    session.add(Bank(nombre="Banco Cerrado", activo=False))
    session.commit()

    response = _pay(logged_in_client, compra["id"], monto="5000", medio=medio)

    _assert_rejected(session, response, compra["id"], message="Medio de pago invalido")


@pytest.mark.parametrize(
    ("medio", "numero_cuenta"),
    [
        ("Bancolombia", "9999999999"),  # el banco del proveedor, pero otro número
        ("Nequi", "0123456789"),  # el número del proveedor, pero otro banco
        ("Efectivo", "0123456789"),  # en efectivo no hay cuenta
    ],
)
def test_register_payment_rejects_account_that_is_not_the_suppliers(
    logged_in_client, session, medio, numero_cuenta
):
    # La cuenta del proveedor es Bancolombia · 0123456789
    compra = _credit_purchase_with_account(logged_in_client, session)

    response = _pay(
        logged_in_client, compra["id"], monto="5000", medio=medio, numero_cuenta=numero_cuenta
    )

    _assert_rejected(session, response, compra["id"], message="La cuenta no es la del proveedor")


def test_register_payment_rejects_referencia_longer_than_100(logged_in_client, session):
    compra = _credit_purchase_with_account(logged_in_client, session)

    response = _pay(
        logged_in_client, compra["id"], monto="5000", medio="Nequi", referencia="x" * 101
    )

    _assert_rejected(
        session,
        response,
        compra["id"],
        message="La referencia no puede tener mas de 100 caracteres",
    )


def test_register_payment_accepts_supplier_account_whose_bank_was_deactivated(
    logged_in_client, session
):
    # La cuenta del proveedor es Bancolombia · 0123456789; despues el catalogo desactiva Bancolombia
    compra = _credit_purchase_with_account(logged_in_client, session)
    bancolombia = session.exec(select(Bank).where(Bank.nombre == "Bancolombia")).one()
    bancolombia.activo = False
    session.add(bancolombia)
    session.commit()

    response = _pay(
        logged_in_client,
        compra["id"],
        monto="5000",
        medio="Bancolombia",
        numero_cuenta="0123456789",
    )

    assert response.status_code == 201
    assert _medio_of_first_payment(response) == ("Bancolombia", "0123456789", "")


def test_cash_purchase_payment_is_sin_registrar(logged_in_client, session):
    # Al registrar una compra de contado todavia no se pide el medio
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")

    compra = _register(logged_in_client, proveedor_id, [_line(pan)])

    pago = compra["pagos"][0]
    assert (pago["medio"], pago["numero_cuenta"], pago["referencia"]) == ("Sin registrar", "", "")


def test_payment_created_when_changing_to_cash_is_sin_registrar(logged_in_client, session):
    compra = _credit_purchase(logged_in_client, session)

    # Pasa de credito a contado (historia 8o): se crea el pago por el total
    response = logged_in_client.patch(
        f"{URL}/{compra['id']}",
        json={"condicion": "contado"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert _medio_of_first_payment(response) == ("Sin registrar", "", "")


def test_purchase_returns_supplier_account_or_none(logged_in_client, session):
    con_cuenta = _credit_purchase_with_account(logged_in_client, session)
    sin_cuenta = _credit_purchase(logged_in_client, session)

    cuentas = {
        cuenta["id"]: cuenta["proveedor_cuenta"]
        for cuenta in logged_in_client.get(f"{URL}/accounts-payable").json()
    }

    assert cuentas == {
        con_cuenta["id"]: {"banco": "Bancolombia", "numero_cuenta": "0123456789"},
        sin_cuenta["id"]: None,
    }
