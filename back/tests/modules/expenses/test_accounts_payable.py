"""Historia 9i: los gastos a credito en «Cuentas por pagar». Solo los gastos a credito que no estan
eliminados; lo pagado (`pagado`) y la deuda (`saldo`, el monto menos los pagos activos) se calculan
al consultar."""

import re
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from app.core import dates
from app.modules.banks.models import Bank
from app.modules.expense_types.models import ExpenseType
from app.modules.expenses.models import Expense, ExpensePayment
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from tests.modules.purchase_invoices.test_locking import _sql_sent
from tests.modules.purchase_invoices.test_router import _clock_at
from tests.modules.expenses.test_router import (
    THIRD_PARTIES_URL,
    THIRD_PARTY_DATA,
    _create_third_party,
    _csrf_headers,
    _expense,
    _other_company,
    _post,
)

ACCOUNTS_PAYABLE_URL = "/api/v1/expenses/accounts-payable"
# Un vencimiento lejano sirve para cualquier fecha de gasto
VENCE = "2027-01-31"


def _credit(logged_in_client, tercero_id: int, **overrides) -> dict:
    """Registra un gasto a credito y devuelve su respuesta."""
    body = _expense(
        logged_in_client, tercero_id, condicion="credito", fecha_vencimiento=VENCE, **overrides
    )
    return _post(logged_in_client, body).json()


def _accounts_payable(logged_in_client) -> list[dict]:
    response = logged_in_client.get(ACCOUNTS_PAYABLE_URL)
    assert response.status_code == 200
    return response.json()


def test_accounts_payable_lists_only_credit_expenses_with_their_debt(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    _credit(logged_in_client, acreedor_id, numero_documento="CREDITO", monto="800000")
    _post(logged_in_client, _expense(logged_in_client, acreedor_id, numero_documento="CONTADO"))

    [cuenta] = _accounts_payable(logged_in_client)

    # El de contado nace pagado y no sale. El de credito, sin abonos, debe todo su monto
    assert cuenta["numero_documento"] == "CREDITO"
    assert cuenta["tercero_nombre"] == "Arrendador"
    assert cuenta["fecha_vencimiento"] == VENCE
    assert cuenta["monto"] == "800000.00"
    assert cuenta["pagado"] == "0.00"
    assert cuenta["saldo"] == "800000.00"


def _payment(
    session,
    gasto: dict,
    monto: str,
    estado: str = "activo",
    fecha: date = date(2026, 12, 20),
    **medio,
) -> ExpensePayment:
    """Un pago del gasto, escrito directo en la base: los abonos a gastos llegan con la 9j. La
    empresa y el autor son los del gasto."""
    expense = session.get(Expense, gasto["id"])
    pago = ExpensePayment(
        empresa_id=expense.empresa_id,
        gasto_id=expense.id,
        monto=Decimal(monto),
        fecha=fecha,
        estado=estado,
        medio=medio.get("medio", "Efectivo"),
        numero_cuenta=medio.get("numero_cuenta", ""),
        referencia=medio.get("referencia", ""),
        created_by_id=expense.created_by_id,
        updated_by_id=expense.created_by_id,
    )
    session.add(pago)
    session.flush()
    # Se relee de la base, como lo leeria la API en uso real: el monto queda con sus centavos
    # ("300000.00"), no como se escribio aqui
    session.refresh(pago)
    return pago


def test_accounts_payable_subtracts_only_active_payments_from_the_debt(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    gasto = _credit(logged_in_client, acreedor_id, monto="800000")
    _payment(session, gasto, "300000")
    _payment(session, gasto, "100000", estado="anulado")

    [cuenta] = _accounts_payable(logged_in_client)

    # El anulado no cuenta: se pagaron 300.000 de 800.000
    assert cuenta["pagado"] == "300000.00"
    assert cuenta["saldo"] == "500000.00"


def test_accounts_payable_excludes_deleted_expenses(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    _credit(logged_in_client, acreedor_id, numero_documento="VIVO")
    borrado = _credit(logged_in_client, acreedor_id, numero_documento="BORRADO")
    logged_in_client.delete(
        f"/api/v1/expenses/{borrado['id']}", headers=_csrf_headers(logged_in_client)
    )

    numeros = [cuenta["numero_documento"] for cuenta in _accounts_payable(logged_in_client)]

    assert numeros == ["VIVO"]


def test_accounts_payable_returns_only_current_company(logged_in_client, session):
    otra = _other_company(session)
    ajeno = third_parties_service.create_third_party(
        session,
        otra.id,
        ThirdPartyCreate(tipo="acreedor", nombre="Acreedor Ajeno", **THIRD_PARTY_DATA),
    )
    tipo_ajeno = ExpenseType(empresa_id=otra.id, nombre="Ajeno")
    session.add(tipo_ajeno)
    session.flush()
    session.add(
        Expense(
            empresa_id=otra.id,
            tipo_gasto_id=tipo_ajeno.id,
            tercero_id=ajeno.id,
            numero_documento="AJENO",
            descripcion="De otra empresa",
            monto=Decimal("1000"),
            fecha=date(2026, 12, 1),
            condicion="credito",
            fecha_vencimiento=date(2027, 1, 31),
        )
    )
    session.flush()

    assert _accounts_payable(logged_in_client) == []


def test_accounts_payable_lists_most_recent_first(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    for numero, fecha in [
        ("VIEJO", "2026-11-01"),
        ("MISMO-DIA-1", "2026-12-10"),
        ("RECIENTE", "2026-12-15"),
        ("MISMO-DIA-2", "2026-12-10"),
    ]:
        _credit(logged_in_client, acreedor_id, numero_documento=numero, fecha=fecha)

    numeros = [cuenta["numero_documento"] for cuenta in _accounts_payable(logged_in_client)]

    # La fecha mas reciente primero; con la misma fecha, el ultimo registrado
    assert numeros == ["RECIENTE", "MISMO-DIA-2", "MISMO-DIA-1", "VIEJO"]


def test_accounts_payable_keeps_the_name_of_a_deleted_creditor(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    _credit(logged_in_client, acreedor_id)
    logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{acreedor_id}", headers=_csrf_headers(logged_in_client)
    )

    [cuenta] = _accounts_payable(logged_in_client)

    assert cuenta["tercero_nombre"] == "Arrendador"


def test_accounts_payable_returns_registration_time(logged_in_client):
    antes = datetime.now(ZoneInfo("UTC"))
    acreedor_id = _create_third_party(logged_in_client)
    _credit(logged_in_client, acreedor_id)

    [cuenta] = _accounts_payable(logged_in_client)

    # La fecha y hora de registro, para desempatar el orden junto a las compras en el front
    assert datetime.fromisoformat(cuenta["created_at"]) >= antes


def test_accounts_payable_requires_authentication(client):
    response = client.get(ACCOUNTS_PAYABLE_URL)

    assert response.status_code == 401


def _credit_with_payment(logged_in_client, session, numero: str) -> None:
    """Un gasto a credito con un pago, de un acreedor nuevo: asi cada gasto trae todo lo que la
    respuesta tiene que leer."""
    acreedor_id = _create_third_party(
        logged_in_client, nombre=f"Acreedor {numero}", documento=numero
    )
    gasto = _credit(logged_in_client, acreedor_id, numero_documento=f"FE-{numero}")
    _payment(session, gasto, "1000")


def test_accounts_payable_reads_the_same_number_of_queries_with_more_expenses(
    logged_in_client, session, connection
):
    # La lista no hace unas consultas por cada gasto: con uno o con tres, salen las mismas
    _credit_with_payment(logged_in_client, session, "1")
    session.expire_all()
    with _sql_sent(connection) as con_uno:
        assert len(_accounts_payable(logged_in_client)) == 1

    _credit_with_payment(logged_in_client, session, "2")
    _credit_with_payment(logged_in_client, session, "3")
    session.expire_all()
    with _sql_sent(connection) as con_tres:
        cuentas = _accounts_payable(logged_in_client)

    assert len(cuentas) == 3
    assert all(cuenta["pagado"] == "1000.00" for cuenta in cuentas)
    assert len(con_tres) == len(con_uno)


# ---------- Cuenta del acreedor (historia 9j) ----------


def test_accounts_payable_returns_creditor_account_or_none(logged_in_client, session):
    # La ventana del abono ofrece la cuenta del acreedor ya elegida
    bancolombia = Bank(nombre="Bancolombia")
    session.add(bancolombia)
    session.commit()
    con_cuenta_id = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={
            "tipo": "acreedor",
            "nombre": "Acreedor con cuenta",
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
    sin_cuenta_id = _create_third_party(logged_in_client)
    con_cuenta = _credit(logged_in_client, con_cuenta_id, numero_documento="CON")
    sin_cuenta = _credit(logged_in_client, sin_cuenta_id, numero_documento="SIN")

    cuentas = {
        cuenta["id"]: cuenta["acreedor_cuenta"] for cuenta in _accounts_payable(logged_in_client)
    }

    assert cuentas == {
        con_cuenta["id"]: {"banco": "Bancolombia", "numero_cuenta": "0123456789"},
        sin_cuenta["id"]: None,
    }


# ---------- Resumen de pago (historia 9m) ----------


def test_accounts_payable_returns_active_payments_oldest_first_with_remaining_balance(
    logged_in_client, session
):
    acreedor_id = _create_third_party(logged_in_client)
    gasto = _credit(logged_in_client, acreedor_id, monto="800000")
    # Se registran en desorden: el del 22 primero; despues dos del 18, en ese orden
    del_22 = _payment(
        session, gasto, "100000", fecha=date(2026, 12, 22), medio="Nequi", referencia="M-1"
    )
    primero_del_18 = _payment(session, gasto, "300000", fecha=date(2026, 12, 18))
    segundo_del_18 = _payment(
        session,
        gasto,
        "50000",
        fecha=date(2026, 12, 18),
        medio="Bancolombia",
        numero_cuenta="0123456789",
        referencia="TRX-2",
    )

    [cuenta] = _accounts_payable(logged_in_client)

    # Debia $800.000: tras $300.000 faltan $500.000, tras $50.000 faltan $450.000 y tras $100.000,
    # $350.000. Los del 18 van en el orden en que se registraron
    assert cuenta["pagos"] == [
        {
            "id": primero_del_18.id,
            "fecha": "2026-12-18",
            "monto": "300000.00",
            "falta": "500000.00",
            "medio": "Efectivo",
            "numero_cuenta": "",
            "referencia": "",
        },
        {
            "id": segundo_del_18.id,
            "fecha": "2026-12-18",
            "monto": "50000.00",
            "falta": "450000.00",
            "medio": "Bancolombia",
            "numero_cuenta": "0123456789",
            "referencia": "TRX-2",
        },
        {
            "id": del_22.id,
            "fecha": "2026-12-22",
            "monto": "100000.00",
            "falta": "350000.00",
            "medio": "Nequi",
            "numero_cuenta": "",
            "referencia": "M-1",
        },
    ]
    assert cuenta["pagado"] == "450000.00"
    assert cuenta["saldo"] == "350000.00"


def test_accounts_payable_leaves_out_voided_payments(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    gasto = _credit(logged_in_client, acreedor_id, monto="800000")
    _payment(session, gasto, "100000", estado="anulado", fecha=date(2026, 12, 18))
    _payment(session, gasto, "300000", fecha=date(2026, 12, 20))

    [cuenta] = _accounts_payable(logged_in_client)

    # El anulado no sale ni cuenta: solo el de $300.000, y faltan $500.000
    assert [(pago["monto"], pago["falta"]) for pago in cuenta["pagos"]] == [
        ("300000.00", "500000.00")
    ]


def test_accounts_payable_returns_no_payments_for_expense_without_payments(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    _credit(logged_in_client, acreedor_id)

    [cuenta] = _accounts_payable(logged_in_client)

    # El front muestra «Todavia no hay abonos»
    assert cuenta["pagos"] == []


# ---------- Vencidos (historia 9k) ----------


def _credit_expense_due_dec_5(logged_in_client, monkeypatch) -> dict:
    """Un gasto a credito de $800.000 del 2026-12-01 que vence el 2026-12-05, sin abonos. Cada test
    pone despues el reloj en el dia en que consulta."""
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-01"))
    acreedor_id = _create_third_party(logged_in_client)
    body = _expense(
        logged_in_client,
        acreedor_id,
        fecha="2026-12-01",
        condicion="credito",
        fecha_vencimiento="2026-12-05",
        monto="800000",
    )
    return _post(logged_in_client, body).json()


def test_accounts_payable_marks_overdue_expense_with_debt(logged_in_client, monkeypatch):
    gasto = _credit_expense_due_dec_5(logged_in_client, monkeypatch)
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-10"))

    cuentas = _accounts_payable(logged_in_client)

    # Vencio el 5 y el 10 todavia debe todo: esta vencido
    assert [(cuenta["id"], cuenta["vencido"]) for cuenta in cuentas] == [(gasto["id"], True)]


def test_accounts_payable_expense_due_today_is_not_overdue(logged_in_client, monkeypatch):
    gasto = _credit_expense_due_dec_5(logged_in_client, monkeypatch)
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-05"))

    cuentas = _accounts_payable(logged_in_client)

    # Vence hoy: todavia no esta vencido (lo estara desde mañana)
    assert [(cuenta["id"], cuenta["vencido"]) for cuenta in cuentas] == [(gasto["id"], False)]


def test_accounts_payable_paid_expense_with_past_due_date_is_not_overdue(
    logged_in_client, monkeypatch
):
    gasto = _credit_expense_due_dec_5(logged_in_client, monkeypatch)
    abono = logged_in_client.post(
        f"/api/v1/expenses/{gasto['id']}/payments",
        json={"monto": "800000", "medio": "Efectivo"},
        headers=_csrf_headers(logged_in_client),
    )
    assert abono.status_code == 201
    monkeypatch.setattr(dates, "datetime", _clock_at("2026-12-10"))

    cuentas = _accounts_payable(logged_in_client)

    # Vencio el 5, pero un abono de $800.000 lo pago del todo: no esta vencido
    assert [(cuenta["id"], cuenta["saldo"], cuenta["vencido"]) for cuenta in cuentas] == [
        (gasto["id"], "0.00", False)
    ]


def test_accounts_payable_reads_the_creditors_once(logged_in_client, connection):
    # Los acreedores se leen una sola vez para la respuesta (code review del modulo)
    acreedor_id = _create_third_party(logged_in_client)
    _credit(logged_in_client, acreedor_id)

    with _sql_sent(connection) as enviadas:
        assert len(_accounts_payable(logged_in_client)) == 1

    lecturas = [
        sql for sql, _ in enviadas if re.search(r"FROM terceros\b(?!_)", sql) and "SELECT" in sql
    ]
    assert len(lecturas) == 1
