"""Para los tests que necesitan ver un item (sus existencias, su costo) y antes lo buscaban en la
lista completa. Desde la historia 3z la lista llega de a 10 y por pantalla: aqui se piden las dos
pantallas, pagina por pagina, y se juntan sin repetir. Es la misma lista de antes: todo item se
vende, es insumo o las dos cosas."""

ITEMS_URL = "/api/v1/items"


def all_items(client) -> list[dict]:
    vistos: dict[int, dict] = {}
    for pantalla in ("productos", "insumos"):
        page = 1
        while True:
            body = client.get(ITEMS_URL, params={"page": page, "pantalla": pantalla}).json()
            for item in body["items"]:
                vistos.setdefault(item["id"], item)
            if page * 10 >= body["total"]:
                break
            page += 1
    # En el orden de creacion, como llegaba la lista vieja
    return sorted(vistos.values(), key=lambda item: item["id"])
