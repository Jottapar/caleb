import importlib.util
from decimal import Decimal
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlmodel import select

from app.core.codes import next_code
from app.core.mixins import utc_now
from app.modules.companies.models import Company
from app.modules.items.models import Item
from app.modules.services.models import Service
from app.modules.taxes.models import Tax
from app.modules.technical_sheets.models import TechnicalSheet

# La migracion de la historia 3u. Se busca por su nombre porque el id lo genero Alembic.
VERSIONS = Path(__file__).resolve().parents[2] / "alembic" / "versions"
MIGRATION = next(VERSIONS.glob("*_remove_dash_from_generated_codes.py"))


def _run_migration(session, step: str = "upgrade") -> None:
    """Ejecuta el upgrade (o el downgrade) de la migracion sobre la conexion de la prueba.

    Las pruebas crean las tablas desde los modelos, no con Alembic. Por eso se carga el archivo
    de la migracion y se ejecuta su funcion, en la misma transaccion que se revierte al final.
    """
    session.flush()
    spec = importlib.util.spec_from_file_location("remove_dash_migration", MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    context = MigrationContext.configure(session.connection())
    with Operations.context(context):
        getattr(migration, step)()
    # Lo que ya estaba cargado en la sesion se vuelve a leer de la base
    session.expire_all()


def _empresa(session, nombre: str = "Panadería Luna") -> Company:
    empresa = Company(nombre=nombre)
    session.add(empresa)
    session.flush()
    impuesto = Tax(empresa_id=empresa.id, nombre="Sin impuesto", porcentaje=Decimal(0))
    session.add(impuesto)
    session.flush()
    return empresa


def _impuesto_id(session, empresa_id: int) -> int:
    return session.exec(select(Tax.id).where(Tax.empresa_id == empresa_id)).one()


def _producto(session, empresa_id: int, codigo: str, eliminado: bool = False) -> Item:
    producto = Item(
        empresa_id=empresa_id,
        codigo=codigo,
        nombre=f"Producto {codigo}",
        unidad_venta="und",
        impuesto_id=_impuesto_id(session, empresa_id),
        deleted_at=utc_now() if eliminado else None,
    )
    session.add(producto)
    session.flush()
    return producto


def _servicio(session, empresa_id: int, codigo: str) -> Service:
    servicio = Service(empresa_id=empresa_id, codigo=codigo, nombre=f"Servicio {codigo}")
    session.add(servicio)
    session.flush()
    return servicio


def _ficha(session, empresa_id: int, codigo: str, eliminada: bool = False) -> TechnicalSheet:
    ficha = TechnicalSheet(
        empresa_id=empresa_id,
        codigo=codigo,
        nombre=f"Ficha {codigo}",
        impuesto_id=_impuesto_id(session, empresa_id),
        deleted_at=utc_now() if eliminada else None,
    )
    session.add(ficha)
    session.flush()
    return ficha


def test_renames_generated_codes_of_items_services_and_sheets_including_deleted_ones(session):
    empresa = _empresa(session)
    activo = _producto(session, empresa.id, "P-0007")
    eliminado = _producto(session, empresa.id, "P-0003", eliminado=True)
    servicio = _servicio(session, empresa.id, "S-0002")
    ficha = _ficha(session, empresa.id, "F-0004")
    ficha_eliminada = _ficha(session, empresa.id, "F-0005", eliminada=True)

    _run_migration(session)

    assert session.get(Item, activo.id).codigo == "P0007"
    assert session.get(Item, eliminado.id).codigo == "P0003"
    assert session.get(Service, servicio.id).codigo == "S0002"
    assert session.get(TechnicalSheet, ficha.id).codigo == "F0004"
    assert session.get(TechnicalSheet, ficha_eliminada.id).codigo == "F0005"
    # El siguiente producto nuevo sigue la serie
    assert next_code(session, Item, empresa.id, "P") == "P0008"


def test_does_not_touch_codes_written_by_hand(session):
    empresa = _empresa(session)
    harina = _producto(session, empresa.id, "HAR-001")
    letras = _producto(session, empresa.id, "P-ABC")
    otra_letra = _servicio(session, empresa.id, "X-0001")

    _run_migration(session)

    assert session.get(Item, harina.id).codigo == "HAR-001"
    assert session.get(Item, letras.id).codigo == "P-ABC"
    assert session.get(Service, otra_letra.id).codigo == "X-0001"


def test_stops_without_changing_anything_when_a_renamed_code_already_exists(session):
    empresa = _empresa(session)
    generado = _producto(session, empresa.id, "P-0003")
    # Alguien escribio a mano P0003: quitarle el guion al generado dejaria dos productos iguales
    a_mano = _producto(session, empresa.id, "P0003")
    ficha = _ficha(session, empresa.id, "F-0001")

    with pytest.raises(RuntimeError, match=f"items: P0003 \\(empresa {empresa.id}\\)"):
        _run_migration(session)

    session.expire_all()
    assert session.get(Item, generado.id).codigo == "P-0003"
    assert session.get(Item, a_mano.id).codigo == "P0003"
    # Tampoco cambia nada en las otras tablas
    assert session.get(TechnicalSheet, ficha.id).codigo == "F-0001"


def test_the_same_code_in_another_company_is_not_a_clash(session):
    una = _empresa(session, "Una")
    otra = _empresa(session, "Otra")
    generado = _producto(session, una.id, "P-0003")
    # P0003 en otra empresa no estorba: los codigos se repiten solo dentro de una empresa
    _producto(session, otra.id, "P0003")

    _run_migration(session)

    assert session.get(Item, generado.id).codigo == "P0003"


def test_downgrade_puts_the_dash_back_on_generated_codes(session):
    empresa = _empresa(session)
    producto = _producto(session, empresa.id, "P-0007")
    servicio = _servicio(session, empresa.id, "S-0002")
    ficha = _ficha(session, empresa.id, "F-0004")
    harina = _producto(session, empresa.id, "HAR-001")
    _run_migration(session)

    _run_migration(session, "downgrade")

    assert session.get(Item, producto.id).codigo == "P-0007"
    assert session.get(Service, servicio.id).codigo == "S-0002"
    assert session.get(TechnicalSheet, ficha.id).codigo == "F-0004"
    assert session.get(Item, harina.id).codigo == "HAR-001"
