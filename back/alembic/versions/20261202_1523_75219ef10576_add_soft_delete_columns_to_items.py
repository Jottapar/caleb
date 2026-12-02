"""add soft delete columns to items

Revision ID: 75219ef10576
Revises: 72a78cf61753
Create Date: 2026-12-02 15:23:26.596989

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel  # autogenerate escribe tipos como sqlmodel.sql.sqltypes.AutoString()


# revision identifiers, used by Alembic.
revision: str = '75219ef10576'
down_revision: Union[str, Sequence[str], None] = '72a78cf61753'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Las dos columnas admiten vacio (son la unica excepcion a «ninguna columna vacia»): los
    # productos que ya existen quedan sin eliminar, asi que no hace falta llenar nada.
    op.add_column('items', sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('items', sa.Column('deleted_by_id', sa.Integer(), nullable=True))
    # Con nombre explicito (el que Postgres le daria solo): sin nombre, el downgrade no puede
    # encontrar la llave para borrarla.
    op.create_foreign_key(
        'items_deleted_by_id_fkey', 'items', 'usuarios', ['deleted_by_id'], ['id']
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint('items_deleted_by_id_fkey', 'items', type_='foreignkey')
    op.drop_column('items', 'deleted_by_id')
    op.drop_column('items', 'deleted_at')
