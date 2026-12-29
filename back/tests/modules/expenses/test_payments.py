"""Historia 9j: abonos a un gasto a credito, con las reglas del abono a proveedores (9b y 9f). Solo a
un gasto a credito, no eliminado y con deuda; la fecha la pone el backend con el dia de hoy en
Colombia y la deuda baja sola (se calcula, no se guarda)."""

from datetime import date
from decimal import Decimal

import pytest
from sqlmodel import select

from app.modules.banks.models import Bank
from app.modules.expense_types.models import ExpenseType
from app.modules.expenses.models import Expense, ExpensePayment
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from tests.modules.purchase_invoices.test_locking import _sql_sent
from tests.modules.expenses.test_router import (
    THIRD_PARTIES_URL,
    THIRD_PARTY_DATA,
    URL,
    _create_third_party,
    _csrf_headers,
    _expense,
    _other_company,
    _post,
    _today_in_colombia,
)

# Un vencimiento lejano sirve para cualquier fecha de gasto
VENCE = "2027-01-31"


def _credit_expense(logged_in_client, tercero_id: int | None = None, **overrides) -> dict:
    """Un gasto a credito de $800.000, sin abonos. Sin acreedor, crea uno sin cuenta."""
    if tercero_id is None:
        tercero_id = _create_third_party(logged_in_client)
    body = _expense(
        logged_in_client,
        tercero_id,
        condicion="credito",
        fecha_vencimiento=VENCE,
        monto="800000",
        **overrides,
    )
    return _post(logged_in_client, body).json()


def _pay(logged_in_client, expense_id, **body):
    # Los tests que no prueban el medio abonan en efectivo
    body.setdefault("medio", "Efectivo")
    return logged_in_client.post(
        f"{URL}/{expense_id}/payments", json=body, headers=_csrf_headers(logged_in_client)
    )


def _payment_rows(session, expense_id) -> list[ExpensePayment]:
    """Los pagos del gasto tal como quedaron en la tabla, del primero al ultimo."""
    return session.exec(
        select(ExpensePayment)
        .where(ExpensePayment.gasto_id == expense_id)
        .order_by(ExpensePayment.id)
    ).all()


def test_register_payment_saves_it_with_today_date_and_lowers_balance(logged_in_client, session):
    gasto = _credit_expense(logged_in_client)

    response = _pay(logged_in_client, gasto["id"], monto="300000")

    assert response.status_code == 201
    # Debia $800.000 y abono $300.000: quedan $500.000
    assert response.json()["pagado"] == "300000.00"
    assert response.json()["saldo"] == "500000.00"
    [pago] = _payment_rows(session, gasto["id"])
    assert pago.fecha == _today_in_colombia()
    assert pago.estado == "activo"
    assert (pago.medio, pago.numero_cuenta, pago.referencia) == ("Efectivo", "", "")


def _assert_rejected(session, response, expense_id, status_code=422, message=None):
    """El abono se rechazo y no quedo ningun pago en el gasto."""
    assert response.status_code == status_code
    if message:
        assert response.json()["message"] == message
    assert _payment_rows(session, expense_id) == []


def test_payment_that_covers_the_debt_keeps_expense_in_accounts_payable_with_zero_balance(
    logged_in_client, session
):
    gasto = _credit_expense(logged_in_client)
    _pay(logged_in_client, gasto["id"], monto="300000")

    response = _pay(logged_in_client, gasto["id"], monto="500000")

    # Debia $800.000: tras $300.000 y $500.000 no falta nada
    assert response.json()["saldo"] == "0.00"
    # Pagado del todo, sigue en la lista: el front lo muestra como «Pagado»
    cuentas = logged_in_client.get(f"{URL}/accounts-payable").json()
    assert [(cuenta["id"], cuenta["saldo"]) for cuenta in cuentas] == [(gasto["id"], "0.00")]


def test_register_payment_rejects_amount_greater_than_balance(logged_in_client, session):
    # Debe $800.000
    gasto = _credit_expense(logged_in_client)

    response = _pay(logged_in_client, gasto["id"], monto="800000.01")

    _assert_rejected(
        session, response, gasto["id"], message="El abono no puede ser mayor que la deuda del gasto"
    )


def test_register_payment_rejects_paid_expense(logged_in_client, session):
    gasto = _credit_expense(logged_in_client)
    _pay(logged_in_client, gasto["id"], monto="800000")

    response = _pay(logged_in_client, gasto["id"], monto="1")

    # Ya no debe nada: cualquier abono es mayor que su deuda, y solo queda el primero
    assert response.status_code == 422
    assert response.json()["message"] == "El abono no puede ser mayor que la deuda del gasto"
    assert len(_payment_rows(session, gasto["id"])) == 1


@pytest.mark.parametrize("monto", ["0", "-100"])
def test_register_payment_rejects_zero_or_negative_amount(logged_in_client, session, monto):
    gasto = _credit_expense(logged_in_client)

    response = _pay(logged_in_client, gasto["id"], monto=monto)

    _assert_rejected(session, response, gasto["id"], message="El abono debe ser mayor que 0")


@pytest.mark.parametrize("monto", ["20.000", "10.100"])
def test_register_payment_with_more_than_two_written_decimals_explains_thousands(
    logged_in_client, session, monto
):
    # "20.000" casi siempre quiso decir veinte mil: se rechaza aunque los decimales sean ceros
    gasto = _credit_expense(logged_in_client)

    response = _pay(logged_in_client, gasto["id"], monto=monto)

    _assert_rejected(
        session,
        response,
        gasto["id"],
        message="Escribe el monto sin puntos de miles, por ejemplo 20000",
    )


def test_register_payment_rejects_cash_expense(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    # De contado: nace pagado, con su pago automatico por el total
    gasto = _post(logged_in_client, _expense(logged_in_client, acreedor_id)).json()

    response = _pay(logged_in_client, gasto["id"], monto="1000")

    assert response.status_code == 422
    assert response.json()["message"] == "Solo se puede abonar a un gasto a credito"
    # Solo sigue el pago de contado: el abono no se guardo
    assert [pago.monto for pago in _payment_rows(session, gasto["id"])] == [Decimal("1500000.00")]


def test_register_payment_returns_404_for_deleted_expense(logged_in_client, session):
    gasto = _credit_expense(logged_in_client)
    borrado = logged_in_client.delete(
        f"{URL}/{gasto['id']}", headers=_csrf_headers(logged_in_client)
    )
    assert borrado.status_code == 204

    response = _pay(logged_in_client, gasto["id"], monto="1000")

    # Para la API un gasto eliminado no existe
    _assert_rejected(session, response, gasto["id"], status_code=404)


def test_register_payment_returns_404_for_other_company_expense(logged_in_client, session):
    otra = _other_company(session)
    ajeno = third_parties_service.create_third_party(
        session,
        otra.id,
        ThirdPartyCreate(tipo="acreedor", nombre="Acreedor Ajeno", **THIRD_PARTY_DATA),
    )
    tipo_ajeno = ExpenseType(empresa_id=otra.id, nombre="Ajeno")
    session.add(tipo_ajeno)
    session.flush()
    ajeno_gasto = Expense(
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
    session.add(ajeno_gasto)
    session.flush()

    response = _pay(logged_in_client, ajeno_gasto.id, monto="500")

    _assert_rejected(session, response, ajeno_gasto.id, status_code=404)


def test_register_payment_requires_authentication(client):
    response = client.post(f"{URL}/1/payments", json={"monto": "1000", "medio": "Efectivo"})

    assert response.status_code == 401


def test_register_payment_saves_its_note_or_empty_when_missing(logged_in_client, session):
    gasto = _credit_expense(logged_in_client)

    _pay(logged_in_client, gasto["id"], monto="1000", nota="Pagado en la oficina")
    _pay(logged_in_client, gasto["id"], monto="2000")

    assert [pago.nota for pago in _payment_rows(session, gasto["id"])] == [
        "Pagado en la oficina",
        "",
    ]


def test_register_payment_rejects_note_longer_than_255(logged_in_client, session):
    gasto = _credit_expense(logged_in_client)

    response = _pay(logged_in_client, gasto["id"], monto="1000", nota="a" * 256)

    _assert_rejected(
        session, response, gasto["id"], message="La nota no puede tener mas de 255 caracteres"
    )


# ---------- Medio de pago y referencia (reglas de la 9f) ----------


def _credit_expense_with_account(logged_in_client, session) -> dict:
    """Un gasto a credito de $800.000 cuyo acreedor tiene cuenta Bancolombia · 0123456789. En el
    catalogo tambien esta Nequi, activo."""
    bancolombia = Bank(nombre="Bancolombia")
    session.add(bancolombia)
    session.add(Bank(nombre="Nequi"))
    session.commit()
    acreedor_id = logged_in_client.post(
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
    return _credit_expense(logged_in_client, acreedor_id)


def _medio_of_payment(session, expense_id) -> tuple[str, str, str]:
    [pago] = _payment_rows(session, expense_id)
    return (pago.medio, pago.numero_cuenta, pago.referencia)


def test_register_payment_with_creditor_account_saves_medio_cuenta_and_referencia(
    logged_in_client, session
):
    gasto = _credit_expense_with_account(logged_in_client, session)

    response = _pay(
        logged_in_client,
        gasto["id"],
        monto="5000",
        medio="Bancolombia",
        numero_cuenta="0123456789",
        referencia="TRX-88213",
    )

    assert response.status_code == 201
    assert _medio_of_payment(session, gasto["id"]) == ("Bancolombia", "0123456789", "TRX-88213")


def test_register_payment_in_cash_without_account(logged_in_client, session):
    gasto = _credit_expense_with_account(logged_in_client, session)

    response = _pay(logged_in_client, gasto["id"], monto="5000", medio="Efectivo")

    assert response.status_code == 201
    assert _medio_of_payment(session, gasto["id"]) == ("Efectivo", "", "")


def test_register_payment_with_another_active_bank(logged_in_client, session):
    # La cuenta del acreedor es Bancolombia, pero se le pago por Nequi: no se sabe el numero
    gasto = _credit_expense_with_account(logged_in_client, session)

    response = _pay(logged_in_client, gasto["id"], monto="5000", medio="Nequi", referencia="M-55120")

    assert response.status_code == 201
    assert _medio_of_payment(session, gasto["id"]) == ("Nequi", "", "M-55120")


def test_register_payment_accepts_creditor_account_whose_bank_was_deactivated(
    logged_in_client, session
):
    # La cuenta del acreedor es Bancolombia · 0123456789; despues el catalogo desactiva Bancolombia
    gasto = _credit_expense_with_account(logged_in_client, session)
    bancolombia = session.exec(select(Bank).where(Bank.nombre == "Bancolombia")).one()
    bancolombia.activo = False
    session.add(bancolombia)
    session.commit()

    response = _pay(
        logged_in_client, gasto["id"], monto="5000", medio="Bancolombia", numero_cuenta="0123456789"
    )

    assert response.status_code == 201
    assert _medio_of_payment(session, gasto["id"]) == ("Bancolombia", "0123456789", "")


def test_register_payment_rejects_empty_medio(logged_in_client, session):
    # El front manda "" cuando no se eligio ningun medio
    gasto = _credit_expense_with_account(logged_in_client, session)

    response = _pay(logged_in_client, gasto["id"], monto="5000", medio="")

    _assert_rejected(session, response, gasto["id"], message="El medio de pago es obligatorio")


@pytest.mark.parametrize("medio", ["Banco Inventado", "Banco Cerrado", "Sin registrar"])
def test_register_payment_rejects_invalid_medio(logged_in_client, session, medio):
    # Solo valen "Efectivo" o un banco activo; "Sin registrar" no lo elige nadie
    gasto = _credit_expense_with_account(logged_in_client, session)
    session.add(Bank(nombre="Banco Cerrado", activo=False))
    session.commit()

    response = _pay(logged_in_client, gasto["id"], monto="5000", medio=medio)

    _assert_rejected(session, response, gasto["id"], message="Medio de pago invalido")


@pytest.mark.parametrize(
    ("medio", "numero_cuenta"),
    [
        ("Bancolombia", "9999999999"),  # el banco del acreedor, pero otro numero
        ("Nequi", "0123456789"),  # el numero del acreedor, pero otro banco
        ("Efectivo", "0123456789"),  # en efectivo no hay cuenta
    ],
)
def test_register_payment_rejects_account_that_is_not_the_creditors(
    logged_in_client, session, medio, numero_cuenta
):
    # La cuenta del acreedor es Bancolombia · 0123456789
    gasto = _credit_expense_with_account(logged_in_client, session)

    response = _pay(
        logged_in_client, gasto["id"], monto="5000", medio=medio, numero_cuenta=numero_cuenta
    )

    _assert_rejected(session, response, gasto["id"], message="La cuenta no es la del acreedor")


def test_register_payment_rejects_referencia_longer_than_100(logged_in_client, session):
    gasto = _credit_expense_with_account(logged_in_client, session)

    response = _pay(logged_in_client, gasto["id"], monto="5000", medio="Nequi", referencia="x" * 101)

    _assert_rejected(
        session, response, gasto["id"], message="La referencia no puede tener mas de 100 caracteres"
    )


def test_register_payment_locks_the_expense(logged_in_client, session, connection):
    # Si llegan dos abonos a la vez, el segundo espera al primero y valida contra la deuda que quedo
    gasto = _credit_expense(logged_in_client)

    with _sql_sent(connection) as enviadas:
        response = _pay(logged_in_client, gasto["id"], monto="1000")

    assert response.status_code == 201
    assert any("FROM gastos" in sql and "FOR UPDATE" in sql for sql, _ in enviadas)
