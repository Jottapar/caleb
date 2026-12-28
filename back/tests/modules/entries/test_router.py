from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from sqlmodel import select

from app.core.mixins import utc_now
from app.modules.banks.models import Bank
from app.modules.companies.models import Company
from app.modules.entries.models import Entry
from app.modules.entry_types.models import EntryType

URL = "/api/v1/entries"
TYPES_URL = "/api/v1/entry-types"
# Una fecha pasada cualquiera: la plata entro hace unos dias.
FECHA = "2026-12-01"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _today_in_colombia():
    return datetime.now(ZoneInfo("America/Bogota")).date()


def _type_id(logged_in_client, nombre: str = "Aporte de socio") -> int:
    return next(t["id"] for t in logged_in_client.get(TYPES_URL).json() if t["nombre"] == nombre)


def _entry(logged_in_client, **overrides) -> dict:
    body = {
        "tipo_entrada_id": _type_id(logged_in_client),
        "fecha": FECHA,
        "monto": "5000000",
        "medio": "Efectivo",
        "descripcion": "Aporte inicial de Ana",
        "referencia": "REC-7",
    }
    body.update(overrides)
    return body


def _post(logged_in_client, body: dict):
    return logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client))


def _assert_rejected(session, response, status_code, message=None):
    """La entrada rechazada responde el error y no deja ninguna entrada guardada."""
    assert response.status_code == status_code
    if message is not None:
        assert response.json()["message"] == message
    assert session.exec(select(Entry)).all() == []


def test_create_entry_returns_201_with_its_data(logged_in_client):
    tipo_id = _type_id(logged_in_client, "Aporte de socio")

    response = _post(logged_in_client, _entry(logged_in_client))

    assert response.status_code == 201
    assert response.json() == {
        "id": response.json()["id"],
        "tipo_entrada_id": tipo_id,
        "tipo_entrada_nombre": "Aporte de socio",
        "fecha": FECHA,
        "monto": "5000000.00",
        "medio": "Efectivo",
        "descripcion": "Aporte inicial de Ana",
        "referencia": "REC-7",
    }


def test_create_entry_accepts_an_active_bank_as_payment_method(logged_in_client, session):
    session.add(Bank(nombre="Bancolombia"))
    session.commit()

    response = _post(logged_in_client, _entry(logged_in_client, medio="Bancolombia"))

    assert response.status_code == 201
    assert response.json()["medio"] == "Bancolombia"


def test_create_entry_saves_blank_description_and_reference_when_not_sent(logged_in_client):
    body = _entry(logged_in_client)
    del body["descripcion"]
    del body["referencia"]

    response = _post(logged_in_client, body)

    assert response.status_code == 201
    assert response.json()["descripcion"] == ""
    assert response.json()["referencia"] == ""


def test_create_entry_accepts_today_in_colombia(logged_in_client):
    hoy = _today_in_colombia().isoformat()

    response = _post(logged_in_client, _entry(logged_in_client, fecha=hoy))

    assert response.status_code == 201
    assert response.json()["fecha"] == hoy


def test_create_entry_returns_422_when_date_is_after_today(logged_in_client, session):
    manana = (_today_in_colombia() + timedelta(days=1)).isoformat()

    response = _post(logged_in_client, _entry(logged_in_client, fecha=manana))

    _assert_rejected(session, response, 422, "La fecha de la entrada no puede ser posterior a hoy")


@pytest.mark.parametrize("monto", ["0", "-1"])
def test_create_entry_returns_422_when_amount_is_not_greater_than_zero(
    logged_in_client, session, monto
):
    response = _post(logged_in_client, _entry(logged_in_client, monto=monto))

    _assert_rejected(session, response, 422, "El monto de la entrada debe ser mayor que 0")


def test_create_entry_returns_422_when_amount_has_thousands_separator(logged_in_client, session):
    # "20.000" quiso decir veinte mil, no veinte pesos
    response = _post(logged_in_client, _entry(logged_in_client, monto="20.000"))

    _assert_rejected(
        session, response, 422, "Escribe el monto sin puntos de miles, por ejemplo 20000"
    )


@pytest.mark.parametrize("campo", ["tipo_entrada_id", "fecha", "monto", "medio"])
def test_create_entry_returns_422_when_a_field_is_missing(logged_in_client, session, campo):
    body = _entry(logged_in_client)
    del body[campo]

    response = _post(logged_in_client, body)

    _assert_rejected(session, response, 422)


@pytest.mark.parametrize("medio", ["", "Sin registrar", "Banco Inventado", "Banco Cerrado"])
def test_create_entry_returns_422_when_payment_method_is_not_cash_nor_an_active_bank(
    logged_in_client, session, medio
):
    # Solo valen "Efectivo" o un banco activo; "Sin registrar" no lo elige nadie
    session.add(Bank(nombre="Banco Cerrado", activo=False))
    session.commit()

    response = _post(logged_in_client, _entry(logged_in_client, medio=medio))

    _assert_rejected(session, response, 422, "Medio de pago invalido")


def test_create_entry_returns_404_when_entry_type_is_from_another_company(logged_in_client, session):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    ajeno = EntryType(empresa_id=otra.id, nombre="Ajeno")
    session.add(ajeno)
    session.flush()

    response = _post(logged_in_client, _entry(logged_in_client, tipo_entrada_id=ajeno.id))

    _assert_rejected(session, response, 404)


def test_create_entry_requires_authentication(client):
    response = client.post(URL, json={})

    assert response.status_code == 401


@pytest.mark.parametrize(
    ("campo", "largo", "message"),
    [
        ("descripcion", 256, "La descripcion de la entrada no puede tener mas de 255 caracteres"),
        ("referencia", 101, "La referencia no puede tener mas de 100 caracteres"),
    ],
)
def test_create_entry_returns_422_when_description_or_reference_is_too_long(
    logged_in_client, session, campo, largo, message
):
    response = _post(logged_in_client, _entry(logged_in_client, **{campo: "a" * largo}))

    _assert_rejected(session, response, 422, message)


# ---------- Listar (historia 11b) ----------


def _descripciones(logged_in_client) -> list[str]:
    return [entrada["descripcion"] for entrada in logged_in_client.get(URL).json()]


def test_list_entries_returns_newest_date_first_and_latest_registered_on_ties(logged_in_client):
    _post(logged_in_client, _entry(logged_in_client, fecha="2026-11-20", descripcion="Vieja"))
    _post(logged_in_client, _entry(logged_in_client, fecha="2026-12-05", descripcion="Primera del 5"))
    _post(logged_in_client, _entry(logged_in_client, fecha="2026-12-05", descripcion="Segunda del 5"))
    _post(logged_in_client, _entry(logged_in_client, fecha="2026-12-01", descripcion="Del 1"))

    response = logged_in_client.get(URL)

    assert response.status_code == 200
    assert _descripciones(logged_in_client) == ["Segunda del 5", "Primera del 5", "Del 1", "Vieja"]


def test_list_entries_includes_the_type_name(logged_in_client):
    prestamo_id = _type_id(logged_in_client, "Préstamo")
    _post(logged_in_client, _entry(logged_in_client, tipo_entrada_id=prestamo_id))

    entrada = logged_in_client.get(URL).json()[0]

    assert entrada["tipo_entrada_id"] == prestamo_id
    assert entrada["tipo_entrada_nombre"] == "Préstamo"


def test_list_entries_hides_deleted_entries(logged_in_client, session):
    _post(logged_in_client, _entry(logged_in_client, descripcion="Viva"))
    eliminada_id = _post(logged_in_client, _entry(logged_in_client, descripcion="Eliminada")).json()["id"]
    # Eliminar llega con la 11d: aqui se marca directo en la base
    eliminada = session.get(Entry, eliminada_id)
    eliminada.deleted_at = utc_now()
    session.add(eliminada)
    session.commit()

    assert _descripciones(logged_in_client) == ["Viva"]


def test_list_entries_hides_other_companies_entries(logged_in_client, session):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    tipo_ajeno = EntryType(empresa_id=otra.id, nombre="Ajeno")
    session.add(tipo_ajeno)
    session.flush()
    session.add(
        Entry(
            empresa_id=otra.id,
            tipo_entrada_id=tipo_ajeno.id,
            fecha=FECHA,
            monto="100",
            medio="Efectivo",
            descripcion="Ajena",
        )
    )
    session.flush()

    assert "Ajena" not in _descripciones(logged_in_client)


def test_list_entries_requires_authentication(client):
    response = client.get(URL)

    assert response.status_code == 401
