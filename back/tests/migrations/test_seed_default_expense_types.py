import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlmodel import select

from app.modules.companies.models import Company
from app.modules.expense_types.models import ExpenseType
from app.modules.users.models import User

# La migracion de la historia 10a. Se busca por su nombre porque el id lo genero Alembic.
VERSIONS = Path(__file__).resolve().parents[2] / "alembic" / "versions"
MIGRATION = next(VERSIONS.glob("*_seed_default_expense_types.py"))


def _run_migration(session) -> None:
    """Ejecuta el upgrade de la migracion sobre la conexion de la prueba (ver la de la 3u)."""
    session.flush()
    spec = importlib.util.spec_from_file_location("seed_expense_types_migration", MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    context = MigrationContext.configure(session.connection())
    with Operations.context(context):
        migration.upgrade()
    session.expire_all()


def _empresa(session, nombre: str) -> Company:
    # Se crea a mano, sin create_company_with_owner: asi es una empresa de antes de la 10a,
    # que todavia no tiene tipos de gasto.
    empresa = Company(nombre=nombre)
    session.add(empresa)
    session.flush()
    return empresa


def _tipos(session, empresa_id: int) -> list[ExpenseType]:
    return list(
        session.exec(
            select(ExpenseType).where(ExpenseType.empresa_id == empresa_id).order_by(ExpenseType.id)
        ).all()
    )


def test_seed_gives_each_existing_company_the_three_types_authored_by_caleb(session):
    luna = _empresa(session, "Panadería Luna")
    sol = _empresa(session, "Café Sol")
    caleb_id = session.exec(select(User.id).where(User.email == "caleb@caleb.com")).one()

    _run_migration(session)

    for empresa in (luna, sol):
        tipos = _tipos(session, empresa.id)
        assert [tipo.nombre for tipo in tipos] == ["Administrativo", "Marketing", "Financiero"]
        assert all(tipo.activo for tipo in tipos)
        assert all(tipo.created_by_id == tipo.updated_by_id == caleb_id for tipo in tipos)
