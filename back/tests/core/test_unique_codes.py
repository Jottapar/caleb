"""La base frena un codigo `S` o `F` repetido en la empresa (decision del 2026-12-26). Se prueba
directo contra la base, sin pasar por el servicio: los genera Caleb con la empresa bloqueada, asi
que el servicio ya no los repite. Lo que se quiere ver es que, si algun dia lo hiciera, la base lo
rechaza. No se atrapa: un repetido aqui seria un error del codigo."""

from decimal import Decimal

import pytest
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError

from app.modules.companies.models import Company
from app.modules.services.models import Service
from app.modules.taxes.models import Tax
from app.modules.technical_sheets.models import TechnicalSheet


def _empresa(session) -> Company:
    empresa = Company(nombre="Panaderia Luna")
    session.add(empresa)
    session.flush()
    return empresa


def _ficha(session, empresa_id: int, codigo: str) -> TechnicalSheet:
    impuesto = Tax(empresa_id=empresa_id, nombre="Sin impuesto", porcentaje=Decimal(0))
    session.add(impuesto)
    session.flush()
    return TechnicalSheet(
        empresa_id=empresa_id, codigo=codigo, nombre=f"Ficha {codigo}", impuesto_id=impuesto.id
    )


def _rejected_by(session, nombre_del_unique: str) -> None:
    with pytest.raises(IntegrityError) as error:
        session.flush()
    assert isinstance(error.value.orig, UniqueViolation)
    assert error.value.orig.diag.constraint_name == nombre_del_unique


def test_service_code_repeated_in_the_company_is_rejected_by_the_database(session):
    empresa = _empresa(session)
    session.add(Service(empresa_id=empresa.id, codigo="S0001", nombre="Corte"))
    session.flush()

    session.add(Service(empresa_id=empresa.id, codigo="S0001", nombre="Barba"))

    _rejected_by(session, "uq_servicios_empresa_codigo")


def test_sheet_code_repeated_in_the_company_is_rejected_by_the_database(session):
    empresa = _empresa(session)
    session.add(_ficha(session, empresa.id, "F0001"))
    session.flush()

    session.add(_ficha(session, empresa.id, "F0001"))

    _rejected_by(session, "uq_fichas_tecnicas_empresa_codigo")


def test_two_companies_can_have_the_same_service_and_sheet_codes(session):
    for _ in range(2):
        empresa = _empresa(session)
        session.add(Service(empresa_id=empresa.id, codigo="S0001", nombre="Corte"))
        session.add(_ficha(session, empresa.id, "F0001"))
    session.flush()
