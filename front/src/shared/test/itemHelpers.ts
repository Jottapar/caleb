import { http, HttpResponse } from "msw";

import { normalizeText } from "../lib/normalizeText";

const ITEMS_URL = "/api/v1/items";

type Item = { nombre: string; se_vende: boolean; es_insumo: boolean; activo: boolean };

// El GET /items simulado.
// - Con `page` (la tabla de Productos e Insumos, historia 3z) responde como el backend:
//   { items, total }, solo los de la pantalla pedida, con la búsqueda y el filtro de activo, de
//   a 10 y en el orden en que vienen.
// - Sin `page` responde la lista completa, como antes: la siguen pidiendo «Agregar existencias»,
//   los insumos de la ficha, el recibo y la compra hasta las historias 3aa, 3ab y 3ac.
// `items` puede ser una función, para los tests en que la lista cambia (al crear o editar uno).
// Las listas de los tests suelen ir sin tipo (`unknown[]`): aquí se leen como ítems.
export function itemsHandler(items: unknown[] | (() => unknown[])) {
  return http.get(ITEMS_URL, ({ request }) => {
    const lista = (typeof items === "function" ? items() : items) as Item[];
    const params = new URL(request.url).searchParams;
    if (!params.has("page")) {
      return HttpResponse.json(lista);
    }
    const page = Number(params.get("page"));
    const pantalla = params.get("pantalla");
    const search = normalizeText(params.get("search") ?? "");
    const activo = params.get("activo");
    const filtrados = lista.filter(
      (item) =>
        (pantalla === "insumos" ? item.es_insumo : item.se_vende) &&
        normalizeText(item.nombre).includes(search) &&
        (!activo || String(item.activo) === activo),
    );
    return HttpResponse.json({
      items: filtrados.slice((page - 1) * 10, page * 10),
      total: filtrados.length,
    });
  });
}
