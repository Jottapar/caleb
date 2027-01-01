from datetime import UTC, datetime
from decimal import Decimal

from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.items import service as items_service
from app.modules.services import service as services_service
from app.modules.services.schemas import ServiceCreate
from app.modules.taxes.models import Tax
from app.modules.technical_sheets.models import (
    TechnicalSheet,
    TechnicalSheetChildLine,
    TechnicalSheetItemLine,
    TechnicalSheetServiceLine,
)
from app.modules.users.models import User
from tests.modules.technical_sheets.conftest import EMAIL
from tests.items_list import all_items
from tests.sheets_list import all_sheets

URL = "/api/v1/technical-sheets"


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _empresa(session) -> Company:
    return session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()


def _sin_impuesto_id(session) -> int:
    empresa = _empresa(session)
    return session.exec(
        select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id)
    ).one().id


def _insumo(
    session, nombre, costo, es_insumo=True, se_vende=False, empresa_id=None, unidad="und"
):
    return items_service.create_item(
        session,
        empresa_id=empresa_id or _empresa(session).id,
        nombre=nombre,
        impuesto_id=_sin_impuesto_id(session),
        unidad=unidad,
        costo=costo,
        se_vende=se_vende,
        es_insumo=es_insumo,
        contenido=Decimal(1),
        unidad_inicial=unidad,
        unidad_venta=unidad,
        sin_codigo_fabricante=True,
    )


def _servicio(session, nombre="Corte de pelo", costo=8000):
    return services_service.create_service(
        session, _empresa(session).id, ServiceCreate(nombre=nombre, costo=Decimal(costo))
    )


def _post(logged_in_client, session, **overrides):
    body = {
        "nombre": "Corte de pelo para hombre",
        "impuesto_id": _sin_impuesto_id(session),
        "precio_venta": "25000",
    }
    body.update(overrides)
    return logged_in_client.post(URL, json=body, headers=_csrf_headers(logged_in_client))


def test_create_sheet_returns_201_with_code_and_cost_from_supplies_and_services(
    logged_in_client, session
):
    gel = _insumo(session, "Gel", 1000)
    corte = _servicio(session, costo=8000)

    response = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "0.1", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id, "cantidad": "1"}],
    )

    assert response.status_code == 201
    body = response.json()
    assert body["codigo"] == "F0001"
    assert body["nombre"] == "Corte de pelo para hombre"
    assert body["precio_venta"] == "25000.00"
    # 0,1 x 1000 + 1 x 8000
    assert body["costo"] == "8100.00"
    assert [i["nombre"] for i in body["insumos"]] == ["Gel"]
    assert [s["nombre"] for s in body["servicios"]] == ["Corte de pelo"]


def test_create_sheet_service_quantity_defaults_to_one(logged_in_client, session):
    corte = _servicio(session, costo=8000)

    response = _post(logged_in_client, session, servicios=[{"servicio_id": corte.id}])

    assert response.status_code == 201
    assert response.json()["servicios"][0]["cantidad"] == "1.0000"
    assert response.json()["costo"] == "8000.00"


def test_create_sheet_accepts_only_a_service_without_supplies(logged_in_client, session):
    asesoria = _servicio(session, nombre="Asesoria", costo=5000)

    response = _post(logged_in_client, session, servicios=[{"servicio_id": asesoria.id}])

    assert response.status_code == 201
    assert response.json()["insumos"] == []


def test_create_sheet_codes_are_consecutive(logged_in_client, session):
    corte = _servicio(session)
    _post(logged_in_client, session, servicios=[{"servicio_id": corte.id}])

    response = _post(
        logged_in_client, session, nombre="Otro", servicios=[{"servicio_id": corte.id}]
    )

    assert response.json()["codigo"] == "F0002"


def test_sheet_cost_follows_the_current_cost_of_supplies_and_services(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    corte = _servicio(session, costo=8000)
    _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "2", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id, "cantidad": "1"}],
    )

    logged_in_client.patch(
        f"/api/v1/items/{gel.id}", json={"costo": "1500"}, headers=_csrf_headers(logged_in_client)
    )
    corte.costo = Decimal(9000)
    session.add(corte)
    session.flush()
    fichas = all_sheets(logged_in_client)

    # 2 x 1500 + 1 x 9000
    assert fichas[0]["costo"] == "12000.00"


def test_create_sheet_accepts_supply_that_is_also_sold(logged_in_client, session):
    agua = _insumo(session, "Agua", 800, es_insumo=True, se_vende=True)

    response = _post(logged_in_client, session, insumos=[{"item_id": agua.id, "cantidad": "1", "unidad": "und"}])

    assert response.status_code == 201


def test_create_sheet_rejects_item_that_is_not_a_supply(logged_in_client, session):
    pan = _insumo(session, "Pan", 300, es_insumo=False, se_vende=True)

    response = _post(logged_in_client, session, insumos=[{"item_id": pan.id, "cantidad": "1", "unidad": "und"}])

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_sheet_rejects_without_any_line(logged_in_client, session):
    response = _post(logged_in_client, session, insumos=[], servicios=[])

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"


def test_create_sheet_rejects_repeated_supply(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)

    response = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}, {"item_id": gel.id, "cantidad": "2", "unidad": "und"}],
    )

    assert response.status_code == 422


def test_create_sheet_rejects_repeated_service(logged_in_client, session):
    corte = _servicio(session)

    response = _post(
        logged_in_client,
        session,
        servicios=[
            {"servicio_id": corte.id, "cantidad": "1"},
            {"servicio_id": corte.id, "cantidad": "2"},
        ],
    )

    assert response.status_code == 422


def test_create_sheet_rejects_zero_quantity_in_supply(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)

    response = _post(logged_in_client, session, insumos=[{"item_id": gel.id, "cantidad": "0", "unidad": "und"}])

    assert response.status_code == 422


def test_create_sheet_rejects_zero_quantity_in_service(logged_in_client, session):
    corte = _servicio(session)

    response = _post(
        logged_in_client, session, servicios=[{"servicio_id": corte.id, "cantidad": "0"}]
    )

    assert response.status_code == 422


def test_create_sheet_rejects_empty_name(logged_in_client, session):
    corte = _servicio(session)

    response = _post(
        logged_in_client, session, nombre="  ", servicios=[{"servicio_id": corte.id}]
    )

    assert response.status_code == 422


def test_create_sheet_rejects_supply_from_another_company(logged_in_client, session):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    session.add(Tax(empresa_id=otra.id, nombre="Sin impuesto", porcentaje=0))
    session.flush()
    ajeno = items_service.create_item(
        session,
        empresa_id=otra.id,
        nombre="Gel ajeno",
        impuesto_id=session.exec(select(Tax).where(Tax.empresa_id == otra.id)).one().id,
        se_vende=False,
        es_insumo=True,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )

    response = _post(logged_in_client, session, insumos=[{"item_id": ajeno.id, "cantidad": "1", "unidad": "und"}])

    assert response.status_code == 422


def test_create_sheet_rejects_service_from_another_company(logged_in_client, session):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    ajeno = services_service.create_service(
        session, otra.id, ServiceCreate(nombre="Servicio ajeno", costo=Decimal(100))
    )

    response = _post(logged_in_client, session, servicios=[{"servicio_id": ajeno.id}])

    assert response.status_code == 422


def test_create_sheet_does_not_touch_supply_stock(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)

    _post(logged_in_client, session, insumos=[{"item_id": gel.id, "cantidad": "2", "unidad": "und"}])
    items = all_items(logged_in_client)

    assert Decimal(items[0]["existencias"]) == 0


def test_list_sheets_requires_authentication(client):
    response = client.get(URL)

    assert response.status_code == 401


def _put(logged_in_client, session, sheet_id, **overrides):
    body = {
        "nombre": "Corte editado",
        "impuesto_id": _sin_impuesto_id(session),
        "precio_venta": "30000",
        "se_vende": True,
    }
    body.update(overrides)
    return logged_in_client.put(
        f"{URL}/{sheet_id}", json=body, headers=_csrf_headers(logged_in_client)
    )


def test_update_sheet_changes_header_and_replaces_all_lines(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    cera = _insumo(session, "Cera", 2000)
    corte = _servicio(session, costo=8000)
    lavado = _servicio(session, nombre="Lavado", costo=3000)
    creada = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "0.1", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id, "cantidad": "1"}],
    ).json()

    response = _put(
        logged_in_client,
        session,
        creada["id"],
        insumos=[{"item_id": cera.id, "cantidad": "2", "unidad": "und"}],
        servicios=[{"servicio_id": lavado.id, "cantidad": "1"}],
    )

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == creada["id"]
    assert body["codigo"] == "F0001"  # el codigo no cambia
    assert body["nombre"] == "Corte editado"
    assert body["precio_venta"] == "30000.00"
    assert [i["nombre"] for i in body["insumos"]] == ["Cera"]
    assert [s["nombre"] for s in body["servicios"]] == ["Lavado"]
    # 2 x 2000 + 1 x 3000: las lineas viejas ya no cuentan
    assert body["costo"] == "7000.00"


def test_update_sheet_can_remove_all_supplies_if_a_service_remains(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    corte = _servicio(session)
    creada = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id}],
    ).json()

    response = _put(
        logged_in_client, session, creada["id"], servicios=[{"servicio_id": corte.id}]
    )

    assert response.status_code == 200
    assert response.json()["insumos"] == []


def test_update_sheet_rejects_without_any_line_and_keeps_the_old_ones(logged_in_client, session):
    corte = _servicio(session)
    creada = _post(logged_in_client, session, servicios=[{"servicio_id": corte.id}]).json()

    response = _put(logged_in_client, session, creada["id"])

    assert response.status_code == 422
    listadas = all_sheets(logged_in_client)
    assert [s["nombre"] for s in listadas[0]["servicios"]] == ["Corte de pelo"]


def test_update_sheet_rejects_repeated_supply(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    creada = _post(
        logged_in_client, session, insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}]
    ).json()

    response = _put(
        logged_in_client,
        session,
        creada["id"],
        insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}, {"item_id": gel.id, "cantidad": "2", "unidad": "und"}],
    )

    assert response.status_code == 422


def test_update_sheet_rejects_empty_name(logged_in_client, session):
    corte = _servicio(session)
    creada = _post(logged_in_client, session, servicios=[{"servicio_id": corte.id}]).json()

    response = _put(
        logged_in_client,
        session,
        creada["id"],
        nombre="  ",
        servicios=[{"servicio_id": corte.id}],
    )

    assert response.status_code == 422


def test_update_sheet_returns_404_if_it_does_not_exist(logged_in_client, session):
    corte = _servicio(session)

    response = _put(logged_in_client, session, 999, servicios=[{"servicio_id": corte.id}])

    assert response.status_code == 404


def test_update_sheet_requires_authentication(client):
    response = client.put(f"{URL}/1", json={})

    assert response.status_code == 401


def test_deactivate_and_reactivate_sheet(logged_in_client, session):
    corte = _servicio(session)
    creada = _post(logged_in_client, session, servicios=[{"servicio_id": corte.id}]).json()
    headers = _csrf_headers(logged_in_client)

    off = logged_in_client.patch(f"{URL}/{creada['id']}", json={"activo": False}, headers=headers)
    on = logged_in_client.patch(f"{URL}/{creada['id']}", json={"activo": True}, headers=headers)

    assert off.status_code == 200
    assert off.json()["activo"] is False
    # Desactivar no toca nada mas: las lineas siguen ahi
    assert [s["nombre"] for s in off.json()["servicios"]] == ["Corte de pelo"]
    assert on.json()["activo"] is True


def test_set_active_returns_404_if_it_does_not_exist(logged_in_client):
    response = logged_in_client.patch(
        f"{URL}/999", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 404


def test_delete_sheet_soft_deletes_it_and_keeps_its_lines(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    corte = _servicio(session)
    creada = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id}],
    ).json()

    response = logged_in_client.delete(
        f"{URL}/{creada['id']}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204
    assert all_sheets(logged_in_client) == []
    # Borrado logico (historia 7d): la fila sigue, marcada con la fecha y quien la elimino
    fila = session.exec(select(TechnicalSheet).where(TechnicalSheet.id == creada["id"])).one()
    session.refresh(fila)
    johan = session.exec(select(User.id).where(User.email == EMAIL)).one()
    assert fila.deleted_at is not None
    assert fila.deleted_by_id == johan
    # Sus lineas se conservan, para poder restaurarla completa
    lineas_insumo = session.exec(
        select(TechnicalSheetItemLine).where(TechnicalSheetItemLine.ficha_tecnica_id == fila.id)
    ).all()
    lineas_servicio = session.exec(
        select(TechnicalSheetServiceLine).where(
            TechnicalSheetServiceLine.ficha_tecnica_id == fila.id
        )
    ).all()
    assert len(lineas_insumo) == 1
    assert len(lineas_servicio) == 1


def test_delete_sheet_from_other_company_returns_404(logged_in_client, session):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_servicio = services_service.create_service(
        session, otra.id, ServiceCreate(nombre="Ajeno", costo=Decimal(1))
    )
    from app.modules.technical_sheets import service as sheets_service
    from app.modules.technical_sheets.schemas import (
        SheetServiceLineCreate,
        TechnicalSheetCreate,
    )

    ajena = sheets_service.create_technical_sheet(
        session,
        otra.id,
        TechnicalSheetCreate(
            nombre="Ficha ajena",
            impuesto_id=otro_impuesto.id,
            servicios=[SheetServiceLineCreate(servicio_id=ajeno_servicio.id)],
        ),
    )

    response = logged_in_client.delete(
        f"{URL}/{ajena.id}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 404


def test_delete_sheet_returns_404_if_it_does_not_exist(logged_in_client):
    response = logged_in_client.delete(f"{URL}/999", headers=_csrf_headers(logged_in_client))

    assert response.status_code == 404


def _desactivar_item(logged_in_client, item_id):
    return logged_in_client.patch(
        f"/api/v1/items/{item_id}",
        json={"activo": False},
        headers=_csrf_headers(logged_in_client),
    )


def test_cannot_deactivate_supply_used_by_an_active_sheet(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    _post(logged_in_client, session, insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}])

    response = _desactivar_item(logged_in_client, gel.id)

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede desactivar Gel porque la ficha tecnica "
        "Corte de pelo para hombre lo esta utilizando"
    )
    items = all_items(logged_in_client)
    assert items[0]["activo"] is True


def test_deactivate_error_names_every_active_sheet_using_the_supply(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    linea = [{"item_id": gel.id, "cantidad": "1", "unidad": "und"}]
    _post(logged_in_client, session, nombre="Corte B", insumos=linea)
    _post(logged_in_client, session, nombre="Corte A", insumos=linea)

    response = _desactivar_item(logged_in_client, gel.id)

    assert response.status_code == 422
    assert "Corte A, Corte B" in response.json()["message"]


def test_can_deactivate_supply_when_its_sheets_are_inactive(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    creada = _post(
        logged_in_client, session, insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}]
    ).json()
    logged_in_client.patch(
        f"{URL}/{creada['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    response = _desactivar_item(logged_in_client, gel.id)

    assert response.status_code == 200
    assert response.json()["activo"] is False


def test_can_deactivate_item_that_no_sheet_uses(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)

    response = _desactivar_item(logged_in_client, gel.id)

    assert response.status_code == 200


def test_sheet_code_does_not_repeat_after_deleting_one_from_the_middle(logged_in_client, session):
    corte = _servicio(session)
    linea = [{"servicio_id": corte.id}]
    creadas = [
        _post(logged_in_client, session, nombre=nombre, servicios=linea).json()
        for nombre in ("A", "B", "C")
    ]
    assert [c["codigo"] for c in creadas] == ["F0001", "F0002", "F0003"]
    logged_in_client.delete(
        f"{URL}/{creadas[0]['id']}", headers=_csrf_headers(logged_in_client)
    )

    nueva = _post(logged_in_client, session, nombre="D", servicios=linea).json()

    assert nueva["codigo"] == "F0004"


def _user_id(session, email: str) -> int:
    return session.exec(select(User.id).where(User.email == email)).one()


def _sheet_rows(session, sheet_id: int):
    """La ficha y todas sus líneas (insumos y mano de obra), para revisar su auditoría."""
    ficha = session.exec(select(TechnicalSheet).where(TechnicalSheet.id == sheet_id)).one()
    insumos = session.exec(
        select(TechnicalSheetItemLine).where(TechnicalSheetItemLine.ficha_tecnica_id == sheet_id)
    ).all()
    servicios = session.exec(
        select(TechnicalSheetServiceLine).where(
            TechnicalSheetServiceLine.ficha_tecnica_id == sheet_id
        )
    ).all()
    return ficha, list(insumos), list(servicios)


def test_creating_a_sheet_saves_the_user_as_author_of_the_sheet_and_all_its_lines(
    logged_in_client, session
):
    gel = _insumo(session, "Gel", 1000)
    corte = _servicio(session)
    creada = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "0.1", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id, "cantidad": "1"}],
    ).json()

    johan = _user_id(session, EMAIL)
    ficha, insumos, servicios = _sheet_rows(session, creada["id"])
    assert len(insumos) == 1 and len(servicios) == 1
    for fila in (ficha, *insumos, *servicios):
        assert fila.created_by_id == johan
        assert fila.updated_by_id == johan
        assert fila.created_at == fila.updated_at


def test_editing_a_sheet_saves_the_editor_as_updated_by_and_keeps_the_creator(
    logged_in_client, session, log_in_as_other_admin
):
    gel = _insumo(session, "Gel", 1000)
    cera = _insumo(session, "Cera", 2000)
    corte = _servicio(session)
    creada = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "0.1", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id, "cantidad": "1"}],
    ).json()
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    response = _put(
        logged_in_client,
        session,
        creada["id"],
        insumos=[{"item_id": cera.id, "cantidad": "2", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id, "cantidad": "1"}],
    )

    assert response.status_code == 200
    ficha, insumos, servicios = _sheet_rows(session, creada["id"])
    assert ficha.created_by_id == johan
    assert ficha.updated_by_id == maria
    assert ficha.updated_at > ficha.created_at
    # Las líneas se reemplazan: las nuevas son filas nuevas, creadas por quien editó.
    for linea in (*insumos, *servicios):
        assert linea.created_by_id == maria
        assert linea.updated_by_id == maria


def test_editing_only_the_lines_of_a_sheet_counts_as_editing_the_sheet(
    logged_in_client, session, log_in_as_other_admin
):
    gel = _insumo(session, "Gel", 1000)
    cera = _insumo(session, "Cera", 2000)
    corte = _servicio(session)
    creada = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "0.1", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id, "cantidad": "1"}],
    ).json()
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    # Mismo nombre, precio e impuesto que al crearla: solo cambia el insumo.
    response = _put(
        logged_in_client,
        session,
        creada["id"],
        nombre="Corte de pelo para hombre",
        precio_venta="25000",
        insumos=[{"item_id": cera.id, "cantidad": "2", "unidad": "und"}],
        servicios=[{"servicio_id": corte.id, "cantidad": "1"}],
    )

    assert response.status_code == 200
    ficha, _, _ = _sheet_rows(session, creada["id"])
    assert ficha.created_by_id == johan
    assert ficha.updated_by_id == maria
    assert ficha.updated_at > ficha.created_at


def test_saving_a_sheet_with_the_same_data_still_counts_as_an_edit(
    logged_in_client, session, log_in_as_other_admin
):
    gel = _insumo(session, "Gel", 1000)
    corte = _servicio(session)
    lineas = {
        "insumos": [{"item_id": gel.id, "cantidad": "0.1", "unidad": "und"}],
        "servicios": [{"servicio_id": corte.id, "cantidad": "1"}],
    }
    creada = _post(logged_in_client, session, **lineas).json()
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    # Nada cambia: mismo nombre, precio, impuesto y líneas que al crearla.
    response = _put(
        logged_in_client,
        session,
        creada["id"],
        nombre="Corte de pelo para hombre",
        precio_venta="25000",
        **lineas,
    )

    assert response.status_code == 200
    ficha, _, _ = _sheet_rows(session, creada["id"])
    assert ficha.created_by_id == johan
    assert ficha.updated_by_id == maria
    assert ficha.updated_at > ficha.created_at


def test_activating_or_deactivating_a_sheet_counts_as_editing_it(
    logged_in_client, session, log_in_as_other_admin
):
    gel = _insumo(session, "Gel", 1000)
    creada = _post(
        logged_in_client, session, insumos=[{"item_id": gel.id, "cantidad": "0.1", "unidad": "und"}]
    ).json()
    johan = _user_id(session, EMAIL)
    maria = log_in_as_other_admin(logged_in_client)

    response = logged_in_client.patch(
        f"{URL}/{creada['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 200
    ficha, insumos, _ = _sheet_rows(session, creada["id"])
    assert ficha.created_by_id == johan
    assert ficha.updated_by_id == maria
    assert ficha.updated_at > ficha.created_at
    # Activar o desactivar no toca las líneas: siguen como las dejó Johan.
    assert [linea.updated_by_id for linea in insumos] == [johan]


# --- Unidad de cada insumo (historia 3l) ---


def test_create_sheet_saves_the_unit_of_each_supply_line(logged_in_client, session):
    harina = _insumo(session, "Harina", 4000, unidad="kg")

    response = _post(
        logged_in_client,
        session,
        nombre="Pan",
        insumos=[{"item_id": harina.id, "cantidad": "250", "unidad": "g"}],
    )

    assert response.status_code == 201
    linea = response.json()["insumos"][0]
    assert Decimal(linea["cantidad"]) == Decimal("250")
    assert linea["unidad"] == "g"
    guardada = session.exec(
        select(TechnicalSheetItemLine).where(
            TechnicalSheetItemLine.ficha_tecnica_id == response.json()["id"]
        )
    ).one()
    assert guardada.unidad == "g"


def test_create_sheet_rejects_a_supply_line_without_unit(logged_in_client, session):
    harina = _insumo(session, "Harina", 4000, unidad="kg")

    response = _post(
        logged_in_client,
        session,
        nombre="Pan",
        insumos=[{"item_id": harina.id, "cantidad": "250"}],
    )

    assert response.status_code == 422
    assert response.json() == {"error": "validation_error", "message": "Falta el campo «unidad»"}
    assert session.exec(select(TechnicalSheet).where(TechnicalSheet.nombre == "Pan")).first() is None


def test_create_sheet_rejects_a_unit_from_another_family(logged_in_client, session):
    harina = _insumo(session, "Harina", 4000, unidad="kg")

    response = _post(
        logged_in_client,
        session,
        nombre="Pan",
        insumos=[{"item_id": harina.id, "cantidad": "1", "unidad": "l"}],
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert "Harina" in response.json()["message"]
    assert session.exec(select(TechnicalSheet).where(TechnicalSheet.nombre == "Pan")).first() is None


def test_sheet_cost_converts_each_supply_quantity_to_its_unit(logged_in_client, session):
    harina = _insumo(session, "Harina", 4000, unidad="kg")

    response = _post(
        logged_in_client,
        session,
        nombre="Pan",
        insumos=[{"item_id": harina.id, "cantidad": "250", "unidad": "g"}],
    )

    assert response.status_code == 201
    assert response.json()["costo"] == "1000.00"


def test_sheet_returns_its_cost_with_four_decimals_as_the_receipt_copies_it(
    logged_in_client, session
):
    # 1 g de una harina de $7 el kg cuesta $0,007: el recibo copia 0.0070, no el 0.01 redondeado
    harina = _insumo(session, "Harina", 7, unidad="kg")

    response = _post(
        logged_in_client,
        session,
        nombre="Pan",
        insumos=[{"item_id": harina.id, "cantidad": "1", "unidad": "g"}],
    )

    assert (response.json()["costo"], response.json()["costo_unidad"]) == ("0.01", "0.0070")


def test_sheet_returns_the_supply_unit_on_each_line(logged_in_client, session):
    harina = _insumo(session, "Harina", 4000, unidad="kg")

    response = _post(
        logged_in_client,
        session,
        nombre="Pan",
        insumos=[{"item_id": harina.id, "cantidad": "250", "unidad": "g"}],
    )

    linea = response.json()["insumos"][0]
    assert linea["unidad"] == "g"
    assert linea["unidad_insumo"] == "kg"


# --- Productos eliminados (historia 3h) ---


def test_create_sheet_rejects_a_deleted_supply(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    logged_in_client.delete(f"/api/v1/items/{gel.id}", headers=_csrf_headers(logged_in_client))

    response = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}],
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert response.json()["message"] == f"Insumo invalido: {gel.id}"


def test_delete_supply_used_by_a_sheet_is_rejected_naming_the_sheet(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    _post(
        logged_in_client,
        session,
        nombre="Corte de pelo para hombre",
        insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}],
    )

    response = logged_in_client.delete(
        f"/api/v1/items/{gel.id}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["error"] == "business_error"
    assert response.json()["message"] == (
        "No se puede eliminar Gel porque la ficha tecnica "
        "Corte de pelo para hombre lo esta utilizando"
    )
    # El producto sigue en la lista
    ids = [i["id"] for i in all_items(logged_in_client)]
    assert gel.id in ids


def test_delete_supply_used_by_an_inactive_sheet_is_also_rejected_naming_every_sheet(
    logged_in_client, session
):
    gel = _insumo(session, "Gel", 1000)
    linea = [{"item_id": gel.id, "cantidad": "1", "unidad": "und"}]
    activa = _post(logged_in_client, session, nombre="Corte clásico", insumos=linea).json()
    inactiva = _post(logged_in_client, session, nombre="Barba", insumos=linea).json()
    logged_in_client.patch(
        f"{URL}/{inactiva['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    response = logged_in_client.delete(
        f"/api/v1/items/{gel.id}", headers=_csrf_headers(logged_in_client)
    )

    assert activa["activo"] is True
    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede eliminar Gel porque las fichas tecnicas Barba, Corte clásico lo estan utilizando"
    )


# ---------- Fichas dentro de fichas (historia 7f) ----------


def _salsa(logged_in_client, session, costo=2000, **overrides):
    """Crea la ficha «Salsa de la casa», con un solo insumo que le da el costo pedido."""
    tomate = _insumo(session, "Tomate salsa", costo)
    datos = {
        "nombre": "Salsa de la casa",
        "precio_venta": "9000",
        "insumos": [{"item_id": tomate.id, "cantidad": "1", "unidad": "und"}],
    }
    datos.update(overrides)
    return _post(logged_in_client, session, **datos).json()


def test_create_sheet_with_a_child_adds_its_cost_times_quantity_but_not_its_price(
    logged_in_client, session
):
    salsa = _salsa(logged_in_client, session, costo=2000)
    pan = _insumo(session, "Pan", 500)

    response = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        insumos=[{"item_id": pan.id, "cantidad": "1", "unidad": "und"}],
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    )

    assert response.status_code == 201
    body = response.json()
    # 1 x 500 del pan + 0,05 x 2000 de la salsa. Su precio de venta (9000) no cuenta
    assert body["costo"] == "600.00"
    assert body["fichas"] == [
        {
            "ficha_hija_id": salsa["id"],
            "codigo": salsa["codigo"],
            "nombre": "Salsa de la casa",
            "cantidad": "0.0500",
            "costo_unitario": "2000.00",
        }
    ]


def test_parent_cost_follows_the_current_cost_of_a_child_supply(logged_in_client, session):
    salsa = _salsa(logged_in_client, session, costo=2000)
    tomate_id = salsa["insumos"][0]["item_id"]
    pan = _insumo(session, "Pan", 500)
    _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        insumos=[{"item_id": pan.id, "cantidad": "1", "unidad": "und"}],
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    )

    logged_in_client.patch(
        f"/api/v1/items/{tomate_id}",
        json={"costo": "4000"},
        headers=_csrf_headers(logged_in_client),
    )
    hamburguesa = [f for f in all_sheets(logged_in_client) if f["nombre"] == "Hamburguesa"][0]

    # 1 x 500 del pan + 0,05 x 4000: la salsa ahora cuesta el doble
    assert hamburguesa["costo"] == "700.00"
    assert hamburguesa["fichas"][0]["costo_unitario"] == "4000.00"


def test_create_sheet_accepts_only_child_sheets_without_supplies_or_services(
    logged_in_client, session
):
    salsa = _salsa(logged_in_client, session, costo=2000)

    response = _post(
        logged_in_client,
        session,
        nombre="Porción de salsa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.5"}],
    )

    assert response.status_code == 201
    assert response.json()["insumos"] == []
    assert response.json()["servicios"] == []
    assert response.json()["costo"] == "1000.00"


def test_create_sheet_rejects_a_child_that_already_has_children(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    hamburguesa = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    ).json()

    response = _post(
        logged_in_client,
        session,
        nombre="Combo",
        fichas=[{"ficha_hija_id": hamburguesa["id"], "cantidad": "1"}],
    )

    assert response.status_code == 422
    assert response.json()["message"] == (
        "Hamburguesa ya lleva otras fichas: no puede ir dentro de otra ficha"
    )


def test_update_sheet_rejects_adding_children_to_a_sheet_that_is_a_child(
    logged_in_client, session
):
    salsa = _salsa(logged_in_client, session)
    _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    )
    aderezo = _salsa(logged_in_client, session, nombre="Aderezo")

    response = _put(
        logged_in_client,
        session,
        salsa["id"],
        nombre="Salsa de la casa",
        insumos=_insumos_de(salsa),
        fichas=[{"ficha_hija_id": aderezo["id"], "cantidad": "0.1"}],
    )

    assert response.status_code == 422
    assert response.json()["message"] == (
        "Salsa de la casa ya va dentro de otra ficha: no puede llevar otras fichas"
    )


def _insumos_de(ficha):
    """Las lineas de insumo de una ficha devuelta por la API, listas para volver a enviarlas."""
    return [
        {"item_id": i["item_id"], "cantidad": i["cantidad"], "unidad": i["unidad"]}
        for i in ficha["insumos"]
    ]


def test_update_sheet_rejects_the_sheet_as_its_own_child(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)

    response = _put(
        logged_in_client,
        session,
        salsa["id"],
        nombre="Salsa de la casa",
        insumos=_insumos_de(salsa),
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "1"}],
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Una ficha técnica no puede ir dentro de sí misma"


def test_create_sheet_rejects_an_inactive_child(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    logged_in_client.patch(
        f"{URL}/{salsa['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )

    response = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    )

    assert response.status_code == 422
    assert response.json()["message"] == (
        "Salsa de la casa está inactiva: no puede ir dentro de otra ficha"
    )


def test_create_sheet_rejects_a_repeated_child(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)

    response = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[
            {"ficha_hija_id": salsa["id"], "cantidad": "0.05"},
            {"ficha_hija_id": salsa["id"], "cantidad": "0.1"},
        ],
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Una ficha no se puede repetir dentro de otra"


def test_create_sheet_rejects_zero_quantity_in_a_child(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)

    response = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0"}],
    )

    assert response.status_code == 422
    assert response.json()["message"] == (
        "La cantidad de cada ficha dentro de otra debe ser mayor a cero"
    )


def test_create_sheet_rejects_a_child_from_another_company(logged_in_client, session):
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    otro_impuesto = Tax(empresa_id=otra.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_servicio = services_service.create_service(
        session, otra.id, ServiceCreate(nombre="Ajeno", costo=Decimal(1))
    )
    from app.modules.technical_sheets import service as sheets_service
    from app.modules.technical_sheets.schemas import (
        SheetServiceLineCreate,
        TechnicalSheetCreate,
    )

    ajena = sheets_service.create_technical_sheet(
        session,
        otra.id,
        TechnicalSheetCreate(
            nombre="Salsa ajena",
            impuesto_id=otro_impuesto.id,
            servicios=[SheetServiceLineCreate(servicio_id=ajeno_servicio.id)],
        ),
    )

    response = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": ajena.id, "cantidad": "0.05"}],
    )

    assert response.status_code == 422
    assert response.json()["message"] == f"Ficha técnica inválida: {ajena.id}"


def test_update_sheet_replaces_its_child_lines(logged_in_client, session):
    salsa = _salsa(logged_in_client, session, costo=2000)
    aderezo = _salsa(logged_in_client, session, costo=1000, nombre="Aderezo")
    hamburguesa = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    ).json()

    response = _put(
        logged_in_client,
        session,
        hamburguesa["id"],
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": aderezo["id"], "cantidad": "0.1"}],
    )

    assert response.status_code == 200
    assert [f["nombre"] for f in response.json()["fichas"]] == ["Aderezo"]
    # 0,1 x 1000: la salsa ya no cuenta
    assert response.json()["costo"] == "100.00"


def test_delete_parent_sheet_keeps_its_child_lines_and_the_child(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    hamburguesa = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    ).json()

    response = logged_in_client.delete(
        f"{URL}/{hamburguesa['id']}", headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 204
    # La salsa es otra ficha: sigue existiendo
    assert [f["nombre"] for f in all_sheets(logged_in_client)] == ["Salsa de la casa"]
    # La linea de la hamburguesa hacia la salsa se conserva (borrado logico, historia 7d)
    lineas = session.exec(
        select(TechnicalSheetChildLine).where(
            TechnicalSheetChildLine.ficha_tecnica_id == hamburguesa["id"]
        )
    ).all()
    assert len(lineas) == 1


def test_sheet_cost_uses_the_cost_of_one_unit_of_the_supply(logged_in_client, session):
    # Historia 3s: un shampoo de 250 ml que costó $19.000 → el ml cuesta $76
    shampoo = items_service.create_item(
        session,
        empresa_id=_empresa(session).id,
        nombre="Shampoo",
        impuesto_id=_sin_impuesto_id(session),
        unidad="ml",
        contenido=Decimal("250"),
        unidad_inicial="ml",
        unidad_venta="ml",
        costo=Decimal("19000"),
        se_vende=False,
        es_insumo=True,
        sin_codigo_fabricante=True,
    )

    response = _post(
        logged_in_client,
        session,
        insumos=[{"item_id": shampoo.id, "cantidad": "10", "unidad": "ml"}],
    )

    assert response.status_code == 201
    body = response.json()
    assert Decimal(body["insumos"][0]["costo_unitario"]) == Decimal("76")
    assert Decimal(body["costo"]) == Decimal("760")


# ---------- Proteger una ficha que esta dentro de otra (historia 7h) ----------


def _padre(logged_in_client, session, nombre, salsa, activa=True):
    """Una ficha que lleva 0,05 de la salsa. Si `activa` es False, se desactiva despues de crearla."""
    padre = _post(
        logged_in_client,
        session,
        nombre=nombre,
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    ).json()
    if not activa:
        logged_in_client.patch(
            f"{URL}/{padre['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
        )
    return padre


def _desactivar_ficha(logged_in_client, sheet_id):
    return logged_in_client.patch(
        f"{URL}/{sheet_id}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )


def _eliminar_ficha(logged_in_client, sheet_id):
    return logged_in_client.delete(f"{URL}/{sheet_id}", headers=_csrf_headers(logged_in_client))


def _ficha(logged_in_client, sheet_id) -> dict | None:
    fichas = all_sheets(logged_in_client)
    return next((f for f in fichas if f["id"] == sheet_id), None)


def test_cannot_deactivate_a_sheet_inside_an_active_sheet(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    _padre(logged_in_client, session, "Hamburguesa", salsa)

    response = _desactivar_ficha(logged_in_client, salsa["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede desactivar Salsa de la casa porque la ficha tecnica "
        "Hamburguesa la esta utilizando"
    )
    assert _ficha(logged_in_client, salsa["id"])["activo"] is True


def test_deactivate_sheet_error_names_every_active_parent(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    _padre(logged_in_client, session, "Perro caliente", salsa)
    _padre(logged_in_client, session, "Hamburguesa", salsa)

    response = _desactivar_ficha(logged_in_client, salsa["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede desactivar Salsa de la casa porque las fichas tecnicas "
        "Hamburguesa, Perro caliente la estan utilizando"
    )


def test_can_deactivate_a_sheet_whose_parents_are_inactive(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    _padre(logged_in_client, session, "Hamburguesa", salsa, activa=False)

    response = _desactivar_ficha(logged_in_client, salsa["id"])

    assert response.status_code == 200
    assert response.json()["activo"] is False


def test_cannot_delete_a_sheet_inside_another_naming_it(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    _padre(logged_in_client, session, "Hamburguesa", salsa)

    response = _eliminar_ficha(logged_in_client, salsa["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede eliminar Salsa de la casa porque la ficha tecnica "
        "Hamburguesa la esta utilizando. Primero quitala de esa ficha"
    )
    assert _ficha(logged_in_client, salsa["id"]) is not None


def test_cannot_delete_a_sheet_inside_inactive_parents_naming_every_one(
    logged_in_client, session
):
    salsa = _salsa(logged_in_client, session)
    _padre(logged_in_client, session, "Perro caliente", salsa, activa=False)
    _padre(logged_in_client, session, "Hamburguesa", salsa, activa=False)

    response = _eliminar_ficha(logged_in_client, salsa["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede eliminar Salsa de la casa porque las fichas tecnicas "
        "Hamburguesa, Perro caliente la estan utilizando. Primero quitala de esas fichas"
    )
    assert _ficha(logged_in_client, salsa["id"]) is not None


def test_a_parent_from_another_company_does_not_block_nor_show_up(logged_in_client, session):
    # Un dato malo: una ficha de otra empresa que apunta a mi salsa. No debe bloquear ni aparecer.
    salsa = _salsa(logged_in_client, session)
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    impuesto = Tax(empresa_id=otra.id, nombre="Sin impuesto", porcentaje=0)
    session.add(impuesto)
    session.flush()
    ajena = TechnicalSheet(
        empresa_id=otra.id, codigo="F0001", nombre="Hamburguesa ajena", impuesto_id=impuesto.id
    )
    session.add(ajena)
    session.flush()
    session.add(
        TechnicalSheetChildLine(
            empresa_id=otra.id,
            ficha_tecnica_id=ajena.id,
            ficha_hija_id=salsa["id"],
            cantidad=Decimal("0.05"),
        )
    )
    session.flush()

    response = _desactivar_ficha(logged_in_client, salsa["id"])

    assert response.status_code == 200
    assert response.json()["activo"] is False


# ---------- Activar una ficha solo si su receta esta activa (historia 7i) ----------


def _activar_ficha(logged_in_client, sheet_id):
    return logged_in_client.patch(
        f"{URL}/{sheet_id}", json={"activo": True}, headers=_csrf_headers(logged_in_client)
    )


def test_cannot_activate_a_sheet_with_an_inactive_child(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    hamburguesa = _padre(logged_in_client, session, "Hamburguesa", salsa, activa=False)
    _desactivar_ficha(logged_in_client, salsa["id"])

    response = _activar_ficha(logged_in_client, hamburguesa["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede activar Hamburguesa porque lleva insumos o fichas inactivas: Salsa de la casa"
    )
    assert _ficha(logged_in_client, hamburguesa["id"])["activo"] is False


def test_activate_error_names_inactive_supplies_and_children_in_order(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    salsa = _salsa(logged_in_client, session)
    corte = _post(
        logged_in_client,
        session,
        nombre="Corte de pelo",
        insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}],
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "1"}],
    ).json()
    _desactivar_ficha(logged_in_client, corte["id"])
    _desactivar_ficha(logged_in_client, salsa["id"])
    _desactivar_item(logged_in_client, gel.id)

    response = _activar_ficha(logged_in_client, corte["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede activar Corte de pelo porque lleva insumos o fichas inactivas: "
        "Gel, Salsa de la casa"
    )


def test_can_activate_a_sheet_whose_supplies_and_children_are_active(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    salsa = _salsa(logged_in_client, session)
    corte = _post(
        logged_in_client,
        session,
        nombre="Corte de pelo",
        insumos=[{"item_id": gel.id, "cantidad": "1", "unidad": "und"}],
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "1"}],
    ).json()
    _desactivar_ficha(logged_in_client, corte["id"])

    response = _activar_ficha(logged_in_client, corte["id"])

    assert response.status_code == 200
    assert response.json()["activo"] is True


def test_create_or_edit_a_sheet_with_an_inactive_supply_is_rejected(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    corte = _servicio(session)
    existente = _post(logged_in_client, session, servicios=[{"servicio_id": corte.id}]).json()
    _desactivar_item(logged_in_client, gel.id)
    con_gel = [{"item_id": gel.id, "cantidad": "1", "unidad": "und"}]

    creada = _post(logged_in_client, session, nombre="Corte nuevo", insumos=con_gel)
    editada = _put(logged_in_client, session, existente["id"], insumos=con_gel)

    for response in (creada, editada):
        assert response.status_code == 422
        assert response.json()["message"] == "Gel esta inactivo: no puede ir en una ficha tecnica"


def test_activate_error_orders_names_like_the_other_messages(logged_in_client, session):
    # Postgres ordena sin distinguir mayusculas: «aceite» va antes que «Salsa de la casa»
    aceite = _insumo(session, "aceite", 1000)
    salsa = _salsa(logged_in_client, session)
    corte = _post(
        logged_in_client,
        session,
        nombre="Corte con aceite",
        insumos=[{"item_id": aceite.id, "cantidad": "1", "unidad": "und"}],
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "1"}],
    ).json()
    _desactivar_ficha(logged_in_client, corte["id"])
    _desactivar_ficha(logged_in_client, salsa["id"])
    _desactivar_item(logged_in_client, aceite.id)

    response = _activar_ficha(logged_in_client, corte["id"])

    assert response.json()["message"].endswith("inactivas: aceite, Salsa de la casa")


# ---------- Ficha tecnica que no se vende (historia 7g) ----------


def test_create_sheet_is_sold_by_default(logged_in_client, session):
    corte = _servicio(session)

    response = _post(logged_in_client, session, servicios=[{"servicio_id": corte.id}])

    assert response.status_code == 201
    assert response.json()["se_vende"] is True


def test_create_and_edit_a_sheet_that_is_not_sold(logged_in_client, session):
    tomate = _insumo(session, "Tomate", 1000)
    lineas = [{"item_id": tomate.id, "cantidad": "1", "unidad": "und"}]

    creada = _post(
        logged_in_client,
        session,
        nombre="Salsa de la casa",
        precio_venta="0",
        se_vende=False,
        insumos=lineas,
    )
    editada = _put(
        logged_in_client, session, creada.json()["id"], se_vende=True, insumos=lineas
    )
    otra_vez = _put(
        logged_in_client, session, creada.json()["id"], se_vende=False, insumos=lineas
    )

    assert creada.status_code == 201
    assert creada.json()["se_vende"] is False
    assert creada.json()["precio_venta"] == "0.00"
    assert editada.json()["se_vende"] is True
    assert otra_vez.json()["se_vende"] is False


def test_a_sheet_with_children_must_be_sold(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    hijas = [{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}]
    hamburguesa = _padre(logged_in_client, session, "Hamburguesa", salsa)

    creada = _post(logged_in_client, session, nombre="Perro", se_vende=False, fichas=hijas)
    editada = _put(logged_in_client, session, hamburguesa["id"], se_vende=False, fichas=hijas)

    for response in (creada, editada):
        assert response.status_code == 422
        assert response.json()["message"] == "Una ficha que lleva otras fichas siempre se vende"


# ---------- Eliminar una ficha con borrado logico (historia 7d) ----------


def test_a_deleted_sheet_cannot_be_sold_edited_or_added_as_a_child(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    _eliminar_ficha(logged_in_client, salsa["id"])
    headers = _csrf_headers(logged_in_client)
    cliente = logged_in_client.post(
        "/api/v1/third-parties",
        json={
            "tipo": "cliente",
            "nombre": "Ana",
            "documento": "123",
            "email": "ana@example.com",
            "telefono": "3001234567",
            "direccion": "Calle 1 # 2-3",
        },
        headers=headers,
    ).json()

    vendida = logged_in_client.post(
        "/api/v1/receipts",
        json={
            "tercero_id": cliente["id"],
            "lineas_fichas": [
                {"ficha_tecnica_id": salsa["id"], "cantidad": "1", "precio_unitario": salsa["precio_venta"]}
            ],
        },
        headers=headers,
    )
    editada = _put(logged_in_client, session, salsa["id"], servicios=[])
    como_hija = _post(
        logged_in_client,
        session,
        nombre="Hamburguesa",
        fichas=[{"ficha_hija_id": salsa["id"], "cantidad": "0.05"}],
    )
    otra_vez = _eliminar_ficha(logged_in_client, salsa["id"])

    # Para todo lo nuevo, una ficha eliminada no existe
    assert vendida.status_code == 404
    assert editada.status_code == 404
    assert como_hija.status_code == 422
    assert otra_vez.status_code == 404


def test_a_deleted_sheet_code_is_not_reused(logged_in_client, session):
    corte = _servicio(session)
    primera = _post(logged_in_client, session, servicios=[{"servicio_id": corte.id}]).json()
    _eliminar_ficha(logged_in_client, primera["id"])

    segunda = _post(
        logged_in_client, session, nombre="Barba", servicios=[{"servicio_id": corte.id}]
    ).json()

    assert primera["codigo"] == "F0001"
    assert segunda["codigo"] == "F0002"


def test_a_deleted_sheet_does_not_block_deleting_or_deactivating_its_supply(
    logged_in_client, session
):
    gel = _insumo(session, "Gel", 1000)
    tinte = _insumo(session, "Tinte", 1000)
    for insumo, nombre in ((gel, "Corte"), (tinte, "Color")):
        ficha = _post(
            logged_in_client,
            session,
            nombre=nombre,
            insumos=[{"item_id": insumo.id, "cantidad": "1", "unidad": "und"}],
        ).json()
        _eliminar_ficha(logged_in_client, ficha["id"])

    desactivado = _desactivar_item(logged_in_client, gel.id)
    eliminado = logged_in_client.delete(
        f"/api/v1/items/{tinte.id}", headers=_csrf_headers(logged_in_client)
    )

    assert desactivado.status_code == 200
    assert eliminado.status_code == 204


def test_a_deleted_parent_does_not_block_its_child(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    aderezo = _salsa(logged_in_client, session, nombre="Aderezo")
    hamburguesa = _padre(logged_in_client, session, "Hamburguesa", salsa)
    _eliminar_ficha(logged_in_client, hamburguesa["id"])

    desactivada = _desactivar_ficha(logged_in_client, salsa["id"])
    con_hija = _put(
        logged_in_client,
        session,
        salsa["id"],
        nombre="Salsa de la casa",
        fichas=[{"ficha_hija_id": aderezo["id"], "cantidad": "1"}],
    )
    _activar_ficha(logged_in_client, salsa["id"])
    eliminada = _eliminar_ficha(logged_in_client, salsa["id"])

    assert desactivada.status_code == 200
    # Ya no es hija de una ficha que se vea: puede llevar hijas propias
    assert con_hija.status_code == 200
    assert eliminada.status_code == 204


# ---------- Restaurar una ficha soft eliminada (historia 7j) ----------


def _restaurar_ficha(logged_in_client, sheet_id):
    return logged_in_client.post(
        f"{URL}/{sheet_id}/restore", headers=_csrf_headers(logged_in_client)
    )


def _corte_con(logged_in_client, session, insumos=(), fichas=(), nombre="Corte de pelo"):
    """Una ficha con los insumos (objetos Item) y las fichas hijas (dicts) dados, 1 de cada uno."""
    return _post(
        logged_in_client,
        session,
        nombre=nombre,
        insumos=[{"item_id": i.id, "cantidad": "1", "unidad": "und"} for i in insumos],
        fichas=[{"ficha_hija_id": f["id"], "cantidad": "1"} for f in fichas],
    ).json()


def test_list_deleted_sheets_returns_only_deleted_ones_of_current_company(
    logged_in_client, session
):
    gel = _insumo(session, "Gel", 1000)
    eliminada = _corte_con(logged_in_client, session, [gel])
    _corte_con(logged_in_client, session, [gel], nombre="Barba")
    _eliminar_ficha(logged_in_client, eliminada["id"])
    otra = Company(nombre="Otra empresa")
    session.add(otra)
    session.flush()
    impuesto = Tax(empresa_id=otra.id, nombre="Sin impuesto", porcentaje=0)
    session.add(impuesto)
    session.flush()
    session.add(
        TechnicalSheet(
            empresa_id=otra.id,
            codigo="F0001",
            nombre="Ajena eliminada",
            impuesto_id=impuesto.id,
            deleted_at=datetime.now(UTC),
        )
    )
    session.flush()

    response = logged_in_client.get(f"{URL}/deleted")

    assert response.status_code == 200
    assert [f["nombre"] for f in response.json()] == ["Corte de pelo"]


def test_restore_sheet_brings_it_back_with_its_code_lines_and_state(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    corte = _corte_con(logged_in_client, session, [gel])
    _desactivar_ficha(logged_in_client, corte["id"])
    _eliminar_ficha(logged_in_client, corte["id"])

    response = _restaurar_ficha(logged_in_client, corte["id"])

    assert response.status_code == 200
    restaurada = _ficha(logged_in_client, corte["id"])
    assert restaurada["codigo"] == corte["codigo"]
    assert restaurada["activo"] is False
    assert [i["nombre"] for i in restaurada["insumos"]] == ["Gel"]
    fila = session.exec(select(TechnicalSheet).where(TechnicalSheet.id == corte["id"])).one()
    session.refresh(fila)
    assert fila.deleted_at is None
    assert fila.deleted_by_id is None


def test_restore_a_sheet_that_is_not_deleted_returns_404(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    corte = _corte_con(logged_in_client, session, [gel])

    assert _restaurar_ficha(logged_in_client, corte["id"]).status_code == 404


def test_restore_rejects_a_sheet_that_carries_deleted_things(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    salsa = _salsa(logged_in_client, session)
    corte = _corte_con(logged_in_client, session, [gel], [salsa])
    _eliminar_ficha(logged_in_client, corte["id"])
    logged_in_client.delete(f"/api/v1/items/{gel.id}", headers=_csrf_headers(logged_in_client))
    _eliminar_ficha(logged_in_client, salsa["id"])

    response = _restaurar_ficha(logged_in_client, corte["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede restaurar Corte de pelo porque lleva cosas eliminadas: "
        "Gel, Salsa de la casa. Restauralas primero"
    )
    assert _ficha(logged_in_client, corte["id"]) is None


def test_restore_rejects_an_active_sheet_with_an_inactive_recipe(logged_in_client, session):
    gel = _insumo(session, "Gel", 1000)
    tinte = _insumo(session, "Tinte", 1000)
    activa = _corte_con(logged_in_client, session, [gel])
    inactiva = _corte_con(logged_in_client, session, [tinte], nombre="Color")
    _desactivar_ficha(logged_in_client, inactiva["id"])
    for ficha in (activa, inactiva):
        _eliminar_ficha(logged_in_client, ficha["id"])
    _desactivar_item(logged_in_client, gel.id)
    _desactivar_item(logged_in_client, tinte.id)

    rechazada = _restaurar_ficha(logged_in_client, activa["id"])
    restaurada = _restaurar_ficha(logged_in_client, inactiva["id"])

    assert rechazada.status_code == 422
    assert rechazada.json()["message"] == (
        "No se puede restaurar Corte de pelo porque lleva insumos o fichas inactivas: Gel"
    )
    # Una ficha inactiva puede llevar cosas inactivas: vuelve inactiva
    assert restaurada.status_code == 200


def test_restore_rejects_a_parent_whose_child_now_carries_sheets(logged_in_client, session):
    salsa = _salsa(logged_in_client, session)
    aderezo = _salsa(logged_in_client, session, nombre="Aderezo")
    hamburguesa = _padre(logged_in_client, session, "Hamburguesa", salsa)
    _eliminar_ficha(logged_in_client, hamburguesa["id"])
    _put(
        logged_in_client,
        session,
        salsa["id"],
        nombre="Salsa de la casa",
        fichas=[{"ficha_hija_id": aderezo["id"], "cantidad": "1"}],
    )

    response = _restaurar_ficha(logged_in_client, hamburguesa["id"])

    assert response.status_code == 422
    assert response.json()["message"] == (
        "No se puede restaurar Hamburguesa porque Salsa de la casa ya lleva otras fichas"
    )


def test_edit_sheet_without_se_vende_is_rejected_and_keeps_it(logged_in_client, session):
    # Code review: el «verdadero por defecto» es solo al crear; al editar la API no lo completa
    tomate = _insumo(session, "Tomate", 1000)
    lineas = [{"item_id": tomate.id, "cantidad": "1", "unidad": "und"}]
    salsa = _post(
        logged_in_client, session, nombre="Salsa de la casa", se_vende=False, insumos=lineas
    ).json()
    body = {
        "nombre": "Salsa renombrada",
        "impuesto_id": _sin_impuesto_id(session),
        "precio_venta": "0",
        "insumos": lineas,
    }

    response = logged_in_client.put(
        f"{URL}/{salsa['id']}", json=body, headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Falta el campo «se_vende»"
    assert _ficha(logged_in_client, salsa["id"])["se_vende"] is False
