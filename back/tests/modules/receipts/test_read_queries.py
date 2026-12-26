"""Las listas de recibos («Recibos» y «Cuentas por cobrar», historia 6) se leen con un numero fijo
de consultas, no unas cuantas por cada recibo (N+1): con uno o con tres recibos salen las mismas.
Es lo mismo que ya hace «Cuentas por pagar» en compras."""

from app.modules.banks.models import Bank
from tests.modules.receipts.test_locking import _sql_sent
from tests.modules.receipts.test_router import (
    THIRD_PARTIES_URL,
    THIRD_PARTY_DATA,
    URL,
    _create_item,
    _create_sheet,
    _csrf_headers,
    _gel,
    _post_payment,
    _post_receipt,
)

ACCOUNTS_RECEIVABLE_URL = f"{URL}/accounts-receivable"


def _products(logged_in_client, session) -> tuple[dict, dict, int]:
    """El pan, la ficha que gasta gel y el banco que comparten todos los recibos del test."""
    banco = Bank(nombre="Bancolombia")
    session.add(banco)
    session.commit()
    pan = _create_item(logged_in_client, session, cantidad_inicial="100")
    gel = _gel(logged_in_client, session, cantidad_inicial="100")
    ficha = _create_sheet(logged_in_client, session, [(gel, "0.5")])
    return pan, ficha, banco.id


def _credit_receipt_with_payment(logged_in_client, pan, ficha, banco_id, documento: str) -> None:
    """Un recibo a credito con una linea de producto, una de ficha y un abono, a un cliente nuevo
    con cuenta bancaria: asi cada recibo trae todo lo que la respuesta tiene que leer."""
    cliente_id = logged_in_client.post(
        THIRD_PARTIES_URL,
        json={
            "tipo": "cliente",
            "nombre": f"Cliente {documento}",
            **THIRD_PARTY_DATA,
            "documento": documento,
            "cuenta_bancaria": {
                "banco_id": banco_id,
                "tipo_cuenta": "ahorros",
                "numero_cuenta": f"000{documento}",
            },
        },
        headers=_csrf_headers(logged_in_client),
    ).json()["id"]
    recibo = _post_receipt(
        logged_in_client,
        cliente_id,
        condicion="credito",
        fecha_vencimiento="2026-12-01",
        lineas=[
            {
                "item_id": pan["id"],
                "unidad": pan["unidad_venta"],
                "cantidad": "1",
                "precio_unitario": pan["precio_venta"],
            }
        ],
        lineas_fichas=[
            {"ficha_tecnica_id": ficha["id"], "cantidad": "1", "precio_unitario": ficha["precio_venta"]}
        ],
    )
    assert recibo.status_code == 201, recibo.json()
    assert _post_payment(logged_in_client, recibo.json()["id"], monto="1000").status_code == 201


def _queries_with_one_and_three_receipts(
    logged_in_client, session, connection, url: str
) -> tuple[list, list, list[dict]]:
    """Las consultas que hace `url` con un recibo y con tres, y la respuesta con tres."""
    pan, ficha, banco_id = _products(logged_in_client, session)
    _credit_receipt_with_payment(logged_in_client, pan, ficha, banco_id, "1")
    # Sin esto la sesion ya tendria en memoria lo que se acaba de crear y no lo consultaria
    session.expire_all()
    with _sql_sent(connection) as con_uno:
        assert len(logged_in_client.get(url).json()) == 1

    _credit_receipt_with_payment(logged_in_client, pan, ficha, banco_id, "2")
    _credit_receipt_with_payment(logged_in_client, pan, ficha, banco_id, "3")
    session.expire_all()
    with _sql_sent(connection) as con_tres:
        recibos = logged_in_client.get(url).json()
    return con_uno, con_tres, recibos


def _assert_full_response(recibos: list[dict]) -> None:
    """Los tres recibos traen todo: cliente con cuenta, abono, y las dos clases de lineas."""
    assert len(recibos) == 3
    for recibo in recibos:
        assert recibo["cliente_cuenta"] is not None
        assert recibo["pagado"] == "1000.00"
        assert len(recibo["pagos"]) == 1
        assert len(recibo["lineas"]) == 1
        assert len(recibo["lineas_fichas"]) == 1


def test_accounts_receivable_reads_the_same_number_of_queries_with_more_receipts(
    logged_in_client, session, connection
):
    con_uno, con_tres, recibos = _queries_with_one_and_three_receipts(
        logged_in_client, session, connection, ACCOUNTS_RECEIVABLE_URL
    )

    _assert_full_response(recibos)
    assert len(con_tres) == len(con_uno)


def test_list_receipts_reads_the_same_number_of_queries_with_more_receipts(
    logged_in_client, session, connection
):
    con_uno, con_tres, recibos = _queries_with_one_and_three_receipts(
        logged_in_client, session, connection, URL
    )

    _assert_full_response(recibos)
    assert len(con_tres) == len(con_uno)
