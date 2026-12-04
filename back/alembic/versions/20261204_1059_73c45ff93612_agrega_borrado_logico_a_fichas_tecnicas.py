"""agrega borrado logico a fichas_tecnicas

Revision ID: 73c45ff93612
Revises: 37b6e6a74f09
Create Date: 2026-12-04 10:59:57.487250

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel  # autogenerate escribe tipos como sqlmodel.sql.sqltypes.AutoString()


# revision identifiers, used by Alembic.
revision: str = '73c45ff93612'
down_revision: Union[str, Sequence[str], None] = '37b6e6a74f09'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Las dos columnas admiten vacio (son la unica excepcion a «ninguna columna vacia»): las fichas
    # que ya existen quedan sin eliminar, asi que no hace falta llenar nada (historia 7d).
    op.add_column(
        'fichas_tecnicas', sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column('fichas_tecnicas', sa.Column('deleted_by_id', sa.Integer(), nullable=True))
    # Con nombre explicito (el que Postgres le daria solo): sin nombre, el downgrade no puede
    # encontrar la llave para borrarla.
    op.create_foreign_key(
        'fichas_tecnicas_deleted_by_id_fkey',
        'fichas_tecnicas',
        'usuarios',
        ['deleted_by_id'],
        ['id'],
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint('fichas_tecnicas_deleted_by_id_fkey', 'fichas_tecnicas', type_='foreignkey')
    op.drop_column('fichas_tecnicas', 'deleted_by_id')
    op.drop_column('fichas_tecnicas', 'deleted_at')
