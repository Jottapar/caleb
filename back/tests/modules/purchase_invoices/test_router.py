from datetime import datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlmodel import select

from app.core import dates
from app.modules.companies.models import Company
from app.modules.items import service as items_service
from app.modules.items.models import InventoryMovement
from app.modules.purchase_invoices import service as purchase_invoices_service
from app.modules.purchase_invoices.models import AccountPayablePayment, PurchaseInvoice
from app.modules.purchase_invoices.schemas import PurchaseInvoiceCreate, PurchaseInvoiceItemCreate
from app.modules.taxes.models import Tax
from app.modules.third_parties import service as third_parties_service
from app.modules.third_parties.schemas import ThirdPartyCreate
from tests.items_list import all_items

URL = "/api/v1/purchase-invoices"
ITEMS_URL = "/api/v1/items"
THIRD_PARTIES_URL = "/api/v1/third-parties"
# Los campos obligatorios de un tercero; cada test cambia solo tipo y nombre.
THIRD_PARTY_DATA = {
    "documento": "123",
    "email": "tercero@example.com",
    "telefono": "3001234567",
    "direccion": "Calle 1 # 2-3",
}


def _csrf_headers(logged_in_client):
    return {"X-CSRF-TOKEN": logged_in_client.cookies.get("csrf_access_token")}


def _today_in_colombia():
    return datetime.now(ZoneInfo("America/Bogota")).date()


def _sin_impuesto_id(session) -> int:
    empresa = session.exec(select(Company).where(Company.nombre == "Panadería Luna")).one()
    return (
        session.exec(select(Tax).where(Tax.nombre == "Sin impuesto", Tax.empresa_id == empresa.id))
        .one()
        .id
    )


def _create_proveedor(logged_in_client, nombre="Proveedor de prueba", documento="123") -> int:
    response = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={"tipo": "proveedor", "nombre": nombre, **THIRD_PARTY_DATA, "documento": documento},
        headers=_csrf_headers(logged_in_client),
    )
    return response.json()["id"]


def _create_item(logged_in_client, session, **overrides) -> dict:
    payload = {
        "nombre": "Pan",
        "contenido": "1",
        "impuesto_id": _sin_impuesto_id(session),
        "precio_venta": "5000",
        "costo": "2000",
        "sin_codigo_fabricante": "codigo_fabricante" not in overrides,
    }
    payload.update(overrides)
    payload.setdefault("unidad_inicial", payload.get("unidad", "und"))
    payload.setdefault("unidad_venta", payload.get("unidad", "und"))
    response = logged_in_client.post(ITEMS_URL, json=payload, headers=_csrf_headers(logged_in_client))
    return response.json()


def _purchase(proveedor_id, lineas, **overrides) -> dict:
    """El cuerpo de una compra de contado valida; cada test cambia solo lo que prueba."""
    payload = {
        "tercero_id": proveedor_id,
        "numero_documento": "FAC-100",
        "condicion": "contado",
        "impuestos_total": "0",
        "lineas": lineas,
    }
    payload.update(overrides)
    return payload


def _line(item, cantidad="1", unidad="und", costo_unitario="1000") -> dict:
    return {
        "item_id": item["id"],
        "cantidad": cantidad,
        "unidad": unidad,
        "costo_unitario": costo_unitario,
    }


def test_create_purchase_invoice_returns_201_with_today_date_and_totals(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    queso = _create_item(logged_in_client, session, nombre="Queso")

    response = logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id,
            [
                _line(pan, cantidad="3", costo_unitario="2000"),  # 6.000
                _line(queso, cantidad="2", costo_unitario="1500.50"),  # 3.001
            ],
            impuestos_total="1710.19",
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201
    body = response.json()
    assert body["numero_documento"] == "FAC-100"
    assert body["estado"] == "emitido"
    assert body["fecha"] == _today_in_colombia().isoformat()
    assert Decimal(body["subtotal"]) == Decimal("9001.00")
    assert Decimal(body["impuestos_total"]) == Decimal("1710.19")
    assert Decimal(body["total"]) == Decimal("10711.19")


def _stock(logged_in_client, nombre) -> Decimal:
    existencias = {
        producto["nombre"]: producto["existencias"]
        for producto in all_items(logged_in_client)
    }
    return Decimal(existencias[nombre])


def test_create_purchase_invoice_increases_stock_by_measure(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    # Se compra por kilo: la linea va en kg
    harina = _create_item(
        logged_in_client, session, nombre="Harina", unidad="kg", contenido="1", costo="3000"
    )

    logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(harina, cantidad="50", unidad="kg", costo_unitario="3000")]),
        headers=_csrf_headers(logged_in_client),
    )

    assert _stock(logged_in_client, "Harina") == Decimal("50")


def test_create_purchase_invoice_increases_stock_by_presentations(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    shampoo = _create_item(
        logged_in_client, session, nombre="Shampoo 250 ml", unidad="ml", contenido="250", costo="19000"
    )

    logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id, [_line(shampoo, cantidad="12", unidad="presentacion", costo_unitario="19000")]
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert _stock(logged_in_client, "Shampoo 250 ml") == Decimal("3000")


def _movement_cost(session, item) -> Decimal:
    # El costo del movimiento no sale por la API: se lee de la tabla (acordado en la lista de tests)
    movimiento = session.exec(
        select(InventoryMovement).where(
            InventoryMovement.item_id == item["id"], InventoryMovement.origen == "compra"
        )
    ).one()
    session.refresh(movimiento)
    return movimiento.costo_unitario


def test_create_purchase_invoice_records_inventory_cost_per_product_unit(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    azucar = _create_item(logged_in_client, session, nombre="Azucar", unidad="g", contenido="1000")
    shampoo = _create_item(
        logged_in_client, session, nombre="Shampoo 250 ml", unidad="ml", contenido="250"
    )

    logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id,
            [
                # 1 bolsa = 1.000 g: $15.554 / 1.000 = $15,554 el gramo
                _line(azucar, cantidad="2", unidad="presentacion", costo_unitario="15554"),
                # 1 presentacion = 250 ml: $19.050 / 250 = $76,2 el ml
                _line(shampoo, cantidad="12", unidad="presentacion", costo_unitario="19050"),
            ],
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert _movement_cost(session, azucar) == Decimal("15.5540")
    assert _movement_cost(session, shampoo) == Decimal("76.2000")


def _cost(logged_in_client, nombre) -> Decimal:
    costos = {
        producto["nombre"]: producto["costo"] for producto in all_items(logged_in_client)
    }
    return Decimal(costos[nombre])


def test_purchase_sets_product_cost_to_line_cost(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    shampoo = _create_item(
        logged_in_client,
        session,
        nombre="Shampoo",
        unidad="ml",
        contenido="250",
        presentacion="botella",
        costo="19000",
    )

    logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id, [_line(shampoo, cantidad="12", unidad="presentacion", costo_unitario="21000")]
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert _cost(logged_in_client, "Shampoo") == Decimal("21000")


def test_purchase_with_two_lines_of_same_product_keeps_last_line_cost(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    shampoo = _create_item(
        logged_in_client,
        session,
        nombre="Shampoo",
        unidad="ml",
        contenido="250",
        presentacion="botella",
        costo="19000",
    )

    logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id,
            [
                _line(shampoo, cantidad="12", unidad="presentacion", costo_unitario="22000"),
                _line(shampoo, cantidad="6", unidad="presentacion", costo_unitario="21000"),
            ],
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert _cost(logged_in_client, "Shampoo") == Decimal("21000")


def test_create_purchase_invoice_generates_fcc_consecutive_when_number_is_empty(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    primera = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], numero_documento=""),
        headers=_csrf_headers(logged_in_client),
    )
    segunda = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], numero_documento=""),
        headers=_csrf_headers(logged_in_client),
    )

    assert primera.json()["numero_documento"] == "FCC0001"
    assert segunda.json()["numero_documento"] == "FCC0002"


def test_fcc_consecutive_continues_after_highest_existing_fcc(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    # Alguien escribio a mano un FCC mas alto que el siguiente consecutivo
    logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], numero_documento="FCC0005"),
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], numero_documento=""),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.json()["numero_documento"] == "FCC0006"


def test_create_purchase_invoice_saves_notes(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], notas="Llego una caja golpeada"),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.json()["notas"] == "Llego una caja golpeada"


def test_same_number_is_allowed_for_a_different_supplier(logged_in_client, session):
    proveedor_a = _create_proveedor(logged_in_client, nombre="Proveedor A")
    proveedor_b = _create_proveedor(logged_in_client, nombre="Proveedor B", documento="456")
    pan = _create_item(logged_in_client, session)
    logged_in_client.post(
        URL,
        json=_purchase(proveedor_a, [_line(pan)], numero_documento="FAC-1"),
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_b, [_line(pan)], numero_documento="FAC-1"),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 201


def _payments(session, invoice_id) -> list[AccountPayablePayment]:
    # Los pagos a proveedores todavia no salen por la API (historia 9): se leen de la tabla
    return session.exec(
        select(AccountPayablePayment).where(AccountPayablePayment.factura_compra_id == invoice_id)
    ).all()


def test_create_contado_purchase_invoice_registers_full_payment_and_due_date_is_today(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id,
            [_line(pan, cantidad="2", costo_unitario="1000")],
            condicion="contado",
            impuestos_total="380",
        ),
        headers=_csrf_headers(logged_in_client),
    )

    body = response.json()
    assert body["fecha_vencimiento"] == _today_in_colombia().isoformat()
    pagos = _payments(session, body["id"])
    assert len(pagos) == 1
    assert pagos[0].monto == Decimal("2380.00")
    assert pagos[0].fecha == _today_in_colombia()


def test_create_credit_purchase_invoice_keeps_due_date_and_has_no_payment(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    vencimiento = (_today_in_colombia() + timedelta(days=30)).isoformat()

    response = logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id, [_line(pan)], condicion="credito", fecha_vencimiento=vencimiento
        ),
        headers=_csrf_headers(logged_in_client),
    )

    body = response.json()
    assert body["condicion"] == "credito"
    assert body["fecha_vencimiento"] == vencimiento
    assert _payments(session, body["id"]) == []


def _assert_rejected(session, response, status_code, message):
    """La compra rechazada responde el error en espanol y no deja ninguna factura guardada."""
    assert response.status_code == status_code
    assert response.json()["message"] == message
    assert session.exec(select(PurchaseInvoice)).all() == []


def test_rejects_empty_lines(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)

    response = logged_in_client.post(
        URL, json=_purchase(proveedor_id, []), headers=_csrf_headers(logged_in_client)
    )

    _assert_rejected(session, response, 422, "La compra debe tener al menos una linea")


@pytest.mark.parametrize(
    ("producto", "unidad", "message"),
    [
        # Por empaque: la linea va en botellas, no en ml
        (
            {"nombre": "Shampoo", "unidad": "ml", "contenido": "250", "presentacion": "botella"},
            "ml",
            "Shampoo se compra por botella; la linea no puede ir en «ml»",
        ),
        # Por medida: la harina por kilo va en kg, aunque la factura diga gramos
        (
            {"nombre": "Harina", "unidad": "kg", "contenido": "1"},
            "g",
            "Harina se compra por kg; la linea no puede ir en «g»",
        ),
        # Un producto de antes, por empaque pero sin nombre de empaque
        (
            {"nombre": "Aceite", "unidad": "ml", "contenido": "1000"},
            "l",
            "Aceite se compra por presentacion; la linea no puede ir en «l»",
        ),
    ],
)
def test_rejects_line_not_in_how_the_product_is_bought(
    logged_in_client, session, producto, unidad, message
):
    proveedor_id = _create_proveedor(logged_in_client)
    item = _create_item(logged_in_client, session, **producto)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(item, cantidad="2", unidad=unidad)]),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(session, response, 422, message)
    assert _stock(logged_in_client, producto["nombre"]) == Decimal("0")


@pytest.mark.parametrize("cantidad", ["0", "-1"])
def test_rejects_zero_or_negative_quantity(logged_in_client, session, cantidad):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan, cantidad=cantidad)]),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(session, response, 422, "La cantidad de cada linea debe ser mayor a cero")


@pytest.mark.parametrize("costo", ["0", "-500"])
def test_rejects_zero_or_negative_cost(logged_in_client, session, costo):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan, costo_unitario=costo)]),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(session, response, 422, "El costo de cada linea debe ser mayor a cero")


def test_rejects_negative_tax(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], impuestos_total="-1"),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(session, response, 422, "El impuesto de la compra no puede ser negativo")


def test_credit_requires_due_date(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], condicion="credito"),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(
        session, response, 422, "La fecha de vencimiento es obligatoria en una compra a credito"
    )


def test_rejects_due_date_before_purchase_date(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    ayer = (_today_in_colombia() - timedelta(days=1)).isoformat()

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], condicion="credito", fecha_vencimiento=ayer),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(
        session,
        response,
        422,
        "La fecha de vencimiento no puede ser anterior a la fecha de la compra",
    )


def test_rejects_number_already_registered_with_same_supplier(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], numero_documento="FAC-12"),
        headers=_csrf_headers(logged_in_client),
    )
    # Se compara sin los espacios de los extremos y sin distinguir mayusculas (acordado en /pair)
    stock_antes = _stock(logged_in_client, "Pan")

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], numero_documento=" fac-12 "),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya registraste la factura fac-12 de este proveedor"
    assert len(session.exec(select(PurchaseInvoice)).all()) == 1
    assert _stock(logged_in_client, "Pan") == stock_antes


def _other_company(session) -> Company:
    otra_empresa = Company(nombre="Otra Empresa")
    session.add(otra_empresa)
    session.flush()
    return otra_empresa


def _inactive_supplier(logged_in_client, session) -> int:
    proveedor_id = _create_proveedor(logged_in_client)
    logged_in_client.patch(
        f"{THIRD_PARTIES_URL}/{proveedor_id}",
        json={"activo": False},
        headers=_csrf_headers(logged_in_client),
    )
    return proveedor_id


def _deleted_supplier(logged_in_client, session) -> int:
    proveedor_id = _create_proveedor(logged_in_client)
    logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{proveedor_id}", headers=_csrf_headers(logged_in_client)
    )
    return proveedor_id


def _other_company_supplier(logged_in_client, session) -> int:
    return third_parties_service.create_third_party(
        session,
        _other_company(session).id,
        ThirdPartyCreate(tipo="proveedor", nombre="Proveedor Ajeno", **THIRD_PARTY_DATA),
    ).id


def _client(logged_in_client, session) -> int:
    return logged_in_client.post(
        THIRD_PARTIES_URL,
        json={"tipo": "cliente", "nombre": "Cliente", **THIRD_PARTY_DATA, "documento": "789"},
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]


def _creditor(logged_in_client, session) -> int:
    # Historia 2m: a un acreedor se le paga un gasto, nunca una compra.
    return logged_in_client.post(
        THIRD_PARTIES_URL,
        json={"tipo": "acreedor", "nombre": "Acreedor", **THIRD_PARTY_DATA, "documento": "790"},
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]


@pytest.mark.parametrize(
    ("crear_tercero", "status_code", "message"),
    [
        (_inactive_supplier, 422, "El proveedor Proveedor de prueba esta inactivo"),
        (_deleted_supplier, 404, "Proveedor con id {id} no encontrado"),
        (_other_company_supplier, 404, "Proveedor con id {id} no encontrado"),
        (_client, 422, "El tercero de la compra debe ser un proveedor"),
        (_creditor, 422, "El tercero de la compra debe ser un proveedor"),
    ],
    ids=["inactivo", "eliminado", "de_otra_empresa", "cliente", "acreedor"],
)
def test_rejects_supplier_inactive_deleted_other_company_client_or_creditor(
    logged_in_client, session, crear_tercero, status_code, message
):
    pan = _create_item(logged_in_client, session)
    tercero_id = crear_tercero(logged_in_client, session)

    response = logged_in_client.post(
        URL, json=_purchase(tercero_id, [_line(pan)]), headers=_csrf_headers(logged_in_client)
    )

    _assert_rejected(session, response, status_code, message.format(id=tercero_id))


def _inactive_item(logged_in_client, session) -> int:
    pan = _create_item(logged_in_client, session)
    logged_in_client.patch(
        f"{ITEMS_URL}/{pan['id']}", json={"activo": False}, headers=_csrf_headers(logged_in_client)
    )
    return pan["id"]


def _deleted_item(logged_in_client, session) -> int:
    pan = _create_item(logged_in_client, session)
    logged_in_client.delete(f"{ITEMS_URL}/{pan['id']}", headers=_csrf_headers(logged_in_client))
    return pan["id"]


def _other_company_item(logged_in_client, session) -> int:
    otra_empresa = _other_company(session)
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    return items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    ).id


@pytest.mark.parametrize(
    ("crear_item", "status_code", "message"),
    [
        (_inactive_item, 422, "El producto Pan esta inactivo"),
        (_deleted_item, 404, "Producto con id {id} no encontrado"),
        (_other_company_item, 404, "Producto con id {id} no encontrado"),
    ],
    ids=["inactivo", "eliminado", "de_otra_empresa"],
)
def test_rejects_item_inactive_deleted_or_other_company(
    logged_in_client, session, crear_item, status_code, message
):
    proveedor_id = _create_proveedor(logged_in_client)
    item_id = crear_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line({"id": item_id})]),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(session, response, status_code, message.format(id=item_id))


def test_rejected_purchase_invoice_moves_no_stock(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    harina = _create_item(logged_in_client, session, nombre="Harina", unidad="g", contenido="1000")

    response = logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id,
            # La primera linea es valida; la segunda no (harina en litros)
            [_line(pan, cantidad="10"), _line(harina, unidad="l")],
        ),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert _stock(logged_in_client, "Pan") == Decimal("0")
    assert session.exec(select(PurchaseInvoice)).all() == []


def test_create_purchase_invoice_requires_authentication(client):
    response = client.post(URL, json={})

    assert response.status_code == 401


def test_rejects_invalid_condition(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], condicion="efectivo"),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(session, response, 422, "Condicion invalida: efectivo")


@pytest.mark.parametrize(
    ("campo", "valor", "message"),
    [
        ("numero_documento", "1" * 31, "El numero de factura no puede tener mas de 30 caracteres"),
        ("notas", "a" * 256, "Las notas no pueden tener mas de 255 caracteres"),
    ],
    ids=["numero_de_factura", "notas"],
)
def test_rejects_texts_longer_than_their_column(logged_in_client, session, campo, valor, message):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], **{campo: valor}),
        headers=_csrf_headers(logged_in_client),
    )

    _assert_rejected(session, response, 422, message)


# ---------- Listar las compras (historia 8b) ----------


def test_list_purchase_invoices_returns_number_date_supplier_condition_and_total(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client, nombre="Distribuidora Uno")
    pan = _create_item(logged_in_client, session)
    logged_in_client.post(
        URL,
        json=_purchase(
            proveedor_id,
            [_line(pan, cantidad="2", costo_unitario="1000")],
            numero_documento="FAC-7",
            impuestos_total="380",
        ),
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.get(URL)

    assert response.status_code == 200
    [compra] = response.json()
    assert compra["numero_documento"] == "FAC-7"
    assert compra["fecha"] == _today_in_colombia().isoformat()
    assert compra["proveedor_nombre"] == "Distribuidora Uno"
    assert compra["condicion"] == "contado"
    assert Decimal(compra["total"]) == Decimal("2380.00")


def _clock_at(dia: str):
    """Un reloj quieto al mediodia de ese dia en Bogota, para registrar compras en dias distintos."""

    class _Reloj(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.fromisoformat(f"{dia}T12:00:00-05:00").astimezone(tz)

    return _Reloj


def test_list_purchase_invoices_newest_first(logged_in_client, session, monkeypatch):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    for dia, numero in [("2026-12-01", "FAC-A"), ("2026-12-05", "FAC-B"), ("2026-12-05", "FAC-C")]:
        monkeypatch.setattr(dates, "datetime", _clock_at(dia))
        logged_in_client.post(
            URL,
            json=_purchase(proveedor_id, [_line(pan)], numero_documento=numero),
            headers=_csrf_headers(logged_in_client),
        )

    response = logged_in_client.get(URL)

    # La del 5 registrada de ultima, la otra del 5 y despues la del 1
    assert [compra["numero_documento"] for compra in response.json()] == ["FAC-C", "FAC-B", "FAC-A"]


def test_list_purchase_invoices_returns_only_current_company(logged_in_client, session):
    otra_empresa = _other_company(session)
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_proveedor = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="proveedor", nombre="Proveedor Ajeno", **THIRD_PARTY_DATA),
    )
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    purchase_invoices_service.create_purchase_invoice(
        session,
        otra_empresa.id,
        PurchaseInvoiceCreate(
            tercero_id=ajeno_proveedor.id,
            numero_documento="AJENA-1",
            condicion="contado",
            impuestos_total=Decimal(0),
            lineas=[
                PurchaseInvoiceItemCreate(
                    item_id=ajeno_item.id, cantidad=Decimal(1), unidad="und", costo_unitario=Decimal(1000)
                )
            ],
        ),
    )
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], numero_documento="PROPIA-1"),
        headers=_csrf_headers(logged_in_client),
    )

    response = logged_in_client.get(URL)

    assert [compra["numero_documento"] for compra in response.json()] == ["PROPIA-1"]


def test_list_purchase_invoices_keeps_deleted_supplier_name(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client, nombre="Proveedor Viejo")
    pan = _create_item(logged_in_client, session)
    logged_in_client.post(
        URL, json=_purchase(proveedor_id, [_line(pan)]), headers=_csrf_headers(logged_in_client)
    )
    eliminado = logged_in_client.delete(
        f"{THIRD_PARTIES_URL}/{proveedor_id}", headers=_csrf_headers(logged_in_client)
    )
    assert eliminado.status_code == 204

    response = logged_in_client.get(URL)

    assert [compra["proveedor_nombre"] for compra in response.json()] == ["Proveedor Viejo"]


def test_restored_supplier_can_be_used_in_a_new_purchase(logged_in_client, session):
    # Historia 2g: eliminado no se puede usar; restaurado vuelve a estar disponible
    proveedor_id = _deleted_supplier(logged_in_client, session)
    pan = _create_item(logged_in_client, session)
    rechazada = logged_in_client.post(
        URL, json=_purchase(proveedor_id, [_line(pan)]), headers=_csrf_headers(logged_in_client)
    )
    assert rechazada.status_code == 404

    restaurado = logged_in_client.post(
        f"{THIRD_PARTIES_URL}/{proveedor_id}/restore", headers=_csrf_headers(logged_in_client)
    )
    assert restaurado.status_code == 200

    response = logged_in_client.post(
        URL, json=_purchase(proveedor_id, [_line(pan)]), headers=_csrf_headers(logged_in_client)
    )

    assert response.status_code == 201
    assert response.json()["tercero_id"] == proveedor_id


def test_list_purchase_invoices_requires_authentication(client):
    response = client.get(URL)

    assert response.status_code == 401


# ---------- Ver el detalle de una compra (historia 8i) ----------


def test_list_purchase_invoices_keeps_item_name_and_cost_copied_at_purchase(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan", costo="2000")
    logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan, cantidad="3", costo_unitario="1500")]),
        headers=_csrf_headers(logged_in_client),
    )
    editado = logged_in_client.patch(
        f"{ITEMS_URL}/{pan['id']}",
        json={"nombre": "Pan integral", "costo": "9999"},
        headers=_csrf_headers(logged_in_client),
    )
    assert editado.status_code == 200

    [compra] = logged_in_client.get(URL).json()

    [linea] = compra["lineas"]
    assert linea["descripcion"] == "Pan"
    assert Decimal(linea["costo_unitario"]) == Decimal("1500")


# ---------- Cancelar una compra (historia 8k) ----------


def _register(logged_in_client, proveedor_id, lineas, **overrides) -> dict:
    response = logged_in_client.post(
        URL, json=_purchase(proveedor_id, lineas, **overrides), headers=_csrf_headers(logged_in_client)
    )
    assert response.status_code == 201
    return response.json()


def _cancel(logged_in_client, invoice_id):
    return logged_in_client.post(
        f"{URL}/{invoice_id}/cancel", headers=_csrf_headers(logged_in_client)
    )


def test_cancel_purchase_invoice_marks_it_cancelled_and_keeps_it_in_the_list(
    logged_in_client, session
):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, proveedor_id, [_line(pan)])

    response = _cancel(logged_in_client, compra["id"])

    assert response.status_code == 200
    assert response.json()["estado"] == "anulado"
    assert [(c["id"], c["estado"]) for c in logged_in_client.get(URL).json()] == [
        (compra["id"], "anulado")
    ]


def test_cancel_purchase_invoice_reverts_stock(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    harina = _create_item(logged_in_client, session, nombre="Harina", unidad="g", contenido="1000")
    shampoo = _create_item(
        logged_in_client, session, nombre="Shampoo 250 ml", unidad="ml", contenido="250"
    )
    compra = _register(
        logged_in_client,
        proveedor_id,
        [
            _line(harina, cantidad="50", unidad="presentacion"),  # 50 x 1.000 g
            _line(shampoo, cantidad="12", unidad="presentacion"),
        ],
    )
    assert _stock(logged_in_client, "Harina") == Decimal("50000")

    _cancel(logged_in_client, compra["id"])

    assert _stock(logged_in_client, "Harina") == Decimal("0")
    assert _stock(logged_in_client, "Shampoo 250 ml") == Decimal("0")


def test_cancel_contado_purchase_invoice_cancels_its_payment(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, proveedor_id, [_line(pan)], condicion="contado")
    [pago] = _payments(session, compra["id"])
    assert pago.estado == "activo"

    _cancel(logged_in_client, compra["id"])

    # El pago no se borra: queda anulado y deja de contar
    [pago] = _payments(session, compra["id"])
    session.refresh(pago)
    assert pago.estado == "anulado"


def _create_cliente(logged_in_client) -> int:
    return logged_in_client.post(
        THIRD_PARTIES_URL,
        json={"tipo": "cliente", "nombre": "Cliente", **THIRD_PARTY_DATA, "documento": "999"},
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]


def _sell(logged_in_client, cliente_id, item, cantidad):
    """Vende con un recibo de contado: gasta existencias de lo que entro con la compra."""
    response = logged_in_client.post(
        "/api/v1/receipts",
        json={
            "tercero_id": cliente_id,
            "condicion": "contado",
            "lineas": [{"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": cantidad, "precio_unitario": "5000"}],
        },
        headers=_csrf_headers(logged_in_client),
    )
    assert response.status_code == 201


def test_cancel_rejects_when_stock_was_already_used(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    queso = _create_item(logged_in_client, session, nombre="Queso")
    pan = _create_item(logged_in_client, session, nombre="Pan")
    leche = _create_item(logged_in_client, session, nombre="Leche")
    compra = _register(
        logged_in_client,
        proveedor_id,
        [_line(queso, cantidad="10"), _line(pan, cantidad="50"), _line(leche, cantidad="5")],
    )
    # Se vendio parte del pan y del queso: ya no alcanza para devolver lo que entro
    cliente_id = _create_cliente(logged_in_client)
    _sell(logged_in_client, cliente_id, pan, "30")
    _sell(logged_in_client, cliente_id, queso, "1")

    response = _cancel(logged_in_client, compra["id"])

    assert response.status_code == 422
    assert (
        response.json()["message"]
        == "No se puede cancelar la compra: ya se usaron existencias de Pan, Queso"
    )
    # Nada cambio: la compra sigue activa, las existencias igual y el pago activo
    assert [c["estado"] for c in logged_in_client.get(URL).json()] == ["emitido"]
    assert _stock(logged_in_client, "Pan") == Decimal("20")
    assert _stock(logged_in_client, "Leche") == Decimal("5")
    [pago] = _payments(session, compra["id"])
    session.refresh(pago)
    assert pago.estado == "activo"


def test_cancel_rejects_already_cancelled_purchase_invoice(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, proveedor_id, [_line(pan, cantidad="5")])
    _cancel(logged_in_client, compra["id"])

    response = _cancel(logged_in_client, compra["id"])

    assert response.status_code == 422
    assert response.json()["message"] == "Solo se puede cancelar una compra activa"
    # No se devolvio dos veces lo que entro
    assert _stock(logged_in_client, "Pan") == Decimal("0")


def test_cancel_purchase_invoice_from_other_company_returns_404(logged_in_client, session):
    otra_empresa = _other_company(session)
    otro_impuesto = Tax(empresa_id=otra_empresa.id, nombre="Sin impuesto", porcentaje=0)
    session.add(otro_impuesto)
    session.flush()
    ajeno_proveedor = third_parties_service.create_third_party(
        session,
        otra_empresa.id,
        ThirdPartyCreate(tipo="proveedor", nombre="Proveedor Ajeno", **THIRD_PARTY_DATA),
    )
    ajeno_item = items_service.create_item(
        session,
        empresa_id=otra_empresa.id,
        nombre="Item Ajeno",
        impuesto_id=otro_impuesto.id,
        contenido=Decimal(1),
        unidad_inicial="und",
        unidad_venta="und",
        sin_codigo_fabricante=True,
    )
    ajena = purchase_invoices_service.create_purchase_invoice(
        session,
        otra_empresa.id,
        PurchaseInvoiceCreate(
            tercero_id=ajeno_proveedor.id,
            numero_documento="AJENA-1",
            condicion="contado",
            impuestos_total=Decimal(0),
            lineas=[
                PurchaseInvoiceItemCreate(
                    item_id=ajeno_item.id, cantidad=Decimal(1), unidad="und", costo_unitario=Decimal(1000)
                )
            ],
        ),
    )

    response = _cancel(logged_in_client, ajena.id)

    assert response.status_code == 404
    session.refresh(session.get(PurchaseInvoice, ajena.id))
    assert session.get(PurchaseInvoice, ajena.id).estado == "emitido"


def test_cancel_purchase_invoice_requires_authentication(client):
    response = client.post(f"{URL}/1/cancel")

    assert response.status_code == 401


def test_cancelled_purchase_invoice_number_stays_taken(logged_in_client, session):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session)
    compra = _register(logged_in_client, proveedor_id, [_line(pan)], numero_documento="FAC-12")
    _cancel(logged_in_client, compra["id"])

    response = logged_in_client.post(
        URL,
        json=_purchase(proveedor_id, [_line(pan)], numero_documento="FAC-12"),
        headers=_csrf_headers(logged_in_client),
    )

    assert response.status_code == 422
    assert response.json()["message"] == "Ya registraste la factura FAC-12 de este proveedor"
