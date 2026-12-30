// Cuántos registros trae cada página de un listado. Es fijo y lo decide el backend
// (back/app/core/pagination.py, historia 2q); aquí solo sirve para calcular cuántas páginas hay.
// Una sola copia para todo el front (historia 3z).
export const PAGE_SIZE = 10;
