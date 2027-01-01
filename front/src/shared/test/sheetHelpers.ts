import { http, HttpResponse } from "msw";

import { normalizeText } from "../lib/normalizeText";

const SHEETS_URL = "/api/v1/technical-sheets";

type Sheet = {
  nombre: string;
  activo: boolean;
};

// El GET /technical-sheets simulado.
// Responde como el backend (historia 7k): { items, total }, con la búsqueda y el filtro de activo
// puestos, de a 10 y en el orden en que vienen.
// `sheets` puede ser una función, para los tests en que la lista cambia (al crear o editar una).
// Las listas de los tests suelen ir sin tipo (`unknown[]`): aquí se leen como fichas.
// `onRequest`, si viene, recibe los parámetros de cada petición, para revisar qué pidió la pantalla.
export function sheetsHandler(
  sheets: unknown[] | (() => unknown[]),
  onRequest?: (params: URLSearchParams) => void,
) {
  return http.get(SHEETS_URL, ({ request }) => {
    const lista = (typeof sheets === "function" ? sheets() : sheets) as Sheet[];
    const params = new URL(request.url).searchParams;
    onRequest?.(params);
    const page = Number(params.get("page"));
    const search = normalizeText(params.get("search") ?? "");
    const activo = params.get("activo");
    const filtradas = lista.filter(
      (sheet) =>
        normalizeText(sheet.nombre).includes(search) &&
        (!activo || String(sheet.activo) === activo),
    );
    return HttpResponse.json({
      items: filtradas.slice((page - 1) * 10, page * 10),
      total: filtradas.length,
    });
  });
}
