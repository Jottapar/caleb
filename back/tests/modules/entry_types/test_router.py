from app.modules.companies.models import Company
from app.modules.entry_types.models import EntryType

URL = "/api/v1/entry-types"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _post(logged_in_client, nombre: str):
    return logged_in_client.post(
        URL, json={"nombre": nombre}, headers=_csrf_headers(logged_in_client)
    )


def _nombres(logged_in_client) -> list[str]:
    return [tipo["nombre"] for tipo in logged_in_client.get(URL).json()]


def test_list_entry_types_returns_the_seeded_defaults_for_a_new_company(logged_in_client):
    response = logged_in_client.get(URL)

    assert response.status_code == 200
    assert [tipo["nombre"] for tipo in response.json()] == ["Préstamo", "Aporte de socio", "Otro"]


def test_create_entry_type_returns_201_and_appears_in_list(logged_in_client):
    response = _post(logged_in_client, "Venta de activo")

    assert response.status_code == 201
    assert response.json() == {"id": response.json()["id"], "nombre": "Venta de activo", "activo": True}
    assert "Venta de activo" in _nombres(logged_in_client)


def test_create_entry_type_accepts_a_name_of_50_characters(logged_in_client):
    response = _post(logged_in_client, "a" * 50)

    assert response.status_code == 201


def test_create_entry_type_returns_422_when_name_exceeds_50_characters(logged_in_client):
    response = _post(logged_in_client, "a" * 51)

    assert response.status_code == 422
    assert response.json() == {
        "error": "business_error",
        "message": "El nombre del tipo de entrada no puede tener mas de 50 caracteres",
    }
    assert "a" * 51 not in _nombres(logged_in_client)


def test_create_entry_type_returns_422_when_name_is_blank(logged_in_client):
    response = _post(logged_in_client, "   ")

    assert response.status_code == 422
    assert response.json() == {
        "error": "business_error",
        "message": "El nombre del tipo de entrada es obligatorio",
    }
    assert len(_nombres(logged_in_client)) == 3


def test_create_entry_type_returns_409_when_name_exists_ignoring_case(logged_in_client):
    response = _post(logged_in_client, "préstamo")

    assert response.status_code == 409
    assert response.json() == {
        "error": "already_exists",
        "message": "Tipo de entrada con nombre=préstamo ya existe",
    }
    assert _nombres(logged_in_client) == ["Préstamo", "Aporte de socio", "Otro"]


def test_list_entry_types_hides_other_companies_types(logged_in_client, session):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    session.add(EntryType(empresa_id=otra.id, nombre="Ajeno"))
    session.flush()

    assert "Ajeno" not in _nombres(logged_in_client)


def test_list_entry_types_requires_authentication(client):
    response = client.get(URL)

    assert response.status_code == 401


def _id_de(logged_in_client, nombre: str) -> int:
    return next(t["id"] for t in logged_in_client.get(URL).json() if t["nombre"] == nombre)


def test_delete_entry_type_returns_204_and_removes_it_from_list(logged_in_client):
    aporte_id = _id_de(logged_in_client, "Aporte de socio")

    response = logged_in_client.delete(f"{URL}/{aporte_id}", headers=_csrf_headers(logged_in_client))

    assert response.status_code == 204
    assert _nombres(logged_in_client) == ["Préstamo", "Otro"]


def test_delete_entry_type_returns_404_when_it_belongs_to_another_company(
    logged_in_client, session
):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    ajeno = EntryType(empresa_id=otra.id, nombre="Ajeno")
    session.add(ajeno)
    session.flush()

    response = logged_in_client.delete(f"{URL}/{ajeno.id}", headers=_csrf_headers(logged_in_client))

    assert response.status_code == 404
    assert session.get(EntryType, ajeno.id) is not None


def test_delete_entry_type_returns_422_when_it_has_entries(logged_in_client):
    prestamo_id = _id_de(logged_in_client, "Préstamo")
    logged_in_client.post(
        "/api/v1/entries",
        json={
            "tipo_entrada_id": prestamo_id,
            "fecha": "2026-12-01",
            "monto": "10000000",
            "medio": "Efectivo",
        },
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.delete(
        f"{URL}/{prestamo_id}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert (
        response.json()["message"]
        == "No se puede eliminar el tipo de entrada Préstamo porque tiene entradas"
    )
    assert "Préstamo" in _nombres(logged_in_client)


def test_delete_entry_type_returns_422_when_its_entries_are_all_deleted(logged_in_client):
    # El historial sigue usando el tipo de una entrada eliminada (historia 11d)
    otro_id = _id_de(logged_in_client, "Otro")
    entrada_id = logged_in_client.post(
        "/api/v1/entries",
        json={"tipo_entrada_id": otro_id, "fecha": "2026-12-01", "monto": "50000", "medio": "Efectivo"},
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]
    logged_in_client.delete(
        f"/api/v1/entries/{entrada_id}", headers=_csrf_headers(logged_in_client)
    )

    response = logged_in_client.delete(f"{URL}/{otro_id}", headers=_csrf_headers(logged_in_client))

    assert response.status_code == 422
    assert (
        response.json()["message"]
        == "No se puede eliminar el tipo de entrada Otro porque tiene entradas"
    )
    assert "Otro" in _nombres(logged_in_client)
