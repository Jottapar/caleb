from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.expense_types.models import ExpenseType
from app.modules.expenses.models import Expense, ExpensePayment
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate

URL = "/api/v1/expenses"
TYPES_URL = "/api/v1/expense-types"
THIRD_PARTIES_URL = "/api/v1/third-parties"
# Los campos obligatorios de un tercero; cada test cambia solo tipo, nombre y documento.
THIRD_PARTY_DATA = {
    "documento": "123",
    "email": "tercero@example.com",
    "telefono": "3001234567",
    "direccion": "Calle 1 # 2-3",
}
# Una fecha pasada cualquiera: la factura llego hace unos dias.
FECHA = "2026-12-01"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _today_in_colombia():
    return datetime.now(ZoneInfo("America/Bogota")).date()


def _type_id(logged_in_client, nombre: str = "Administrativo") -> int:
    return next(t["id"] for t in logged_in_client.get(TYPES_URL).json() if t["nombre"] == nombre)


def _create_third_party(logged_in_client, tipo="acreedor", nombre="Arrendador", documento="900") -> int:
    return logged_in_client.post(
        THIRD_PARTIES_URL,
        json={"tipo": tipo, "nombre": nombre, **THIRD_PARTY_DATA, "documento": documento},
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]


def _expense(logged_in_client, tercero_id: int, **overrides) -> dict:
    body = {
        "tipo_gasto_id": _type_id(logged_in_client),
        "tercero_id": tercero_id,
        "numero_documento": "FE-100",
        "descripcion": "Arriendo de diciembre",
        "monto": "1500000",
        "fecha": FECHA,
        "condicion": "contado",
    }
    body.update(overrides)
    return body


def _post(logged_in_client, body: dict):
    return logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client))


def _assert_rejected(session, response, status_code, message=None):
    """El gasto rechazado responde el error y no deja ningun gasto ni pago guardado."""
    assert response.status_code == status_code
    if message is not None:
        assert response.json()["message"] == message
    assert session.exec(select(Expense)).all() == []
    assert session.exec(select(ExpensePayment)).all() == []


def test_create_expense_returns_201_as_cash_due_on_its_date(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    tipo_id = _type_id(logged_in_client, "Administrativo")

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id))

    assert response.status_code == 201
    assert response.json() == {
        "id": response.json()["id"],
        "tipo_gasto_id": tipo_id,
        "tipo_gasto_nombre": "Administrativo",
        "tercero_id": acreedor_id,
        "tercero_nombre": "Arrendador",
        "numero_documento": "FE-100",
        "descripcion": "Arriendo de diciembre",
        "monto": "1500000.00",
        "fecha": FECHA,
        "condicion": "contado",
        "fecha_vencimiento": FECHA,
        "adjunto_ruta": "",
    }


def test_create_expense_creates_its_cash_payment(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)

    gasto = _post(logged_in_client, _expense(logged_in_client, acreedor_id)).json()

    pagos = session.exec(select(ExpensePayment)).all()
    assert len(pagos) == 1
    assert pagos[0].gasto_id == gasto["id"]
    assert pagos[0].monto == Decimal("1500000.00")
    assert pagos[0].fecha.isoformat() == FECHA
    assert pagos[0].estado == "activo"
    assert pagos[0].medio == "Sin registrar"


def test_create_expense_accepts_today_in_colombia(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    hoy = _today_in_colombia().isoformat()

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id, fecha=hoy))

    assert response.status_code == 201
    assert response.json()["fecha"] == hoy


def test_create_expense_returns_422_when_date_is_after_today(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    manana = (_today_in_colombia() + timedelta(days=1)).isoformat()

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id, fecha=manana))

    _assert_rejected(session, response, 422, "La fecha del gasto no puede ser posterior a hoy")


@pytest.mark.parametrize("monto", ["0", "-1"])
def test_create_expense_returns_422_when_amount_is_not_greater_than_zero(
    logged_in_client, session, monto
):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id, monto=monto))

    _assert_rejected(session, response, 422, "El monto del gasto debe ser mayor que 0")


@pytest.mark.parametrize(
    "campo",
    ["tipo_gasto_id", "tercero_id", "numero_documento", "descripcion", "monto", "fecha", "condicion"],
)
def test_create_expense_returns_422_when_a_field_is_missing(logged_in_client, session, campo):
    acreedor_id = _create_third_party(logged_in_client)
    body = _expense(logged_in_client, acreedor_id)
    del body[campo]

    response = _post(logged_in_client, body)

    _assert_rejected(session, response, 422)


@pytest.mark.parametrize(
    ("campo", "message"),
    [
        ("numero_documento", "El numero de factura es obligatorio"),
        ("descripcion", "La descripcion del gasto es obligatoria"),
    ],
)
def test_create_expense_returns_422_when_invoice_number_or_description_is_blank(
    logged_in_client, session, campo, message
):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id, **{campo: "   "}))

    _assert_rejected(session, response, 422, message)


@pytest.mark.parametrize(
    ("campo", "largo", "message"),
    [
        ("numero_documento", 31, "El numero de factura no puede tener mas de 30 caracteres"),
        ("descripcion", 256, "La descripcion del gasto no puede tener mas de 255 caracteres"),
    ],
)
def test_create_expense_returns_422_when_invoice_number_or_description_is_too_long(
    logged_in_client, session, campo, largo, message
):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(
        logged_in_client, _expense(logged_in_client, acreedor_id, **{campo: "a" * largo})
    )

    _assert_rejected(session, response, 422, message)


@pytest.mark.parametrize("tipo", ["proveedor", "cliente"])
def test_create_expense_returns_422_when_third_party_is_not_a_creditor(
    logged_in_client, session, tipo
):
    tercero_id = _create_third_party(logged_in_client, tipo=tipo, nombre="Otro")

    response = _post(logged_in_client, _expense(logged_in_client, tercero_id))

    _assert_rejected(session, response, 422, "El tercero del gasto debe ser un acreedor")


def test_create_expense_returns_422_when_creditor_is_inactive(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    logged_in_client.patch(
        f"{THIRD_PARTIES_URL}/{acreedor_id}",
        json={"activo": False},
        headers=_csrf_headers(logged_in_client),
    )

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id))

    _assert_rejected(session, response, 422, "El acreedor Arrendador esta inactivo")


def test_create_expense_returns_404_when_creditor_is_deleted(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{acreedor_id}", headers=_csrf_headers(logged_in_client)
    )

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id))

    _assert_rejected(session, response, 404, f"Acreedor con id {acreedor_id} no encontrado")


def _other_company(session) -> Company:
    otra = Company(nombre="Otra Empresa")
    session.add(otra)
    session.flush()
    return otra


def test_create_expense_returns_404_when_creditor_is_from_another_company(
    logged_in_client, session
):
    ajeno_id = third_parties_service.create_third_party(
        session,
        _other_company(session).id,
        ThirdPartyCreate(tipo="acreedor", nombre="Acreedor Ajeno", **THIRD_PARTY_DATA),
    ).id

    response = _post(logged_in_client, _expense(logged_in_client, ajeno_id))

    _assert_rejected(session, response, 404, f"Acreedor con id {ajeno_id} no encontrado")


def test_create_expense_returns_404_when_expense_type_is_from_another_company(
    logged_in_client, session
):
    acreedor_id = _create_third_party(logged_in_client)
    ajeno = ExpenseType(empresa_id=_other_company(session).id, nombre="Ajeno")
    session.add(ajeno)
    session.flush()

    response = _post(
        logged_in_client, _expense(logged_in_client, acreedor_id, tipo_gasto_id=ajeno.id)
    )

    _assert_rejected(session, response, 404, f"Tipo de gasto con id {ajeno.id} no encontrado")


def test_create_expense_returns_422_when_creditor_already_has_that_invoice_number_ignoring_case(
    logged_in_client, session
):
    acreedor_id = _create_third_party(logged_in_client)
    _post(logged_in_client, _expense(logged_in_client, acreedor_id, numero_documento="FE-100"))

    response = _post(
        logged_in_client, _expense(logged_in_client, acreedor_id, numero_documento=" fe-100 ")
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya registraste la factura fe-100 de este acreedor"
    assert len(session.exec(select(Expense)).all()) == 1
    assert len(session.exec(select(ExpensePayment)).all()) == 1


def test_create_expense_allows_the_same_invoice_number_for_another_creditor(logged_in_client):
    arrendador_id = _create_third_party(logged_in_client)
    energia_id = _create_third_party(logged_in_client, nombre="Energía", documento="901")
    _post(logged_in_client, _expense(logged_in_client, arrendador_id))

    response = _post(logged_in_client, _expense(logged_in_client, energia_id))

    assert response.status_code == 201


def test_create_expense_requires_authentication(client):
    response = client.post(URL, json={})

    assert response.status_code == 401


def _list(logged_in_client) -> list[dict]:
    response = logged_in_client.get(URL)
    assert response.status_code == 200
    return response.json()


def test_list_expenses_returns_newest_date_first_and_latest_registered_on_ties(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    for numero, fecha in [
        ("VIEJO", "2026-11-01"),
        ("MISMO-DIA-1", "2026-12-10"),
        ("RECIENTE", "2026-12-15"),
        ("MISMO-DIA-2", "2026-12-10"),
    ]:
        _post(
            logged_in_client,
            _expense(logged_in_client, acreedor_id, numero_documento=numero, fecha=fecha),
        )

    numeros = [gasto["numero_documento"] for gasto in _list(logged_in_client)]

    assert numeros == ["RECIENTE", "MISMO-DIA-2", "MISMO-DIA-1", "VIEJO"]


def test_list_expenses_includes_the_type_and_creditor_names(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    marketing_id = _type_id(logged_in_client, "Marketing")
    _post(logged_in_client, _expense(logged_in_client, acreedor_id, tipo_gasto_id=marketing_id))

    [gasto] = _list(logged_in_client)

    assert gasto["fecha"] == FECHA
    assert gasto["numero_documento"] == "FE-100"
    assert gasto["tercero_nombre"] == "Arrendador"
    assert gasto["tipo_gasto_nombre"] == "Marketing"
    assert gasto["monto"] == "1500000.00"
    assert gasto["condicion"] == "contado"


def test_list_expenses_keeps_the_name_of_a_deleted_creditor(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)
    _post(logged_in_client, _expense(logged_in_client, acreedor_id))
    logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{acreedor_id}", headers=_csrf_headers(logged_in_client)
    )

    [gasto] = _list(logged_in_client)

    assert gasto["tercero_nombre"] == "Arrendador"


def test_list_expenses_hides_deleted_expenses(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)
    _post(logged_in_client, _expense(logged_in_client, acreedor_id, numero_documento="VIVO"))
    borrado = _post(
        logged_in_client, _expense(logged_in_client, acreedor_id, numero_documento="BORRADO")
    ).json()
    # Eliminar un gasto es la 10d: aqui se marca a mano, como lo dejaria el borrado logico
    gasto = session.get(Expense, borrado["id"])
    gasto.deleted_at = datetime.now(ZoneInfo("UTC"))
    session.add(gasto)
    session.flush()

    numeros = [g["numero_documento"] for g in _list(logged_in_client)]

    assert numeros == ["VIVO"]


def test_list_expenses_hides_other_companies_expenses(logged_in_client, session):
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
            fecha=_today_in_colombia(),
            fecha_vencimiento=_today_in_colombia(),
        )
    )
    session.flush()

    assert _list(logged_in_client) == []


def test_list_expenses_requires_authentication(client):
    response = client.get(URL)

    assert response.status_code == 401


# ---------- A credito (historia 10e) ----------


def test_create_expense_on_credit_returns_201_without_payments(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(
        logged_in_client,
        _expense(
            logged_in_client, acreedor_id, condicion="credito", fecha_vencimiento="2026-12-31"
        ),
    )

    assert response.status_code == 201
    assert response.json()["condicion"] == "credito"
    assert response.json()["fecha_vencimiento"] == "2026-12-31"
    assert session.exec(select(ExpensePayment)).all() == []


def test_create_expense_on_credit_accepts_a_due_date_that_already_passed(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(
        logged_in_client,
        _expense(
            logged_in_client,
            acreedor_id,
            fecha="2026-11-01",
            condicion="credito",
            fecha_vencimiento="2026-11-15",
        ),
    )

    assert response.status_code == 201
    assert response.json()["fecha_vencimiento"] == "2026-11-15"


def test_create_expense_on_credit_accepts_a_due_date_equal_to_its_date(logged_in_client):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(
        logged_in_client,
        _expense(logged_in_client, acreedor_id, condicion="credito", fecha_vencimiento=FECHA),
    )

    assert response.status_code == 201
    assert response.json()["fecha_vencimiento"] == FECHA


def test_create_expense_returns_422_when_credit_has_no_due_date(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id, condicion="credito"))

    _assert_rejected(
        session, response, 422, "La fecha de vencimiento es obligatoria en un gasto a credito"
    )


def test_create_expense_returns_422_when_due_date_is_before_its_date(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(
        logged_in_client,
        _expense(
            logged_in_client, acreedor_id, condicion="credito", fecha_vencimiento="2026-11-30"
        ),
    )

    _assert_rejected(
        session,
        response,
        422,
        "La fecha de vencimiento no puede ser anterior a la fecha del gasto",
    )


def test_create_expense_returns_422_when_condition_is_invalid(logged_in_client, session):
    acreedor_id = _create_third_party(logged_in_client)

    response = _post(logged_in_client, _expense(logged_in_client, acreedor_id, condicion="fiado"))

    _assert_rejected(session, response, 422, "Condicion invalida: fiado")
