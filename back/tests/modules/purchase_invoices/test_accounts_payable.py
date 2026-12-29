"""Historia 9: la lista de «Cuentas por pagar». Solo las compras activas, a credito y con deuda; la
deuda (`saldo`) es el total menos los pagos activos, calculada al consultar.

Historia 9c: el resumen de pago. Lo pagado (`pagado`) y cada pago activo con lo que falta despues
de el (`pagos`), tambien calculados."""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from app.core import dates
from app.modules.banks.models import Bank
from app.modules.items import service as items_service
from app.modules.purchase_invoices import service as purchase_invoices_service
from app.modules.purchase_invoices.models import AccountPayablePayment, PurchaseInvoice
from app.modules.purchase_invoices.schemas import PurchaseInvoiceCreate, PurchaseInvoiceItemCreate
from app.modules.taxes.models import Tax
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from tests.modules.purchase_invoices.test_locking import _sql_sent
from tests.modules.purchase_invoices.test_router import (
    THIRD_PARTIES_URL,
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


def _credit_purchase_with_payment(logged_in_client, banco_id: int, pan: dict, numero: str) -> None:
    """Una compra a credito con una linea y un abono, a un proveedor nuevo con cuenta bancaria: asi
    cada compra trae todo lo que la respuesta tiene que leer."""
    proveedor_id = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={
            "tipo": "proveedor",
            "nombre": f"Proveedor {numero}",
            **THIRD_PARTY_DATA,
            "documento": numero,
            "cuenta_bancaria": {
                "banco_id": banco_id,
                "tipo_cuenta": "ahorros",
                "numero_cuenta": f"000{numero}",
            },
        },
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]
    compra = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        numero_documento=f"FAC-{numero}",
        condicion="credito",
        fecha_vencimiento=_vence(),
    )
    logged_in_client.post(
        f"{URL}/{compra['id']}/payments",
        json={"monto": "1000", "medio": "Efectivo"},
        headers=_csrf_headers(logged_in_client),
    )


def test_accounts_payable_reads_the_same_number_of_queries_with_more_purchases(
    logged_in_client, session, connection
):
    # La lista no hace unas consultas por cada compra: con una o con tres, salen las mismas
    bancolombia = Bank(nombre="Bancolombia")
    session.add(bancolombia)
    session.commit()
    pan = _create_item(logged_in_client, session, nombre="Pan")
    _credit_purchase_with_payment(logged_in_client, bancolombia.id, pan, "1")
    session.expire_all()
    with _sql_sent(connection) as con_una:
        assert len(logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()) == 1

    _credit_purchase_with_payment(logged_in_client, bancolombia.id, pan, "2")
    _credit_purchase_with_payment(logged_in_client, bancolombia.id, pan, "3")
    session.expire_all()
    with _sql_sent(connection) as con_tres:
        cuentas = logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()

    assert len(cuentas) == 3
    assert all(cuenta["proveedor_cuenta"] is not None for cuenta in cuentas)
    assert len(con_tres) == len(con_una)


# ---------- Resumen de pago (historia 9c) ----------


def test_credit_purchase_in_accounts_payable_returns_zero_paid_and_full_balance(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    # 10 panes de $1.000: total $10.000
    _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento=_vence(),
    )

    cuenta = logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()[0]

    # Sin abonos todavia: no se ha pagado nada y se debe todo
    assert cuenta["total"] == "10000.00"
    assert cuenta["pagado"] == "0.00"
    assert cuenta["saldo"] == "10000.00"


def test_cash_purchase_returns_paid_equal_to_total(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")

    # De contado: 10 panes de $1.000, pagados al registrar
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    assert compra["pagado"] == "10000.00"
    assert compra["saldo"] == "0.00"


def test_cancelled_purchase_does_not_count_voided_payments_as_paid(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    compra = _register(
        logged_in_client, proveedor_id, [_line(pan, cantidad="10", costo_unitario="1000")]
    )

    response = _cancel(logged_in_client, compra["id"])

    # El pago de contado quedo anulado: ya no cuenta como pagado
    assert response.json()["pagado"] == "0.00"


def test_accounts_payable_returns_active_payments_oldest_first_with_remaining_balance(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    # 10 panes de $1.000: total $10.000
    compra = _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento="2027-01-31",
    )
    empresa_id = session.get(PurchaseInvoice, compra["id"]).empresa_id
    # Todavia no hay forma de abonar por la API (historia 9b): los pagos se crean en la base.
    # Se crean desordenados para probar que el orden sale de la fecha; los dos del 3 van en el
    # orden en que se registraron.
    # {monto: id del pago}: desde la historia 9o cada abono trae su id, para quitarlo
    ids = {}
    for monto, fecha, estado in [
        ("2000.00", date(2026, 12, 5), "activo"),
        ("1500.00", date(2026, 12, 3), "activo"),
        ("500.00", date(2026, 12, 3), "activo"),
        ("3000.00", date(2026, 12, 1), "activo"),
        ("1000.00", date(2026, 12, 4), "anulado"),
    ]:
        pago = AccountPayablePayment(
            empresa_id=empresa_id,
            factura_compra_id=compra["id"],
            monto=Decimal(monto),
            fecha=fecha,
            estado=estado,
            medio="Efectivo",
        )
        session.add(pago)
        session.flush()
        ids[monto] = pago.id

    cuenta = logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()[0]

    # Total $10.000: tras $3.000 faltan $7.000; tras $1.500, $5.500; tras $500, $5.000; tras
    # $2.000, $3.000. El anulado no aparece ni cuenta.
    en_efectivo = {"medio": "Efectivo", "numero_cuenta": "", "referencia": ""}
    assert cuenta["pagos"] == [
        {"id": ids[monto], "fecha": fecha, "monto": monto, "falta": falta, **en_efectivo}
        for monto, fecha, falta in [
            ("3000.00", "2026-12-01", "7000.00"),
            ("1500.00", "2026-12-03", "5500.00"),
            ("500.00", "2026-12-03", "5000.00"),
            ("2000.00", "2026-12-05", "3000.00"),
        ]
    ]
    assert cuenta["pagado"] == "7000.00"
    assert cuenta["saldo"] == "3000.00"


# ---------- Vencidas (historia 9g) ----------


def _credit_purchase_due_dec_5(logged_in_client, session, monkeypatch) -> dict:
    """Una compra a credito de $10.000 registrada el 2026-12-01 que vence el 2026-12-05, sin
    abonos. Cada test pone despues el reloj en el dia en que consulta."""
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-01"))
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    return _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento="2026-12-05",
    )


def test_accounts_payable_marks_overdue_purchase_with_debt(logged_in_client, session, monkeypatch):
    compra = _credit_purchase_due_dec_5(logged_in_client, session, monkeypatch)
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-10"))

    cuentas = logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()

    # Vencio el 5 y el 10 todavia debe todo: esta vencida
    assert [(cuenta["id"], cuenta["vencida"]) for cuenta in cuentas] == [(compra["id"], True)]


def test_accounts_payable_purchase_due_today_is_not_overdue(logged_in_client, session, monkeypatch):
    compra = _credit_purchase_due_dec_5(logged_in_client, session, monkeypatch)
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-05"))

    cuentas = logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()

    # Vence hoy: todavia no esta vencida (lo estara desde mañana)
    assert [(cuenta["id"], cuenta["vencida"]) for cuenta in cuentas] == [(compra["id"], False)]


def test_accounts_payable_paid_purchase_with_past_due_date_is_not_overdue(
    logged_in_client, session, monkeypatch
):
    compra = _credit_purchase_due_dec_5(logged_in_client, session, monkeypatch)
    abono = logged_in_client.post(
        f"{URL}/{compra['id']}/payments",
        json={"monto": "10000", "medio": "Efectivo"},
        headers=_csrf_headers(logged_in_client),
    )
    assert abono.status_code == 201
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-10"))

    cuentas = logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()

    # Vencio el 5, pero un abono de $10.000 la pago del todo: no esta vencida
    assert [(cuenta["id"], cuenta["saldo"], cuenta["vencida"]) for cuenta in cuentas] == [
        (compra["id"], "0.00", False)
    ]


def test_cancelled_purchase_with_past_due_date_is_not_overdue(
    logged_in_client, session, monkeypatch
):
    compra = _credit_purchase_due_dec_5(logged_in_client, session, monkeypatch)
    assert _cancel(logged_in_client, compra["id"]).status_code == 200
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-10"))

    # Una cancelada no sale en «Cuentas por pagar»: se mira en la lista de Compras
    compras = logged_in_client.get(URL).json()

    # Sin pagos activos «debe» su total, pero ya no se va a pagar: no esta vencida
    assert [(c["id"], c["estado"], c["vencida"]) for c in compras] == [
        (compra["id"], "anulado", False)
    ]


# ---------- Hora de registro (historia 9i) ----------


def test_accounts_payable_returns_registration_time(logged_in_client, session):
    antes = datetime.now(timezone.utc)
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    _register(
        logged_in_client, proveedor_id, [_line(pan)], condicion="credito", fecha_vencimiento=_vence()
    )

    [cuenta] = logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()

    # La fecha y hora de registro, para desempatar el orden junto a los gastos en el front
    assert datetime.fromisoformat(cuenta["created_at"]) >= antes


# ---------- Proveedor eliminado (historia 2g) ----------


def test_accounts_payable_keeps_deleted_supplier_name(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client, nombre="Proveedor Viejo")
    pan = _create_item(logged_in_client, session)
    _register(
        logged_in_client, proveedor_id, [_line(pan)], condicion="credito", fecha_vencimiento=_vence()
    )
    eliminado = logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{proveedor_id}", headers=_csrf_headers(logged_in_client)
    )
    assert eliminado.status_code == 204

    cuentas = logged_in_client.get(ACCOUNTS_PAYABLE_URL).json()

    # Eliminar el proveedor no borra su historial: la compra sigue con su nombre
    assert [cuenta["proveedor_nombre"] for cuenta in cuentas] == ["Proveedor Viejo"]
