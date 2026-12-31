"""Listar productos e insumos de a 10, buscar y filtrar en el backend (historia 3z)."""

from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.taxes.models import Tax

URL = "/api/v1/items"

# Doce nombres escritos ya en orden alfabetico: el esperado sale de aqui, no de ordenar en el test.
DOCE = [
    "Aceite", "Bicarbonato", "Canela", "Durazno", "Esencia", "Fresa",
    "Galleta", "Harina", "Jalea", "Kiwi", "Levadura", "Maní",
]


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _sin_impuesto_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id


def _create(logged_in_client, session, nombre: str, **extra) -> dict:
    response = logged_in_client.post(
        URL,
        json={
            "nombre": nombre,
            "contenido": "1",
            "unidad_inicial": "und",
            "unidad_venta": "und",
            "impuesto_id": _sin_impuesto_id(session),
            "sin_codigo_fabricante": True,
            **extra,
        },
        headers=_csrf_headers(logged_in_client),
    )
    assert response.status_code == 201, response.json()
    return response.json()


def _create_many(logged_in_client, session, nombres: list[str]) -> None:
    # Se crean al reves, para que el orden de la lista no salga del orden de creacion.
    for nombre in reversed(nombres):
        _create(logged_in_client, session, nombre)


def test_list_returns_first_10_products_ordered_by_name_and_the_total(logged_in_client, session):
    _create_many(logged_in_client, session, DOCE)

    response = logged_in_client.get(URL, params={"page": 1, "pantalla": "productos"})

    assert response.status_code == 200
    body = response.json()
    assert [item["nombre"] for item in body["items"]] == [
        "Aceite", "Bicarbonato", "Canela", "Durazno", "Esencia",
        "Fresa", "Galleta", "Harina", "Jalea", "Kiwi",
    ]
    assert body["total"] == 12


def _list(logged_in_client, pantalla: str = "productos", **params) -> list[str]:
    response = logged_in_client.get(URL, params={"page": 1, "pantalla": pantalla, **params})
    assert response.status_code == 200, response.json()
    return [item["nombre"] for item in response.json()["items"]]


def test_list_second_page_returns_the_remaining_ones(logged_in_client, session):
    _create_many(logged_in_client, session, DOCE)

    response = logged_in_client.get(URL, params={"page": 2, "pantalla": "productos"})

    body = response.json()
    assert [item["nombre"] for item in body["items"]] == ["Levadura", "Maní"]
    assert body["total"] == 12


def test_list_with_same_name_keeps_creation_order(logged_in_client, session):
    creados = [_create(logged_in_client, session, "Harina")["id"] for _ in range(12)]

    pagina_1 = logged_in_client.get(URL, params={"page": 1, "pantalla": "productos"}).json()
    pagina_2 = logged_in_client.get(URL, params={"page": 2, "pantalla": "productos"}).json()

    assert [item["id"] for item in pagina_1["items"] + pagina_2["items"]] == creados


def test_list_screen_decides_products_or_supplies_and_an_item_with_both_is_in_both(
    logged_in_client, session
):
    _create(logged_in_client, session, "Pan")  # solo se vende
    _create(logged_in_client, session, "Harina", se_vende=False, es_insumo=True)
    _create(logged_in_client, session, "Azúcar", es_insumo=True)  # se vende y es insumo

    assert _list(logged_in_client, "productos") == ["Azúcar", "Pan"]
    assert _list(logged_in_client, "insumos") == ["Azúcar", "Harina"]


def test_list_requires_page_and_a_valid_screen(logged_in_client):
    sin_pagina = logged_in_client.get(URL, params={"pantalla": "productos"})
    sin_pantalla = logged_in_client.get(URL, params={"page": 1})
    inventada = logged_in_client.get(URL, params={"page": 1, "pantalla": "servicios"})
    cero = logged_in_client.get(URL, params={"page": 0, "pantalla": "productos"})
    gigante = logged_in_client.get(URL, params={"page": 100001, "pantalla": "productos"})

    assert sin_pagina.json()["message"] == "Falta el campo «page»"
    assert sin_pantalla.json()["message"] == "Falta el campo «pantalla»"
    assert inventada.json()["message"] == "Pantalla invalida: servicios"
    assert cero.json()["message"] == "El campo «page» no es válido"
    assert gigante.json()["message"] == "El campo «page» no es válido"
    for response in (sin_pagina, sin_pantalla, inventada, cero, gigante):
        assert response.status_code == 422


def test_search_ignores_case_and_accents_and_finds_beyond_page_1(logged_in_client, session):
    # "Maní" es el 12.º por orden: sin buscar, cae en la pagina 2.
    _create_many(logged_in_client, session, DOCE)

    response = logged_in_client.get(
        URL, params={"page": 1, "pantalla": "productos", "search": "MANI"}
    )

    body = response.json()
    assert [item["nombre"] for item in body["items"]] == ["Maní"]
    assert body["total"] == 1


def test_list_filters_by_activo_and_without_it_returns_both(logged_in_client, session):
    _create(logged_in_client, session, "Aceite")
    inactivo = _create(logged_in_client, session, "Bicarbonato")
    logged_in_client.patch(
        f"{URL}/{inactivo['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    assert _list(logged_in_client, activo="true") == ["Aceite"]
    assert _list(logged_in_client, activo="false") == ["Bicarbonato"]
    assert _list(logged_in_client) == ["Aceite", "Bicarbonato"]


def test_list_only_returns_current_company_and_hides_deleted(logged_in_client, session):
    from app.modules.items import service as items_service

    otra = Company(nombre="Otra Empresa")
    session.add(otra)
    session.flush()
    impuesto = Tax(nombre="Sin impuesto", porcentaje=0, empresa_id=otra.id)
    session.add(impuesto)
    session.flush()
    items_service.create_item(
        session,
        empresa_id=otra.id,
        nombre="Ajeno",
        contenido=1,
        unidad_inicial="und",
        unidad_venta="und",
        impuesto_id=impuesto.id,
        sin_codigo_fabricante=True,
    )
    _create(logged_in_client, session, "Propio")
    eliminado = _create(logged_in_client, session, "Eliminado")
    logged_in_client.delete(f"{URL}/{eliminado['id']}", headers=_csrf_headers(logged_in_client))

    assert _list(logged_in_client) == ["Propio"]


def test_search_treats_percent_and_underscore_as_letters(logged_in_client, session):
    # En Postgres "%" y "_" son comodines del LIKE: sin escaparlos, buscarlos traeria a todos.
    _create_many(logged_in_client, session, ["Aceite", "Descuento 10%", "pan_blanco"])

    assert _list(logged_in_client, search="%") == ["Descuento 10%"]
    assert _list(logged_in_client, search="_") == ["pan_blanco"]


def test_list_screen_todos_brings_products_and_supplies_once(logged_in_client, session):
    # La compra ofrece productos e insumos juntos (historia 3aa)
    _create(logged_in_client, session, "Pan")  # solo se vende
    _create(logged_in_client, session, "Harina", se_vende=False, es_insumo=True)
    _create(logged_in_client, session, "Azúcar", es_insumo=True)  # las dos marcas

    assert _list(logged_in_client, "todos") == ["Azúcar", "Harina", "Pan"]


# ---------- filtrar por código (historia 3ab) ----------


def _con_codigo(logged_in_client, session, nombre: str, codigo_fabricante: str) -> dict:
    return _create(
        logged_in_client,
        session,
        nombre,
        codigo_fabricante=codigo_fabricante,
        sin_codigo_fabricante=False,
    )


def test_list_filters_by_exact_code_of_caleb_or_of_the_manufacturer(logged_in_client, session):
    harina = _con_codigo(logged_in_client, session, "Harina", "7702004003508")
    _con_codigo(logged_in_client, session, "Aceite", "7702004003515")
    for i in range(10):  # el décimo primero de Caleb es P0012: no se confunde con P0001
        _create(logged_in_client, session, f"Relleno {i}")

    por_caleb = _list(logged_in_client, codigo=harina["codigo"])
    por_fabricante = _list(logged_in_client, codigo="7702004003508")
    con_espacios = _list(logged_in_client, codigo=f" {harina['codigo']} ")
    prefijo = _list(logged_in_client, codigo="P000")

    assert por_caleb == ["Harina"]
    assert por_fabricante == ["Harina"]
    assert con_espacios == ["Harina"]
    # Exacto: un pedazo de un código no encuentra nada
    assert prefijo == []


def test_list_with_empty_code_does_not_filter(logged_in_client, session):
    _create_many(logged_in_client, session, ["Aceite", "Bicarbonato"])

    # Un código vacío no filtra: el front no debe preguntar con el campo vacío
    assert _list(logged_in_client, codigo="") == ["Aceite", "Bicarbonato"]


def test_list_filters_by_manufacturer_code_only_not_by_the_one_of_caleb(logged_in_client, session):
    harina = _con_codigo(logged_in_client, session, "Harina", "7702004003508")

    assert _list(logged_in_client, codigo_fabricante="7702004003508") == ["Harina"]
    assert _list(logged_in_client, codigo_fabricante=f" 7702004003508 ") == ["Harina"]
    # La compra no busca por el código de Caleb (decisión del 2026-12-15)
    assert _list(logged_in_client, codigo_fabricante=harina["codigo"]) == []


def test_list_filters_items_with_an_empty_manufacturer_code(logged_in_client, session):
    _con_codigo(logged_in_client, session, "Con código", "7702004003508")
    # Sin código del fabricante solo se crea con la casilla «No trae código de barras» (3w)
    _create(logged_in_client, session, "Sin código")

    # Asignarle uno al de la casilla se la quita: por eso la lista de asignar los ofrece
    assert _list(logged_in_client, "todos", codigo_fabricante_vacio="true") == ["Sin código"]
    assert _list(logged_in_client, "todos") == ["Con código", "Sin código"]


# ---------- el aviso de nombres parecidos (historia 3ac) ----------


def test_similar_finds_items_sharing_a_word_of_3_letters_or_more(logged_in_client, session):
    _create_many(
        logged_in_client,
        session,
        ["Harina", "HARINA de maíz", "Leche de soya", "Empanada", "Pan", "Pan integral"],
    )

    # Una palabra en común, sin mayúsculas ni tildes: "harina" aparece en dos nombres
    assert _list(logged_in_client, "todos", parecido="harina de trigo") == [
        "Harina",
        "HARINA de maíz",
    ]
    assert _list(logged_in_client, "todos", parecido="MAIZ") == ["HARINA de maíz"]
    # "de" tiene menos de 3 letras: no hace parecidos a «Harina de maíz» con «Leche de soya»
    assert "Leche de soya" not in _list(logged_in_client, "todos", parecido="harina de trigo")
    # Compara palabras enteras, no pedazos: "pan" no encuentra "Empanada"
    assert _list(logged_in_client, "todos", parecido="pan") == ["Pan", "Pan integral"]


def test_similar_brings_products_and_supplies_active_and_inactive_but_not_deleted(
    logged_in_client, session
):
    _create(logged_in_client, session, "Aceite")  # no se parece: no debe salir
    _create(logged_in_client, session, "Harina de trigo")  # producto
    _create(logged_in_client, session, "Harina de maíz", se_vende=False, es_insumo=True)  # insumo
    inactivo = _create(logged_in_client, session, "Harina integral")
    logged_in_client.patch(
        f"{URL}/{inactivo['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )
    eliminado = _create(logged_in_client, session, "Harina vieja")
    logged_in_client.delete(f"{URL}/{eliminado['id']}", headers=_csrf_headers(logged_in_client))

    assert _list(logged_in_client, "todos", parecido="harina") == [
        "Harina de maíz",
        "Harina de trigo",
        "Harina integral",
    ]


def test_similar_with_only_short_words_brings_none(logged_in_client, session):
    _create_many(logged_in_client, session, ["Pan de bono", "X"])

    # Sin ninguna palabra de 3 letras o más no hay con qué comparar: ninguno, no «todos»
    assert _list(logged_in_client, "todos", parecido="de x") == []
    # Vacío sí es «sin filtro», como los demás
    assert _list(logged_in_client, "todos", parecido="") == ["Pan de bono", "X"]
