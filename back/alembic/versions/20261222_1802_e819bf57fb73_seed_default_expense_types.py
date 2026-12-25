"""seed default expense types

Historia 10a: las empresas que ya existian reciben los tres tipos de gasto por defecto, con Caleb
(el sistema) como autor. Las empresas nuevas los reciben al crearse (create_company_with_owner).

Revision ID: e819bf57fb73
Revises: 6392f333d0b8
Create Date: 2026-12-22 18:02:51.185501

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e819bf57fb73'
down_revision: Union[str, Sequence[str], None] = '6392f333d0b8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Caleb se identifica por su correo, no por un id: el id cambia de una base a otra.
CALEB_EMAIL = "caleb@caleb.com"


def upgrade() -> None:
    """Le da a cada empresa Administrativo, Marketing y Financiero."""
    # Los nombres van escritos aqui y no se importan del servicio: una migracion queda fija,
    # aunque el codigo de la app cambie despues.
    # `orden` hace que los ids salgan en ese orden, que es el orden en que se listan.
    op.execute(
        sa.text(
            """
            INSERT INTO tipos_gasto
                (empresa_id, nombre, activo, created_at, updated_at, created_by_id, updated_by_id)
            SELECT empresas.id, tipos.nombre, true, now(), now(), caleb.id, caleb.id
            FROM empresas
            CROSS JOIN (VALUES (1, 'Administrativo'), (2, 'Marketing'), (3, 'Financiero'))
                AS tipos (orden, nombre)
            CROSS JOIN (SELECT id FROM usuarios WHERE email = :email) AS caleb
            ORDER BY empresas.id, tipos.orden
            """
        ).bindparams(email=CALEB_EMAIL)
    )


def downgrade() -> None:
    """No hace nada: el downgrade de la migracion anterior borra la tabla, y con ella estos tipos."""
