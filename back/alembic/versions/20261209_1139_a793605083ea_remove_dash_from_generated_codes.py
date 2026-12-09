"""remove dash from generated codes

Revision ID: a793605083ea
Revises: 73c45ff93612
Create Date: 2026-12-09 11:39:56.647789

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel  # autogenerate escribe tipos como sqlmodel.sql.sqltypes.AutoString()


# revision identifiers, used by Alembic.
revision: str = 'a793605083ea'
down_revision: Union[str, Sequence[str], None] = '73c45ff93612'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Las tablas con codigos generados y el prefijo de cada una. Se escriben aqui y no se importan de
# app/: si el codigo cambia despues, esta migracion tiene que seguir haciendo lo mismo.
TABLES = {"items": "P", "servicios": "S", "fichas_tecnicas": "F"}


def upgrade() -> None:
    """Quita el guion de los codigos generados (historia 3u): P-0007 pasa a P0007.

    Solo toca los que tienen la forma generada, prefijo + guion + digitos; los escritos a mano
    (HAR-001) no cambian. Incluye los soft eliminados: su codigo sigue reservado.

    La base no tiene indice unico en `codigo`: si alguien escribio a mano P0003 y existe el
    generado P-0003, renombrar dejaria dos iguales sin que nadie lo note. Por eso primero se
    buscan los choques en las tres tablas y, si hay alguno, se detiene antes de cambiar nada.
    """
    connection = op.get_bind()
    choques = []
    for table, prefix in TABLES.items():
        # Cada codigo generado (a) contra uno de la misma empresa que ya tiene la forma nueva (b)
        filas = connection.execute(
            sa.text(
                f"SELECT b.codigo, a.empresa_id FROM {table} a "
                f"JOIN {table} b ON b.empresa_id = a.empresa_id "
                f"AND b.codigo = '{prefix}' || substring(a.codigo FROM 3) "
                f"WHERE a.codigo ~ '^{prefix}-[0-9]+$' "
                f"ORDER BY a.empresa_id, b.codigo"
            )
        ).all()
        choques += [f"{table}: {codigo} (empresa {empresa_id})" for codigo, empresa_id in filas]
    if choques:
        raise RuntimeError(
            "No se quito el guion a ningun codigo porque estos ya existen en su empresa. "
            "Cambialos a mano y vuelve a correr la migracion: " + ", ".join(choques)
        )

    for table, prefix in TABLES.items():
        op.execute(
            f"UPDATE {table} SET codigo = '{prefix}' || substring(codigo FROM 3) "
            f"WHERE codigo ~ '^{prefix}-[0-9]+$'"
        )


def downgrade() -> None:
    """Le vuelve a poner el guion a los codigos generados: P0007 pasa a P-0007.

    Limite aceptado: un codigo escrito a mano con la forma nueva (P0003) no se distingue de uno
    generado, y tambien recibe guion. El downgrade es solo para emergencias en development.
    """
    for table, prefix in TABLES.items():
        op.execute(
            f"UPDATE {table} SET codigo = '{prefix}-' || substring(codigo FROM 2) "
            f"WHERE codigo ~ '^{prefix}[0-9]+$'"
        )
