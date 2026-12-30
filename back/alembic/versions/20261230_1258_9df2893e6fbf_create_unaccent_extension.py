"""create unaccent extension

Revision ID: 9df2893e6fbf
Revises: 86b1f88fb09c
Create Date: 2026-12-30 12:58:21.586075

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel  # autogenerate escribe tipos como sqlmodel.sql.sqltypes.AutoString()


# revision identifiers, used by Alembic.
revision: str = '9df2893e6fbf'
down_revision: Union[str, Sequence[str], None] = '86b1f88fb09c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Crea la extension `unaccent` de Postgres (historia 2q): las busquedas de los listados la
    usan para no distinguir tildes. No agrega ni cambia tablas ni columnas. Neon la soporta.

    IF NOT EXISTS: si alguien ya la habia creado a mano en esa base, la migracion no falla."""
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent")


def downgrade() -> None:
    """Quita la extension. Despues de esto, la busqueda de terceros falla: va con volver al codigo
    de antes de la 2q."""
    op.execute("DROP EXTENSION IF EXISTS unaccent")
