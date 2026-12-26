"""Toda operacion que escribe sobre un recibo (abonar, cancelar, cambiar el vencimiento) bloquea su
fila con SELECT ... FOR UPDATE antes de validar. Si una sola no bloqueara, dos peticiones a la vez
podrian validar contra datos viejos: dos cancelaciones del mismo recibo pasarian las dos la
validacion de "emitido" y devolverian dos veces el inventario, y un abono que entra mientras se
cancela quedaria activo en un recibo anulado.

Los tests no lanzan dos peticiones a la vez: cada test corre en una transaccion que nunca se
confirma, y otra conexion no veria el recibo para chocar con el. Lo que si se puede comprobar es
que Postgres recibe el bloqueo: se escucha el SQL que sale por la conexion del test."""

from contextlib import contextmanager

from sqlalchemy import event

from app.core import dates
from tests.modules.receipts.test_router import (
    URL,
    _credit_receipt,
    _csrf_headers,
    _patch_due_date,
    _post_payment,
    _RelojA11pmEnBogota,
)


@contextmanager
def _sql_sent(connection):
    """Junta en una lista cada sentencia SQL que sale por la conexion mientras dura el `with`."""
    enviadas: list[str] = []

    def guardar(conn, cursor, statement, parameters, context, executemany):
        enviadas.append(statement)

    event.listen(connection, "before_cursor_execute", guardar)
    try:
        yield enviadas
    finally:
        event.remove(connection, "before_cursor_execute", guardar)


def _locks_the_receipt(enviadas: list[str]) -> bool:
    """True si alguna sentencia leyo el recibo bloqueando su fila."""
    return any("FROM recibos" in sql and "FOR UPDATE" in sql for sql in enviadas)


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
