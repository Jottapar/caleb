"""La base frena un numero de recibo repetido en la empresa (decision del 2026-12-26). Se prueba
directo contra la base, sin pasar por el servicio: el servicio ya no repite el numero (bloquea la
empresa al numerar), y lo que se quiere ver es que, si algun dia lo repitiera, la base lo rechaza."""

from datetime import date

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError

from app.modules.companies.models import Company
from app.modules.receipts.models import Receipt
from app.modules.third_parties.models import ThirdParty


def _receipt_of_a_new_company(session, numero: str) -> Receipt:
    """Una empresa nueva con un cliente y un recibo con ese numero, ya en la base."""
    empresa = Company(nombre="Panaderia Luna")
    session.add(empresa)
    session.flush()
    cliente = ThirdParty(empresa_id=empresa.id, tipo="cliente", nombre="Cliente")
    session.add(cliente)
    session.flush()
    recibo = _receipt(empresa.id, cliente.id, numero)
    session.add(recibo)
    session.flush()
    return recibo


def _receipt(empresa_id: int, tercero_id: int, numero: str) -> Receipt:
    return Receipt(
        empresa_id=empresa_id,
        tercero_id=tercero_id,
        numero=numero,
        fecha=date(2026, 12, 26),
        fecha_vencimiento=date(2026, 12, 26),
        estado="emitido",
    )


def test_receipt_number_repeated_in_the_company_is_rejected_by_the_database(session):
    primero = _receipt_of_a_new_company(session, "R-0001")

    session.add(_receipt(primero.empresa_id, primero.tercero_id, "R-0001"))
    with pytest.raises(IntegrityError) as error:
        session.flush()

    assert isinstance(error.value.orig, UniqueViolation)
    assert error.value.orig.diag.constraint_name == "uq_recibos_empresa_numero"


def test_two_companies_can_have_the_same_receipt_number(session):
    _receipt_of_a_new_company(session, "R-0001")
    _receipt_of_a_new_company(session, "R-0001")
