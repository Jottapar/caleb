"""assign generated codes to hand written item codes

Revision ID: 799cf0075742
Revises: a793605083ea
Create Date: 2026-12-09 12:15:19.644345

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel  # autogenerate escribe tipos como sqlmodel.sql.sqltypes.AutoString()


# revision identifiers, used by Alembic.
revision: str = '799cf0075742'
down_revision: Union[str, Sequence[str], None] = 'a793605083ea'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Le da un codigo generado a cada producto con un codigo escrito a mano (historia 3t).

    Desde la 3t nadie escribe el codigo de un producto. A los que ya tenian uno escrito a mano
    (HAR-001, AZÚCAR-01, o el F0001 de una ficha), tambien a los soft eliminados, se les asigna el
    siguiente P de su empresa, en el orden en que se crearon (por id). Los nuevos empiezan despues
    del P mas alto de la empresa, asi que no pueden chocar con ninguno que ya exista.
    """
    op.execute(
        """
        WITH maximos AS (
            -- El numero del P mas alto de cada empresa (0 si no tiene ninguno)
            SELECT empresa_id,
                   COALESCE(MAX(substring(codigo FROM 2)::int)
                            FILTER (WHERE codigo ~ '^P[0-9]+$'), 0) AS maximo
            FROM items
            GROUP BY empresa_id
        ),
        a_mano AS (
            -- Los escritos a mano, numerados 1, 2, 3... dentro de su empresa, en orden de creacion
            SELECT id, empresa_id,
                   ROW_NUMBER() OVER (PARTITION BY empresa_id ORDER BY id) AS orden
            FROM items
            WHERE codigo !~ '^P[0-9]+$'
        ),
        nuevos AS (
            SELECT a_mano.id, (maximos.maximo + a_mano.orden)::text AS numero
            FROM a_mano JOIN maximos USING (empresa_id)
        )
        -- Cuatro digitos como minimo (P0012), igual que el generador; sin cortar si son mas
        UPDATE items
        SET codigo = 'P' || lpad(nuevos.numero, GREATEST(4, length(nuevos.numero)), '0')
        FROM nuevos
        WHERE items.id = nuevos.id
        """
    )


def downgrade() -> None:
    """No se puede deshacer: los codigos escritos a mano no se guardaron.

    Despues del upgrade la base ya no sabe que P0012 antes era HAR-001. No lanza error para no
    bloquear el downgrade de las migraciones anteriores en development.
    """
