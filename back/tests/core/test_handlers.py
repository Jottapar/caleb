LOGIN_URL = "/api/v1/auth/login"


def test_missing_field_returns_422_in_the_project_format_and_in_spanish(client):
    response = client.post(LOGIN_URL, json={"email": "ana@luna.co"})

    assert response.status_code == 422
    assert response.json() == {
        "error": "validation_error",
        "message": "Falta el campo «password»",
    }
