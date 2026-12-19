"""add soft delete to purchase invoice items

Revision ID: 64cebc7c2c0b
Revises: 4afbafc280de
Create Date: 2026-12-18 22:09:52.704616

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel  # autogenerate escribe tipos como sqlmodel.sql.sqltypes.AutoString()


# revision identifiers, used by Alembic.
revision: str = '64cebc7c2c0b'
down_revision: Union[str, Sequence[str], None] = '4afbafc280de'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Las dos columnas admiten vacio (son la unica excepcion a «ninguna columna vacia»): las lineas
    # de las compras que ya existen quedan vivas, asi que no hace falta llenar nada.
    op.add_column('facturas_compra_items', sa.Column('deleted_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('facturas_compra_items', sa.Column('deleted_by_id', sa.Integer(), nullable=True))
    # Con nombre explicito (el que Postgres le daria solo): sin nombre, el downgrade no puede
    # encontrar la llave para borrarla.
    op.create_foreign_key(
        'facturas_compra_items_deleted_by_id_fkey',
        'facturas_compra_items',
        'usuarios',
        ['deleted_by_id'],
        ['id'],
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        'facturas_compra_items_deleted_by_id_fkey', 'facturas_compra_items', type_='foreignkey'
    )
    op.drop_column('facturas_compra_items', 'deleted_by_id')
    op.drop_column('facturas_compra_items', 'deleted_at')
