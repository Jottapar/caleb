from typing import Generic, TypeVar

from sqlmodel import SQLModel

# Fijo: el usuario no elige cuantos ve por pagina (decision del 2026-12-30).
PAGE_SIZE = 10
# La pagina mas alta que se acepta: 100 000 paginas de 10 son un millon de registros. Sin tope,
# una pagina gigante desborda el OFFSET de Postgres y la API responde 500 en vez de 422.
MAX_PAGE = 100_000

T = TypeVar("T")


class Page(SQLModel, Generic[T]):
    """La respuesta de todo listado paginado: los registros de una pagina y cuantos hay en total
    (los que cumplen los filtros, no solo los de esta pagina). Con el total, el front sabe cuantas
    paginas hay."""

    items: list[T]
    total: int


def offset(page: int) -> int:
    """Cuantos registros se saltan para llegar a `page` (empieza en 1)."""
    return (page - 1) * PAGE_SIZE


def contains_pattern(search: str) -> str:
    """El patron de LIKE para buscar `search` en cualquier parte del texto. Escapa los comodines
    de Postgres ("%" y "_") y la barra que los escapa, para que se busquen como letras: sin esto,
    buscar "%" traeria todos los registros. Va con `escape="\\\\"` en el `ilike`."""
    escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"
