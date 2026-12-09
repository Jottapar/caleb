import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations

from app.modules.items.models import Item
from app.modules.services.models import Service
from app.modules.technical_sheets.models import TechnicalSheet
from tests.migrations.test_remove_dash_from_codes import _empresa, _ficha, _producto, _servicio

# La migracion de la historia 3t. Alembic recorto el nombre del archivo.
VERSIONS = Path(__file__).resolve().parents[2] / "alembic" / "versions"
MIGRATION = next(VERSIONS.glob("*_assign_generated_codes_to_hand_written_.py"))


def _run_migration(session) -> None:
    """Ejecuta el upgrade de la migracion sobre la conexion de la prueba (ver la de la 3u)."""
    session.flush()
    spec = importlib.util.spec_from_file_location("assign_codes_migration", MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    context = MigrationContext.configure(session.connection())
    with Operations.context(context):
        migration.upgrade()
    session.expire_all()


def test_gives_the_next_p_of_its_company_to_hand_written_codes_in_creation_order(session):
    empresa = _empresa(session)
    # En el orden en que se crearon: el escrito a mano primero, luego uno generado
    harina = _producto(session, empresa.id, "HAR-001")
    _producto(session, empresa.id, "P0001")
    # Le escribieron a mano el codigo de una ficha
    con_codigo_de_ficha = _producto(session, empresa.id, "F0001")
    eliminado = _producto(session, empresa.id, "AZÚCAR-01", eliminado=True)

    _run_migration(session)

    # El mas alto era P0001: siguen P0002, P0003 y P0004, en orden de creacion
    assert session.get(Item, harina.id).codigo == "P0002"
    assert session.get(Item, con_codigo_de_ficha.id).codigo == "P0003"
    assert session.get(Item, eliminado.id).codigo == "P0004"


def test_does_not_change_generated_item_codes_services_or_sheets(session):
    empresa = _empresa(session)
    primero = _producto(session, empresa.id, "P0001")
    quinto = _producto(session, empresa.id, "P0005", eliminado=True)
    servicio = _servicio(session, empresa.id, "S0001")
    ficha = _ficha(session, empresa.id, "F0002")

    _run_migration(session)

    assert session.get(Item, primero.id).codigo == "P0001"
    assert session.get(Item, quinto.id).codigo == "P0005"
    assert session.get(Service, servicio.id).codigo == "S0001"
    assert session.get(TechnicalSheet, ficha.id).codigo == "F0002"


def test_numbering_is_per_company(session):
    una = _empresa(session, "Una")
    otra = _empresa(session, "Otra")
    _producto(session, una.id, "P0003")
    harina_de_una = _producto(session, una.id, "HAR-001")
    # La otra empresa no tiene ningun P: el suyo empieza en P0001, aunque la primera vaya en P0003
    harina_de_otra = _producto(session, otra.id, "HAR-001")

    _run_migration(session)

    assert session.get(Item, harina_de_una.id).codigo == "P0004"
    assert session.get(Item, harina_de_otra.id).codigo == "P0001"
