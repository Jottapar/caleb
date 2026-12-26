"""Toda operacion que escribe sobre una compra (abonar, editar, cancelar, eliminar) bloquea su fila
con SELECT ... FOR UPDATE antes de validar. Si una sola no bloqueara, dos peticiones a la vez
podrian validar contra datos viejos: una edicion que baja el total mientras entra un abono deja la
deuda negativa, y un abono que entra mientras se cancela queda activo en una compra anulada.
Cancelar o corregir bloquea, ademas, los productos que devuelve: si a la vez se vendieran, las
existencias quedarian en negativo.

Los tests no lanzan dos peticiones a la vez: cada test corre en una transaccion que nunca se
confirma, y otra conexion no veria la compra para chocar con ella. Lo que si se puede comprobar es
que Postgres recibe el bloqueo: se escucha el SQL que sale por la conexion del test."""

from contextlib import contextmanager
from datetime import timedelta

from sqlalchemy import event

from tests.modules.purchase_invoices.test_router import (
    URL,
    _cancel,
    _create_item,
    _create_proveedor,
    _csrf_headers,
    _line,
    _register,
    _today_in_colombia,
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


def _locks_the_purchase(enviadas: list[tuple[str, dict]]) -> bool:
    """True si alguna sentencia leyo la compra bloqueando su fila."""
    return any("FROM facturas_compra" in sql and "FOR UPDATE" in sql for sql, _ in enviadas)


def _locked_item_ids(enviadas: list[tuple[str, dict]]) -> set[int]:
    """Los ids de productos que se bloquearon en orden de id. Solo cuenta el bloqueo con
    ORDER BY: sin orden fijo, dos peticiones podrian trabarse esperando cada una a la otra."""
    return {
        valor
        for sql, parametros in enviadas
        if "FROM items" in sql and "ORDER BY items.id" in sql and "FOR UPDATE" in sql
        for valor in parametros.values()
    }


def _credit_purchase(logged_in_client, session) -> dict:
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    return _register(
        logged_in_client,
        proveedor_id,
        [_line(pan, cantidad="10", costo_unitario="1000")],
        condicion="credito",
        fecha_vencimiento=(_today_in_colombia() + timedelta(days=30)).isoformat(),
    )


def test_register_payment_locks_the_purchase(logged_in_client, session, connection):
    compra = _credit_purchase(logged_in_client, session)

    with _sql_sent(connection) as enviadas:
        response = logged_in_client.post(
            f"{URL}/{compra['id']}/payments",
            json={"monto": "1000", "medio": "Efectivo"},
            headers=_csrf_headers(logged_in_client),
        )

    assert response.status_code == 201
    assert _locks_the_purchase(enviadas)


def test_update_purchase_locks_the_purchase(logged_in_client, session, connection):
    compra = _credit_purchase(logged_in_client, session)

    with _sql_sent(connection) as enviadas:
        response = logged_in_client.patch(
            f"{URL}/{compra['id']}",
            json={"notas": "Llego tarde"},
            headers=_csrf_headers(logged_in_client),
        )

    assert response.status_code == 200
    assert _locks_the_purchase(enviadas)


def test_cancel_purchase_locks_the_purchase(logged_in_client, session, connection):
    compra = _credit_purchase(logged_in_client, session)

    with _sql_sent(connection) as enviadas:
        response = _cancel(logged_in_client, compra["id"])

    assert response.status_code == 200
    assert _locks_the_purchase(enviadas)


def test_delete_purchase_locks_the_purchase(logged_in_client, session, connection):
    compra = _credit_purchase(logged_in_client, session)
    _cancel(logged_in_client, compra["id"])

    with _sql_sent(connection) as enviadas:
        response = logged_in_client.delete(
            f"{URL}/{compra['id']}", headers=_csrf_headers(logged_in_client)
        )

    assert response.status_code == 204
    assert _locks_the_purchase(enviadas)


def test_cancel_purchase_locks_the_items_it_returns(logged_in_client, session, connection):
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")
    queso = _create_item(logged_in_client, session, nombre="Queso")
    compra = _register(
        logged_in_client,
        proveedor_id,
        [_line(queso, cantidad="2", costo_unitario="1500"), _line(pan, cantidad="10")],
    )

    with _sql_sent(connection) as enviadas:
        response = _cancel(logged_in_client, compra["id"])

    assert response.status_code == 200
    assert _locked_item_ids(enviadas) == {pan["id"], queso["id"]}


def test_update_lines_locks_the_items_it_returns(logged_in_client, session, connection):
    compra = _credit_purchase(logged_in_client, session)
    [linea] = compra["lineas"]

    with _sql_sent(connection) as enviadas:
        # De 10 panes a 6: se devuelven 4
        response = logged_in_client.patch(
            f"{URL}/{compra['id']}",
            json={
                "lineas": [
                    {"item_id": linea["item_id"], "cantidad": "6", "unidad": "und", "costo_unitario": "1000"}
                ]
            },
            headers=_csrf_headers(logged_in_client),
        )

    assert response.status_code == 200
    assert _locked_item_ids(enviadas) == {linea["item_id"]}


def test_purchase_without_number_locks_the_company_before_numbering(
    logged_in_client, session, connection
):
    # El FCC sale del mas alto mas uno: sin turno, dos compras sin numero a la vez saldrian las dos
    # con el mismo
    proveedor_id = _create_proveedor(logged_in_client)
    pan = _create_item(logged_in_client, session, nombre="Pan")

    with _sql_sent(connection) as enviadas:
        compra = _register(logged_in_client, proveedor_id, [_line(pan)], numero_documento="")

    assert compra["numero_documento"] == "FCC0001"
    assert any("FROM empresas" in sql and "FOR UPDATE" in sql for sql, _ in enviadas)
