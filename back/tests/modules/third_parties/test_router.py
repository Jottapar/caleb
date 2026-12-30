import itertools

import pytest
from sqlmodel import select

from app.core.mixins import utc_now
from app.modules.banks.models import Bank
from app.modules.companies.models import Company
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.models import ThirdParty, ThirdPartyBankAccount
from app.modules.third_parties.schemas import ThirdPartyCreate
from app.modules.users.models import User
from tests.modules.third_parties.conftest import EMAIL

URL = "/api/v1/third-parties"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


_documentos = itertools.count(1001)


def _payload(**overrides) -> dict:
    """Un tercero valido, con todos los campos obligatorios; cada test cambia lo que prueba.
    Cada llamada trae un documento distinto, porque no se repite entre terceros del mismo tipo
    (historia 2k); el test que prueba el documento lo pone explicito."""
    return {
        "tipo": "cliente",
        "nombre": "Carlos",
        "documento": str(next(_documentos)),
        "email": "carlos@example.com",
        "telefono": "3001234567",
        "direccion": "Calle 1 # 2-3",
        **overrides,
    }


def _create(logged_in_client, **overrides) -> dict:
    response = logged_in_client.post(
        URL, json=_payload(**overrides), headers=_csrf_headers(logged_in_client)
    )
    assert response.status_code == 201, response.json()
    return response.json()


def _list(logged_in_client, tipo: str = "cliente", **params) -> list[dict]:
    """Los terceros de la primera pagina de un tipo (historia 2q: la lista pide pagina y tipo)."""
    response = logged_in_client.get(URL, params={"page": 1, "tipo": tipo, **params})
    assert response.status_code == 200, response.json()
    return response.json()["items"]


def _create_in_other_company(session) -> int:
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    ajeno = third_parties_service.create_third_party(
        session, otra_empresa.id, ThirdPartyCreate(**_payload(nombre="Tercero Ajeno"))
    )
    return ajeno.id


@pytest.fixture
def bank(session) -> Bank:
    # Los tests crean las tablas con create_all, sin la migracion que carga los bancos.
    bank = Bank(nombre="Bancolombia")
    session.add(bank)
    session.flush()
    return bank


@pytest.fixture
def inactive_bank(session) -> Bank:
    bank = Bank(nombre="Banco Cerrado", activo=False)
    session.add(bank)
    session.flush()
    return bank


# ---------- crear ----------


def test_create_third_party_returns_201_and_saved_data(logged_in_client):
    body = _create(logged_in_client, nombre="Ana Pérez", documento="123", email="ana@example.com")

    assert body["tipo"] == "cliente"
    assert body["nombre"] == "Ana Pérez"
    assert body["documento"] == "123"
    assert body["email"] == "ana@example.com"
    assert body["telefono"] == "3001234567"
    assert body["direccion"] == "Calle 1 # 2-3"
    assert body["activo"] is True
    assert body["cuenta_bancaria"] is None


def test_create_third_party_rejects_type_ambos(logged_in_client):
    # "ambos" ya no existe: quien es cliente y proveedor se registra dos veces.
    response = logged_in_client.post(
        URL, json=_payload(tipo="ambos"), headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Tipo de tercero invalido: ambos"


def test_same_person_can_be_registered_as_client_and_supplier(logged_in_client):
    cliente = _create(logged_in_client, tipo="cliente", documento="900123")
    proveedor = _create(logged_in_client, tipo="proveedor", documento="900123")

    assert cliente["id"] != proveedor["id"]
    tipos = [
        tercero["tipo"]
        for tercero in _list(logged_in_client, "cliente") + _list(logged_in_client, "proveedor")
    ]
    assert tipos == ["cliente", "proveedor"]


def test_create_creditor_returns_201_and_appears_in_list_as_acreedor(logged_in_client):
    # Historia 2m: el acreedor es un tercer tipo de tercero, a quien se le paga un gasto.
    response = logged_in_client.post(
        URL,
        json=_payload(tipo="acreedor", nombre="Arrendamientos SAS"),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    assert response.json()["tipo"] == "acreedor"
    listado = _list(logged_in_client, "acreedor")
    assert [(t["nombre"], t["tipo"]) for t in listado] == [("Arrendamientos SAS", "acreedor")]


def test_creditor_can_share_document_with_supplier_and_client(logged_in_client):
    # El documento no se repite dentro de un tipo (historia 2k), pero si entre tipos.
    _create(logged_in_client, tipo="cliente", documento="900123")
    _create(logged_in_client, tipo="proveedor", documento="900123")

    acreedor = _create(logged_in_client, tipo="acreedor", documento="900123")

    assert acreedor["documento"] == "900123"


@pytest.mark.parametrize("tipo", ["cliente", "proveedor", "acreedor"])
def test_create_rejects_document_of_another_third_party_of_same_type(logged_in_client, tipo):
    _create(logged_in_client, tipo=tipo, nombre="Carlos", documento="123")

    response = logged_in_client.post(
        URL,
        json=_payload(tipo=tipo, nombre="Otro Carlos", documento="123"),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == f"Ya existe un {tipo} con el documento 123"
    nombres = [tercero["nombre"] for tercero in _list(logged_in_client, tipo)]
    assert nombres == ["Carlos"]


def test_create_rejects_document_with_surrounding_spaces_of_existing_one(logged_in_client):
    _create(logged_in_client, nombre="Carlos", documento="123")

    response = logged_in_client.post(
        URL,
        json=_payload(nombre="Otro Carlos", documento=" 123 "),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya existe un cliente con el documento 123"


@pytest.mark.parametrize("tipo", ["cliente", "proveedor", "acreedor"])
def test_create_allows_document_of_a_deleted_third_party(logged_in_client, tipo):
    eliminado = _create(logged_in_client, tipo=tipo, nombre="Carlos", documento="123")
    _soft_delete(logged_in_client, eliminado["id"])

    nuevo = _create(logged_in_client, tipo=tipo, nombre="Otro Carlos", documento="123")

    assert nuevo["documento"] == "123"


def test_create_allows_document_of_a_third_party_in_other_company(logged_in_client, session):
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    third_parties_service.create_third_party(
        session, otra_empresa.id, ThirdPartyCreate(**_payload(nombre="Ajeno", documento="123"))
    )

    nuevo = _create(logged_in_client, nombre="Carlos", documento="123")

    assert nuevo["documento"] == "123"


def test_create_third_party_appears_in_list(logged_in_client):
    _create(logged_in_client, tipo="proveedor", nombre="Insumos SAS")

    nombres = [tercero["nombre"] for tercero in _list(logged_in_client, "proveedor")]

    assert "Insumos SAS" in nombres


def test_list_third_parties_only_returns_current_company(logged_in_client, session):
    _create_in_other_company(session)
    _create(logged_in_client, nombre="Tercero Propio")

    nombres = [tercero["nombre"] for tercero in _list(logged_in_client)]

    assert "Tercero Propio" in nombres
    assert "Tercero Ajeno" not in nombres


def test_create_third_party_rejects_invalid_type(logged_in_client):
    response = logged_in_client.post(
        URL, json=_payload(tipo="socio"), headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


@pytest.mark.parametrize("campo", ["nombre", "documento", "email", "telefono", "direccion"])
def test_create_third_party_rejects_empty_required_field(logged_in_client, campo):
    response = logged_in_client.post(
        URL, json=_payload(**{campo: "   "}), headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


@pytest.mark.parametrize("campo", ["documento", "email", "telefono", "direccion"])
def test_create_third_party_rejects_missing_required_field(logged_in_client, campo):
    payload = _payload()
    del payload[campo]

    response = logged_in_client.post(URL, json=payload, headers=_csrf_headers(logged_in_client))

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_third_party_requires_authentication(client):
    response = client.post(URL, json=_payload())

    assert response.status_code == 401


# ---------- cuenta bancaria al crear ----------


def test_create_provider_with_bank_account_returns_it(logged_in_client, bank):
    body = _create(
        logged_in_client,
        tipo="proveedor",
        cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "0123456789"},
    )

    assert body["cuenta_bancaria"] == {
        "banco_id": bank.id,
        "banco_nombre": "Bancolombia",
        "tipo_cuenta": "ahorros",
        "numero_cuenta": "0123456789",
    }


def test_create_third_party_without_bank_account_is_allowed_for_provider(logged_in_client):
    body = _create(logged_in_client, tipo="proveedor")

    assert body["cuenta_bancaria"] is None


def test_create_third_party_rejects_invalid_account_type(logged_in_client, bank):
    response = logged_in_client.post(
        URL,
        json=_payload(
            cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "nomina", "numero_cuenta": "123"}
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_third_party_rejects_empty_account_number(logged_in_client, bank):
    response = logged_in_client.post(
        URL,
        json=_payload(
            cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "  "}
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_third_party_rejects_incomplete_bank_account(logged_in_client, bank):
    response = logged_in_client.post(
        URL,
        json=_payload(cuenta_bancaria={"banco_id": bank.id}),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422


def test_create_third_party_rejects_unknown_bank(logged_in_client):
    response = logged_in_client.post(
        URL,
        json=_payload(
            cuenta_bancaria={"banco_id": 999999, "tipo_cuenta": "ahorros", "numero_cuenta": "123"}
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


def test_create_third_party_rejects_inactive_bank(logged_in_client, inactive_bank):
    response = logged_in_client.post(
        URL,
        json=_payload(
            cuenta_bancaria={
                "banco_id": inactive_bank.id,
                "tipo_cuenta": "ahorros",
                "numero_cuenta": "123",
            }
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


@pytest.mark.parametrize("email", ["carlos", "carlos@", "carlos@dominio", "car los@dominio.com"])
def test_create_third_party_rejects_invalid_email(logged_in_client, email):
    response = logged_in_client.post(
        URL, json=_payload(email=email), headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El correo no tiene un formato válido"


@pytest.mark.parametrize("telefono", ["300 123 4567", "300-1234567", "+573001234567", "abc"])
def test_create_third_party_rejects_phone_with_non_digits(logged_in_client, telefono):
    response = logged_in_client.post(
        URL, json=_payload(telefono=telefono), headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El teléfono solo puede tener números"


@pytest.mark.parametrize("numero_cuenta", ["0123-4567", "12 34", "ABC123"])
def test_create_third_party_rejects_account_number_with_non_digits(
    logged_in_client, bank, numero_cuenta
):
    response = logged_in_client.post(
        URL,
        json=_payload(
            cuenta_bancaria={
                "banco_id": bank.id,
                "tipo_cuenta": "ahorros",
                "numero_cuenta": numero_cuenta,
            }
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El número de cuenta solo puede tener números"


def test_create_third_party_accepts_account_number_with_20_digits(logged_in_client, bank):
    body = _create(
        logged_in_client,
        cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "1" * 20},
    )

    assert body["cuenta_bancaria"]["numero_cuenta"] == "1" * 20


def test_create_third_party_rejects_account_number_with_more_than_20_digits(
    logged_in_client, bank
):
    response = logged_in_client.post(
        URL,
        json=_payload(
            cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "1" * 21}
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El número de cuenta no puede tener más de 20 dígitos"


# ---------- editar ----------


def test_update_third_party_returns_200_and_updated_data(logged_in_client):
    created = _create(logged_in_client)

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "Carlos Actualizado", "direccion": "Carrera 9"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["nombre"] == "Carlos Actualizado"
    assert body["direccion"] == "Carrera 9"


@pytest.mark.parametrize("tipo", ["cliente", "proveedor"])
def test_update_rejects_document_of_another_third_party_of_same_type(logged_in_client, tipo):
    _create(logged_in_client, tipo=tipo, nombre="Carlos", documento="123")
    otro = _create(logged_in_client, tipo=tipo, nombre="Ana", documento="456")

    response = logged_in_client.patch(
        f"{URL}/{otro['id']}", json={"documento": "123"}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["message"] == f"Ya existe un {tipo} con el documento 123"
    documentos = {t["nombre"]: t["documento"] for t in _list(logged_in_client, tipo)}
    assert documentos["Ana"] == "456"


def test_update_keeping_its_own_document_is_allowed(logged_in_client):
    created = _create(logged_in_client, nombre="Carlos", documento="123")

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "Carlos Pérez", "documento": "123"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["documento"] == "123"


def test_update_third_party_accepts_same_type(logged_in_client):
    # El formulario de editar manda todos los campos, tipo incluido: el mismo tipo no es un cambio.
    created = _create(logged_in_client, tipo="proveedor")

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"tipo": "proveedor", "nombre": "Carlos Actualizado"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["tipo"] == "proveedor"


def test_update_third_party_rejects_type_change(logged_in_client):
    created = _create(logged_in_client, tipo="cliente")

    response = logged_in_client.patch(
        f"{URL}/{created['id']}", json={"tipo": "proveedor"}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El tipo de un tercero no se puede cambiar"
    listed = _list(logged_in_client, "cliente")
    assert listed[0]["tipo"] == "cliente"


def test_update_third_party_only_changes_sent_fields(logged_in_client):
    created = _create(logged_in_client, documento="999")

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "Carlos Actualizado"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["nombre"] == "Carlos Actualizado"
    assert body["documento"] == "999"


def test_update_third_party_rejects_invalid_type(logged_in_client):
    created = _create(logged_in_client)

    response = logged_in_client.patch(
        f"{URL}/{created['id']}", json={"tipo": "socio"}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


@pytest.mark.parametrize("campo", ["nombre", "documento", "email", "telefono", "direccion"])
def test_update_third_party_rejects_empty_required_field(logged_in_client, campo):
    created = _create(logged_in_client)

    response = logged_in_client.patch(
        f"{URL}/{created['id']}", json={campo: "   "}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_update_old_third_party_with_empty_fields_requires_completing_them(
    logged_in_client, session
):
    # Un tercero creado antes de la regla, con direccion vacia en la base.
    created = _create(logged_in_client)
    tercero = session.get(ThirdParty, created["id"])
    tercero.direccion = ""
    session.add(tercero)
    session.flush()

    sin_completar = logged_in_client.patch(
        f"{URL}/{created['id']}", json={"nombre": "Otro"}, headers=_csrf_headers(logged_in_client)
    )
    completando = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "Otro", "direccion": "Calle 5"},
        headers=_csrf_headers(logged_in_client),
    )

    assert sin_completar.status_code == 422
    assert completando.status_code == 200


def test_update_third_party_from_other_company_returns_404(logged_in_client, session):
    ajeno_id = _create_in_other_company(session)

    response = logged_in_client.patch(
        f"{URL}/{ajeno_id}",
        json={"nombre": "Intento de cambio"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


def test_update_third_party_can_deactivate(logged_in_client):
    created = _create(logged_in_client)

    response = logged_in_client.patch(
        f"{URL}/{created['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    assert response.json()["activo"] is False


def test_update_third_party_can_reactivate(logged_in_client):
    created = _create(logged_in_client)
    logged_in_client.patch(
        f"{URL}/{created['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    response = logged_in_client.patch(
        f"{URL}/{created['id']}", json={"activo": True}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    assert response.json()["activo"] is True


# ---------- editar y desactivar un acreedor (historia 2n) ----------


def test_update_creditor_returns_new_data_and_keeps_it_as_acreedor(logged_in_client):
    acreedor = _create(logged_in_client, tipo="acreedor", nombre="Arrendamientos SAS")

    response = logged_in_client.patch(
        f"{URL}/{acreedor['id']}",
        json={"nombre": "Arrendamientos del Valle SAS", "direccion": "Carrera 9"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    body = response.json()
    assert body["nombre"] == "Arrendamientos del Valle SAS"
    assert body["direccion"] == "Carrera 9"
    assert body["tipo"] == "acreedor"
    listado = _list(logged_in_client, "acreedor")
    assert [(t["nombre"], t["tipo"]) for t in listado] == [("Arrendamientos del Valle SAS", "acreedor")]


def test_creditor_can_be_deactivated_and_reactivated(logged_in_client):
    acreedor = _create(logged_in_client, tipo="acreedor")
    url = f"{URL}/{acreedor['id']}"

    apagado = logged_in_client.patch(url, json={"activo": False}, headers=_csrf_headers(logged_in_client))
    assert apagado.status_code == 200
    # Desactivar no lo saca de la lista: sigue ahi, apagado.
    assert [(t["id"], t["activo"]) for t in _list(logged_in_client, "acreedor")] == [(acreedor["id"], False)]

    prendido = logged_in_client.patch(url, json={"activo": True}, headers=_csrf_headers(logged_in_client))
    assert prendido.status_code == 200
    assert [(t["id"], t["activo"]) for t in _list(logged_in_client, "acreedor")] == [(acreedor["id"], True)]


@pytest.mark.parametrize("otro_tipo", ["proveedor", "cliente"])
def test_update_creditor_rejects_type_change(logged_in_client, otro_tipo):
    acreedor = _create(logged_in_client, tipo="acreedor")

    response = logged_in_client.patch(
        f"{URL}/{acreedor['id']}", json={"tipo": otro_tipo}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["message"] == "El tipo de un tercero no se puede cambiar"
    assert _list(logged_in_client, "acreedor")[0]["tipo"] == "acreedor"


# ---------- cuenta bancaria al editar ----------


def test_update_third_party_adds_bank_account(logged_in_client, bank):
    created = _create(logged_in_client, tipo="proveedor")

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"cuenta_bancaria": {"banco_id": bank.id, "tipo_cuenta": "corriente", "numero_cuenta": "555"}},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["cuenta_bancaria"]["numero_cuenta"] == "555"
    assert response.json()["cuenta_bancaria"]["tipo_cuenta"] == "corriente"


def test_update_third_party_replaces_bank_account(logged_in_client, bank):
    created = _create(
        logged_in_client,
        tipo="proveedor",
        cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "111"},
    )

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"cuenta_bancaria": {"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "222"}},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["cuenta_bancaria"]["numero_cuenta"] == "222"


def test_update_third_party_with_null_removes_bank_account(logged_in_client, bank):
    created = _create(
        logged_in_client,
        tipo="proveedor",
        cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "111"},
    )

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"cuenta_bancaria": None},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    assert response.json()["cuenta_bancaria"] is None


def test_update_third_party_without_bank_field_keeps_bank_account(logged_in_client, bank):
    created = _create(
        logged_in_client,
        tipo="proveedor",
        cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "111"},
    )

    response = logged_in_client.patch(
        f"{URL}/{created['id']}", json={"nombre": "Otro"}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    assert response.json()["cuenta_bancaria"]["numero_cuenta"] == "111"


# ---------- borrar ----------


@pytest.mark.parametrize("tipo", ["cliente", "proveedor", "acreedor"])
def test_delete_third_party_returns_204_and_removes_it(logged_in_client, tipo):
    created = _create(logged_in_client, tipo=tipo)

    response = logged_in_client.delete(
        f"{URL}/{created['id']}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204
    nombres = [tercero["nombre"] for tercero in _list(logged_in_client, tipo)]
    assert "Carlos" not in nombres


def test_delete_third_party_with_bank_account_returns_204(logged_in_client, bank):
    created = _create(
        logged_in_client,
        tipo="proveedor",
        cuenta_bancaria={"banco_id": bank.id, "tipo_cuenta": "ahorros", "numero_cuenta": "111"},
    )

    response = logged_in_client.delete(
        f"{URL}/{created['id']}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204


def test_delete_third_party_from_other_company_returns_404(logged_in_client, session):
    ajeno_id = _create_in_other_company(session)

    response = logged_in_client.delete(f"{URL}/{ajeno_id}", headers=_csrf_headers(logged_in_client))

    assert response.status_code == 404


def test_update_deleted_third_party_returns_404(logged_in_client):
    created = _create(logged_in_client)
    logged_in_client.delete(f"{URL}/{created['id']}", headers=_csrf_headers(logged_in_client))

    response = logged_in_client.patch(
        f"{URL}/{created['id']}",
        json={"nombre": "Otro nombre"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 404


def test_delete_already_deleted_third_party_returns_404(logged_in_client):
    created = _create(logged_in_client)
    logged_in_client.delete(f"{URL}/{created['id']}", headers=_csrf_headers(logged_in_client))

    response = logged_in_client.delete(
        f"{URL}/{created['id']}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 404


def test_deleting_a_third_party_saves_deleted_at_and_the_user_as_deleted_by(
    logged_in_client, session
):
    created = _create(logged_in_client)

    logged_in_client.delete(f"{URL}/{created['id']}", headers=_csrf_headers(logged_in_client))

    fila = _third_party_row(session, created["id"])
    assert fila.deleted_at is not None
    assert fila.deleted_by_id == _user_id(session, EMAIL)


# ---------- soft eliminados ----------


def _soft_delete(logged_in_client, third_party_id: int) -> None:
    response = logged_in_client.delete(
        f"{URL}/{third_party_id}", headers=_csrf_headers(logged_in_client)
    )
    assert response.status_code == 204


def test_list_deleted_third_parties_returns_only_deleted_ones_of_current_company(
    logged_in_client, session
):
    eliminado = _create(logged_in_client, nombre="Carlos")
    proveedor_eliminado = _create(logged_in_client, nombre="Luis", tipo="proveedor")
    _create(logged_in_client, nombre="Ana")
    _soft_delete(logged_in_client, eliminado["id"])
    _soft_delete(logged_in_client, proveedor_eliminado["id"])
    # Uno soft eliminado de otra empresa: no debe salir.
    ajeno = session.get(ThirdParty, _create_in_other_company(session))
    ajeno.deleted_at = utc_now()
    session.flush()

    response = logged_in_client.get(f"{URL}/deleted")

    assert response.status_code == 200
    assert {tercero["nombre"] for tercero in response.json()} == {"Carlos", "Luis"}


def test_list_deleted_third_parties_returns_empty_list_when_none_deleted(logged_in_client):
    _create(logged_in_client, nombre="Ana")

    response = logged_in_client.get(f"{URL}/deleted")

    assert response.status_code == 200
    assert response.json() == []


def _restore(logged_in_client, third_party_id: int):
    return logged_in_client.post(
        f"{URL}/{third_party_id}/restore", headers=_csrf_headers(logged_in_client)
    )


@pytest.mark.parametrize("tipo", ["cliente", "proveedor", "acreedor"])
def test_restore_third_party_returns_200_and_it_appears_again_in_the_list(logged_in_client, tipo):
    created = _create(logged_in_client, tipo=tipo, nombre="Carlos")
    _soft_delete(logged_in_client, created["id"])

    response = _restore(logged_in_client, created["id"])

    assert response.status_code == 200
    assert response.json()["nombre"] == "Carlos"
    assert response.json()["tipo"] == tipo
    nombres = [tercero["nombre"] for tercero in _list(logged_in_client, tipo)]
    assert "Carlos" in nombres
    assert logged_in_client.get(f"{URL}/deleted").json() == []


def test_restore_third_party_clears_deleted_at_and_deleted_by(logged_in_client, session):
    created = _create(logged_in_client)
    _soft_delete(logged_in_client, created["id"])

    _restore(logged_in_client, created["id"])

    fila = _third_party_row(session, created["id"])
    assert fila.deleted_at is None
    assert fila.deleted_by_id is None


def test_restore_third_party_keeps_its_activo_value(logged_in_client):
    created = _create(logged_in_client)
    logged_in_client.patch(
        f"{URL}/{created['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )
    _soft_delete(logged_in_client, created["id"])

    response = _restore(logged_in_client, created["id"])

    assert response.json()["activo"] is False


@pytest.mark.parametrize("tipo", ["cliente", "proveedor", "acreedor"])
def test_restore_rejects_when_another_third_party_of_same_type_has_its_document(
    logged_in_client, tipo
):
    eliminado = _create(logged_in_client, tipo=tipo, nombre="Carlos", documento="123")
    _soft_delete(logged_in_client, eliminado["id"])
    _create(logged_in_client, tipo=tipo, nombre="Otro Carlos", documento="123")

    response = _restore(logged_in_client, eliminado["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        f"No se puede restaurar: ya existe un {tipo} con el documento 123. "
        f"Cambia o elimina ese {tipo} primero"
    )
    nombres_activos = [tercero["nombre"] for tercero in _list(logged_in_client, tipo)]
    assert nombres_activos == ["Otro Carlos"]
    nombres_eliminados = [
        tercero["nombre"] for tercero in logged_in_client.get(f"{URL}/deleted").json()
    ]
    assert nombres_eliminados == ["Carlos"]


def test_restore_allows_document_shared_with_the_other_type(logged_in_client):
    eliminado = _create(logged_in_client, tipo="cliente", nombre="Carlos", documento="123")
    _soft_delete(logged_in_client, eliminado["id"])
    _create(logged_in_client, tipo="proveedor", nombre="Carlos Proveedor", documento="123")

    response = _restore(logged_in_client, eliminado["id"])

    assert response.status_code == 200


def test_restore_allows_document_of_another_deleted_third_party(logged_in_client):
    primero = _create(logged_in_client, nombre="Carlos", documento="123")
    _soft_delete(logged_in_client, primero["id"])
    # El primero ya no bloquea su documento (2k), asi que se puede crear otro con el.
    segundo = _create(logged_in_client, nombre="Otro Carlos", documento="123")
    _soft_delete(logged_in_client, segundo["id"])

    response = _restore(logged_in_client, primero["id"])

    assert response.status_code == 200


def test_restore_allows_document_of_a_third_party_in_other_company(logged_in_client, session):
    eliminado = _create(logged_in_client, nombre="Carlos", documento="123")
    _soft_delete(logged_in_client, eliminado["id"])
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    third_parties_service.create_third_party(
        session, otra_empresa.id, ThirdPartyCreate(**_payload(nombre="Ajeno", documento="123"))
    )

    response = _restore(logged_in_client, eliminado["id"])

    assert response.status_code == 200


def test_restore_third_party_that_is_not_deleted_returns_404(logged_in_client):
    created = _create(logged_in_client)

    response = _restore(logged_in_client, created["id"])

    assert response.status_code == 404


def test_restore_third_party_from_other_company_returns_404(logged_in_client, session):
    ajeno = session.get(ThirdParty, _create_in_other_company(session))
    ajeno.deleted_at = utc_now()
    session.flush()

    response = _restore(logged_in_client, ajeno.id)

    assert response.status_code == 404


CUENTA = {"tipo_cuenta": "ahorros", "numero_cuenta": "0123456789"}


def _user_id(session, email: str) -> int:
    return session.exec(select(User.id).where(User.email == email)).one()


def _third_party_row(session, third_party_id: int) -> ThirdParty:
    return session.exec(select(ThirdParty).where(ThirdParty.id == third_party_id)).one()


def _account_rows(session, third_party_id: int) -> list[ThirdPartyBankAccount]:
    return list(
        session.exec(
            select(ThirdPartyBankAccount).where(ThirdPartyBankAccount.tercero_id == third_party_id)
        ).all()
    )


def test_creating_a_third_party_saves_the_user_as_author_of_the_third_party_and_its_bank_account(
    logged_in_client, session, bank
):
    creado = _create(logged_in_client, cuenta_bancaria={"banco_id": bank.id, **CUENTA})

    johan = _user_id(session, EMAIL)
    filas = [_third_party_row(session, creado["id"]), *_account_rows(session, creado["id"])]
    assert len(filas) == 2
    for fila in filas:
        assert fila.created_by_id == johan
        assert fila.updated_by_id == johan
        assert fila.created_at == fila.updated_at


def test_editing_a_third_party_saves_the_editor_as_updated_by_and_keeps_the_creator(
    logged_in_client, session, log_in_as_other_admin
):
    creado = _create(logged_in_client)
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.patch(
        f"{URL}/{creado['id']}",
        json={"nombre": "Carlos Gómez"},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    fila = _third_party_row(session, creado["id"])
    assert fila.created_by_id == johan
    assert fila.updated_by_id == maria
    assert fila.updated_at > fila.created_at


def test_changing_only_the_bank_account_counts_as_editing_the_third_party(
    logged_in_client, session, bank, log_in_as_other_admin
):
    creado = _create(logged_in_client, cuenta_bancaria={"banco_id": bank.id, **CUENTA})
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    # Solo viene la cuenta: ningún dato del tercero cambia.
    response = logged_in_client.patch(
        f"{URL}/{creado['id']}",
        json={"cuenta_bancaria": {"banco_id": bank.id, "tipo_cuenta": "corriente", "numero_cuenta": "999"}},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    fila = _third_party_row(session, creado["id"])
    assert fila.created_by_id == johan
    assert fila.updated_by_id == maria
    assert fila.updated_at > fila.created_at
    # La cuenta vieja se reemplazó: la nueva es una fila nueva, creada por quien hizo el cambio.
    cuentas = _account_rows(session, creado["id"])
    assert [cuenta.numero_cuenta for cuenta in cuentas] == ["999"]
    assert cuentas[0].created_by_id == maria
    assert cuentas[0].updated_by_id == maria


def test_removing_the_bank_account_counts_as_editing_the_third_party(
    logged_in_client, session, bank, log_in_as_other_admin
):
    creado = _create(logged_in_client, cuenta_bancaria={"banco_id": bank.id, **CUENTA})
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.patch(
        f"{URL}/{creado['id']}",
        json={"cuenta_bancaria": None},
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 200
    fila = _third_party_row(session, creado["id"])
    assert fila.created_by_id == johan
    assert fila.updated_by_id == maria
    assert fila.updated_at > fila.created_at
    assert _account_rows(session, creado["id"]) == []


# ---------- listar paginado, buscar y filtrar (historia 2q) ----------

# Doce nombres escritos ya en orden alfabetico: el esperado sale de aqui, no de ordenar en el test.
DOCE_CLIENTES = [
    "Ana", "Beatriz", "Carlos", "Diana", "Elena", "Fabio",
    "Gloria", "Hugo", "Inés", "Jorge", "Karen", "Luis",
]


def _create_many(logged_in_client, nombres: list[str], tipo: str = "cliente") -> None:
    # Se crean al reves, para que el orden de la lista no salga del orden de creacion.
    for nombre in reversed(nombres):
        _create(logged_in_client, tipo=tipo, nombre=nombre)


def test_list_returns_first_10_ordered_by_name_and_the_total(logged_in_client):
    _create_many(logged_in_client, DOCE_CLIENTES)

    response = logged_in_client.get(URL, params={"page": 1, "tipo": "cliente"})

    assert response.status_code == 200
    body = response.json()
    assert [t["nombre"] for t in body["items"]] == [
        "Ana", "Beatriz", "Carlos", "Diana", "Elena",
        "Fabio", "Gloria", "Hugo", "Inés", "Jorge",
    ]
    assert body["total"] == 12


def test_list_second_page_returns_the_remaining_ones(logged_in_client):
    _create_many(logged_in_client, DOCE_CLIENTES)

    response = logged_in_client.get(URL, params={"page": 2, "tipo": "cliente"})

    body = response.json()
    assert [t["nombre"] for t in body["items"]] == ["Karen", "Luis"]
    assert body["total"] == 12


def test_list_with_same_name_keeps_creation_order(logged_in_client):
    # Con nombres repetidos, el orden por nombre solo no decide quien va primero: sin un desempate,
    # un tercero podria salir en la pagina 1 y despues en la 2. Desempata el primero creado.
    creados = [_create(logged_in_client, nombre="Carlos")["id"] for _ in range(12)]

    pagina_1 = _list(logged_in_client)
    pagina_2 = logged_in_client.get(URL, params={"page": 2, "tipo": "cliente"}).json()["items"]

    assert [t["id"] for t in pagina_1 + pagina_2] == creados


def test_list_page_beyond_the_last_returns_empty_with_total(logged_in_client):
    _create_many(logged_in_client, DOCE_CLIENTES)

    response = logged_in_client.get(URL, params={"page": 5, "tipo": "cliente"})

    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 12}


def test_list_requires_page(logged_in_client):
    response = logged_in_client.get(URL, params={"tipo": "cliente"})

    assert response.status_code == 422
    assert response.json()["message"] == "Falta el campo «page»"


@pytest.mark.parametrize("page", [0, -1])
def test_list_rejects_page_below_1(logged_in_client, page):
    response = logged_in_client.get(URL, params={"page": page, "tipo": "cliente"})

    assert response.status_code == 422
    assert response.json()["message"] == "El campo «page» no es válido"


def test_list_requires_tipo(logged_in_client):
    response = logged_in_client.get(URL, params={"page": 1})

    assert response.status_code == 422
    assert response.json()["message"] == "Falta el campo «tipo»"


def test_list_rejects_an_invalid_tipo(logged_in_client):
    response = logged_in_client.get(URL, params={"page": 1, "tipo": "socio"})

    assert response.status_code == 422
    assert response.json()["message"] == "Tipo de tercero invalido: socio"


@pytest.mark.parametrize("tipo", ["cliente", "proveedor", "acreedor"])
def test_list_only_returns_the_requested_type(logged_in_client, tipo):
    _create(logged_in_client, tipo="cliente", nombre="Un cliente")
    _create(logged_in_client, tipo="proveedor", nombre="Un proveedor")
    _create(logged_in_client, tipo="acreedor", nombre="Un acreedor")

    response = logged_in_client.get(URL, params={"page": 1, "tipo": tipo})

    body = response.json()
    assert [t["nombre"] for t in body["items"]] == [f"Un {tipo}"]
    assert body["total"] == 1


@pytest.mark.parametrize(
    ("search", "esperado"),
    [
        ("jose", ["José Pérez", "jose ruiz"]),
        ("JOSÉ", ["José Pérez", "jose ruiz"]),
        ("perez", ["José Pérez"]),
    ],
)
def test_search_ignores_case_and_accents(logged_in_client, search, esperado):
    _create_many(logged_in_client, ["Ana", "José Pérez", "jose ruiz"])

    nombres = [t["nombre"] for t in _list(logged_in_client, search=search)]

    assert nombres == esperado


def test_search_finds_matches_beyond_page_1_and_total_counts_only_matches(logged_in_client):
    # "Luis" es el 12.º por orden: sin buscar, cae en la pagina 2.
    _create_many(logged_in_client, DOCE_CLIENTES)

    response = logged_in_client.get(URL, params={"page": 1, "tipo": "cliente", "search": "lui"})

    body = response.json()
    assert [t["nombre"] for t in body["items"]] == ["Luis"]
    assert body["total"] == 1


@pytest.mark.parametrize(
    ("activo", "esperado"),
    [("true", ["Ana"]), ("false", ["Beatriz"]), (None, ["Ana", "Beatriz"])],
)
def test_list_filters_by_activo_and_without_it_returns_both(logged_in_client, activo, esperado):
    _create(logged_in_client, nombre="Ana")
    inactivo = _create(logged_in_client, nombre="Beatriz")
    logged_in_client.patch(
        f"{URL}/{inactivo['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )
    params = {} if activo is None else {"activo": activo}

    response = logged_in_client.get(URL, params={"page": 1, "tipo": "cliente", **params})

    body = response.json()
    assert [t["nombre"] for t in body["items"]] == esperado
    assert body["total"] == len(esperado)


@pytest.mark.parametrize(("search", "esperado"), [("%", ["Ahorro 100%"]), ("_", ["mi_tienda"])])
def test_search_treats_percent_and_underscore_as_letters(logged_in_client, search, esperado):
    # En Postgres "%" y "_" son comodines del LIKE: sin escaparlos, buscarlos traeria a todos.
    _create_many(logged_in_client, ["Ahorro 100%", "Ana", "mi_tienda"])

    nombres = [t["nombre"] for t in _list(logged_in_client, search=search)]

    assert nombres == esperado


# ---------- filtrar por documento exacto (historia 2r) ----------


@pytest.mark.parametrize("documento", ["123", " 123 "])
def test_list_filters_by_exact_document(logged_in_client, documento):
    # Exacto como en la 4i: "1234" y "1.23" no son "123". Los espacios de los extremos no cuentan,
    # porque el documento se guarda sin ellos.
    _create(logged_in_client, nombre="Carlos", documento="123")
    _create(logged_in_client, nombre="Diana", documento="1234")
    _create(logged_in_client, nombre="Elena", documento="1.23")

    nombres = [t["nombre"] for t in _list(logged_in_client, documento=documento)]

    assert nombres == ["Carlos"]


def test_list_rejects_a_page_too_large(logged_in_client):
    # Sin tope, una pagina gigante desborda el OFFSET de Postgres y responde 500 (code review 2q).
    # 100 000 paginas de 10 son un millon de registros.
    response = logged_in_client.get(URL, params={"page": 100001, "tipo": "cliente"})

    assert response.status_code == 422
    assert response.json()["message"] == "El campo «page» no es válido"
