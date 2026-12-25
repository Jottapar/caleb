from app.modules.companies.models import Company
from app.modules.expense_types.models import ExpenseType

URL = "/api/v1/expense-types"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _post(logged_in_client, nombre: str):
    return logged_in_client.post(
        URL, json={"nombre": nombre}, headers=_csrf_headers(logged_in_client)
    )


def _nombres(logged_in_client) -> list[str]:
    return [tipo["nombre"] for tipo in logged_in_client.get(URL).json()]


def test_list_expense_types_returns_the_seeded_defaults_for_a_new_company(logged_in_client):
    response = logged_in_client.get(URL)

    assert response.status_code == 200
    assert [(tipo["nombre"], tipo["activo"]) for tipo in response.json()] == [
        ("Administrativo", True),
        ("Marketing", True),
        ("Financiero", True),
    ]


def test_create_expense_type_returns_201_and_appears_in_list(logged_in_client):
    response = _post(logged_in_client, "Arriendo")

    assert response.status_code == 201
    assert response.json() == {"id": response.json()["id"], "nombre": "Arriendo", "activo": True}
    assert "Arriendo" in _nombres(logged_in_client)


def test_create_expense_type_accepts_a_name_of_55_characters(logged_in_client):
    response = _post(logged_in_client, "a" * 55)

    assert response.status_code == 201


def test_create_expense_type_returns_422_when_name_exceeds_55_characters(logged_in_client):
    response = _post(logged_in_client, "a" * 56)

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert "a" * 56 not in _nombres(logged_in_client)


def test_create_expense_type_returns_422_when_name_is_blank(logged_in_client):
    response = _post(logged_in_client, "   ")

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert len(_nombres(logged_in_client)) == 3


def test_create_expense_type_returns_409_when_name_exists_ignoring_case(logged_in_client):
    response = _post(logged_in_client, "marketing")

    assert response.status_code == 409
    assert response.json()["error"] == "already_exists"
    assert _nombres(logged_in_client).count("Marketing") == 1
    assert "marketing" not in _nombres(logged_in_client)


def test_list_expense_types_hides_other_companies_types(logged_in_client, session):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    session.add(ExpenseType(empresa_id=otra.id, nombre="Ajeno"))
    session.flush()

    assert "Ajeno" not in _nombres(logged_in_client)


def test_list_expense_types_requires_authentication(client):
    response = client.get(URL)

    assert response.status_code == 401


def _id_de(logged_in_client, nombre: str) -> int:
    return next(t["id"] for t in logged_in_client.get(URL).json() if t["nombre"] == nombre)


def test_delete_expense_type_returns_204_and_removes_it_from_list(logged_in_client):
    marketing_id = _id_de(logged_in_client, "Marketing")

    response = logged_in_client.delete(
        f"{URL}/{marketing_id}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204
    assert _nombres(logged_in_client) == ["Administrativo", "Financiero"]


def test_delete_expense_type_returns_404_when_it_belongs_to_another_company(
    logged_in_client, session
):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    ajeno = ExpenseType(empresa_id=otra.id, nombre="Ajeno")
    session.add(ajeno)
    session.flush()

    response = logged_in_client.delete(f"{URL}/{ajeno.id}", headers=_csrf_headers(logged_in_client))

    assert response.status_code == 404
    assert session.get(ExpenseType, ajeno.id) is not None


def test_delete_expense_type_returns_422_when_it_has_expenses(logged_in_client):
    acreedor_id = logged_in_client.post(
        "/api/v1/third-parties",
        json={
            "tipo": "acreedor",
            "nombre": "Arrendador",
            "documento": "900",
            "email": "arrendador@example.com",
            "telefono": "3001234567",
            "direccion": "Calle 1 # 2-3",
        },
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]
    marketing_id = _id_de(logged_in_client, "Marketing")
    logged_in_client.post(
        "/api/v1/expenses",
        json={
            "tipo_gasto_id": marketing_id,
            "tercero_id": acreedor_id,
            "numero_documento": "FE-1",
            "descripcion": "Pauta en redes",
            "monto": "200000",
            "fecha": "2026-12-01",
            "condicion": "contado",
        },
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.delete(
        f"{URL}/{marketing_id}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert (
        response.json()["message"]
        == "No se puede eliminar el tipo de gasto Marketing porque tiene gastos"
    )
    assert "Marketing" in _nombres(logged_in_client)
