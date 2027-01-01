"""Para los tests que necesitan ver una ficha (su costo, su precio, sus lineas) y antes la
buscaban en la lista completa. Desde la historia 7k la lista llega de a 10: aqui se piden todas las
paginas y se juntan. Es la misma lista de antes, en el orden de creacion."""

SHEETS_URL = "/api/v1/technical-sheets"


def all_sheets(client) -> list[dict]:
    fichas: list[dict] = []
    page = 1
    while True:
        body = client.get(SHEETS_URL, params={"page": page}).json()
        fichas += body["items"]
        if page * 10 >= body["total"]:
            break
        page += 1
    return sorted(fichas, key=lambda ficha: ficha["id"])
