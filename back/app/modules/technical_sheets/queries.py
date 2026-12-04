"""El filtro de borrado logico de las fichas tecnicas (historias 7d y 7j).

Va en un archivo propio, que solo depende del modelo, para que cualquier modulo lo use sin
importar el servicio de fichas (que a su vez importa el de productos: seria un ciclo). Es el unico
lugar donde se escribe la condicion: toda consulta de fichas "vivas" parte de `active_sheets()`.
"""

from sqlmodel import select

from app.modules.technical_sheets.models import TechnicalSheet


def active_sheets():
    """El `select` de las fichas que NO estan eliminadas.

    Listar, buscar por id, vender en un recibo, agregar una hija y las consultas de «quien usa
    esto» parten de aqui, asi ninguna se acuerda del filtro a mano. El historial (los recibos) no lo
    usa, y el generador de codigos tampoco: el `F-` de una ficha eliminada queda reservado."""
    return select(TechnicalSheet).where(TechnicalSheet.deleted_at.is_(None))


def deleted_sheets():
    """El espejo de `active_sheets()`: el `select` de las fichas soft eliminadas."""
    return select(TechnicalSheet).where(TechnicalSheet.deleted_at.is_not(None))
