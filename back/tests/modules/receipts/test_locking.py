"""Toda operacion que escribe sobre un recibo (abonar, cancelar, cambiar el vencimiento) bloquea su
fila con SELECT ... FOR UPDATE antes de validar, y vender bloquea ademas los productos que
descuenta. Si una sola no bloqueara, dos peticiones a la vez podrian validar contra datos viejos:
dos cancelaciones del mismo recibo pasarian las dos la validacion de "emitido" y devolverian dos
veces el inventario, un abono que entra mientras se cancela quedaria activo en un recibo anulado, y
dos ventas a la vez de la ultima unidad la venderian dos veces, dejando las existencias en negativo.

Los tests no lanzan dos peticiones a la vez: cada test corre en una transaccion que nunca se
confirma, y otra conexion no veria el recibo para chocar con el. Lo que si se puede comprobar es
que Postgres recibe el bloqueo: se escucha el SQL que sale por la conexion del test."""

from contextlib import contextmanager

from sqlalchemy import event

from app.core import dates
from tests.modules.receipts.test_router import (
    URL,
    _create_cliente,
    _create_item,
    _create_sheet,
    _credit_receipt,
    _csrf_headers,
    _gel,
    _patch_due_date,
    _post_payment,
    _post_receipt,
    _RelojA11pmEnBogota,
)


@contextmanager
def _sql_sent(connection):
    """Junta en una lista cada sentencia SQL que sale por la conexion mientras dura el `with`, con
    sus parametros: (sentencia, parametros)."""
    enviadas: list[tuple[str, dict]] = []

    def guardar(conn, cursor, statement, parameters, context, executemany):
        enviadas.append((statement, parameters))

    event.listen(connection, "before_cursor_execute", guardar)
    try:
        yield enviadas
    finally:
        event.remove(connection, "before_cursor_execute", guardar)


def _locks_the_receipt(enviadas: list[tuple[str, dict]]) -> bool:
    """True si alguna sentencia leyo el recibo bloqueando su fila."""
    return any("FROM recibos" in sql and "FOR UPDATE" in sql for sql, _ in enviadas)


def _locked_item_ids(enviadas: list[tuple[str, dict]]) -> set[int]:
    """Los ids de productos que se bloquearon en orden de id. Solo cuenta el bloqueo con
    ORDER BY: sin orden fijo, dos ventas podrian trabarse esperando cada una a la otra."""
    return {
        valor
        for sql, parametros in enviadas
        if "FROM items" in sql and "ORDER BY items.id" in sql and "FOR UPDATE" in sql
        for valor in parametros.values()
    }


def test_register_payment_locks_the_receipt(logged_in_client, session, connection):
    recibo = _credit_receipt(logged_in_client, session)

    with _sql_sent(connection) as enviadas:
        response = _post_payment(logged_in_client, recibo["id"], monto="1000")

    assert response.status_code == 201
    assert _locks_the_receipt(enviadas)


def test_cancel_receipt_locks_the_receipt(logged_in_client, session, connection):
    recibo = _credit_receipt(logged_in_client, session)

    with _sql_sent(connection) as enviadas:
        response = logged_in_client.post(
            f"{URL}/{recibo['id']}/cancel", headers=_csrf_headers(logged_in_client)
        )

    assert response.status_code == 200
    assert _locks_the_receipt(enviadas)


def test_change_due_date_locks_the_receipt(logged_in_client, session, connection, monkeypatch):
    # Hoy en Bogota es el 2026-12-10: el 24 es una fecha valida
    monkeypatch.setattr(dates, "datetime", _RelojA11pmEnBogota)
    recibo = _credit_receipt(logged_in_client, session)

    with _sql_sent(connection) as enviadas:
        response = _patch_due_date(logged_in_client, recibo["id"], fecha_vencimiento="2026-12-24")

    assert response.status_code == 200
    assert _locks_the_receipt(enviadas)


def test_create_receipt_locks_the_items_it_sells(logged_in_client, session, connection):
    cliente_id = _create_cliente(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    queso = _create_item(logged_in_client, session, nombre="Queso")

    with _sql_sent(connection) as enviadas:
        # El queso va primero: el bloqueo va por id, no en el orden en que llegan las lineas
        response = _post_receipt(
            logged_in_client,
            cliente_id,
            lineas=[
                {"item_id": item["id"], "unidad": item["unidad_venta"], "cantidad": "1", "precio_unitario": item["precio_venta"]}
                for item in (queso, pan)
            ],
        )

    assert response.status_code == 201
    assert _locked_item_ids(enviadas) == {pan["id"], queso["id"]}


def test_create_receipt_locks_the_supplies_of_its_sheets(logged_in_client, session, connection):
    cliente_id = _create_cliente(logged_in_client)
    gel = _gel(logged_in_client, session)
    ficha = _create_sheet(logged_in_client, session, [(gel, "0.5")])

    with _sql_sent(connection) as enviadas:
        response = _post_receipt(
            logged_in_client,
            cliente_id,
            lineas_fichas=[
                {"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": ficha["precio_venta"]}
            ],
        )

    assert response.status_code == 201
    assert _locked_item_ids(enviadas) == {gel["id"]}


def test_create_receipt_locks_the_company_before_numbering(logged_in_client, session, connection):
    # El numero sale de contar los recibos de la empresa: sin turno, dos ventas a la vez contarian
    # lo mismo y saldrian las dos con el mismo numero
    cliente_id = _create_cliente(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")

    with _sql_sent(connection) as enviadas:
        response = _post_receipt(
            logged_in_client,
            cliente_id,
            lineas=[
                {"item_id": pan["id"], "unidad": pan["unidad_venta"], "cantidad": "1", "precio_unitario": pan["precio_venta"]}
            ],
        )

    assert response.status_code == 201
    assert any("FROM empresas" in sql and "FOR UPDATE" in sql for sql, _ in enviadas)
