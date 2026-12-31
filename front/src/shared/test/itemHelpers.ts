import { screen, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { normalizeText } from "../lib/normalizeText";

const ITEMS_URL = "/api/v1/items";

type Item = {
  nombre: string;
  se_vende: boolean;
  es_insumo: boolean;
  activo: boolean;
  codigo?: string;
  codigo_fabricante?: string;
};

// El GET /items simulado.
// Responde como el backend (historias 3z, 3aa, 3ab y 3ac): { items, total }, solo los de la
// pantalla pedida, con la búsqueda, el filtro de activo, los de código y el de parecidos, de a 10 y
// en el orden en que vienen.
// `items` puede ser una función, para los tests en que la lista cambia (al crear o editar uno).
// Las listas de los tests suelen ir sin tipo (`unknown[]`): aquí se leen como ítems.
// `onRequest`, si viene, recibe los parámetros de cada petición, para revisar qué pidió la pantalla.
export function itemsHandler(
  items: unknown[] | (() => unknown[]),
  onRequest?: (params: URLSearchParams) => void,
) {
  return http.get(ITEMS_URL, ({ request }) => {
    const lista = (typeof items === "function" ? items() : items) as Item[];
    const params = new URL(request.url).searchParams;
    onRequest?.(params);
    const page = Number(params.get("page"));
    const pantalla = params.get("pantalla");
    const search = normalizeText(params.get("search") ?? "");
    const activo = params.get("activo");
    // Los filtros de código (historia 3ab): exactos y sin los espacios de los extremos
    const codigo = (params.get("codigo") ?? "").trim();
    const codigoFabricante = (params.get("codigo_fabricante") ?? "").trim();
    const sinCodigoFabricante = params.get("codigo_fabricante_vacio") === "true";
    // El aviso de nombres parecidos (historia 3ac): comparten una palabra de 3 letras o más. Si lo
    // escrito no tiene ninguna, no coincide ninguno (no «todos»).
    const hayParecido = (params.get("parecido") ?? "").trim() !== "";
    const palabrasParecido = normalizeText(params.get("parecido") ?? "")
      .split(/\s+/)
      .filter((palabra) => palabra.length >= 3);
    const filtrados = lista.filter(
      (item) =>
        (!codigo || item.codigo === codigo || item.codigo_fabricante === codigo) &&
        (!codigoFabricante || item.codigo_fabricante === codigoFabricante) &&
        (!sinCodigoFabricante || (item.codigo_fabricante ?? "") === "") &&
        (!hayParecido ||
          normalizeText(item.nombre)
            .split(/\s+/)
            .some((palabra) => palabrasParecido.includes(palabra))) &&
        (pantalla === "todos"
          ? item.se_vende || item.es_insumo
          : pantalla === "insumos"
            ? item.es_insumo
            : item.se_vende) &&
        normalizeText(item.nombre).includes(search) &&
        (!activo || String(item.activo) === activo),
    );
    return HttpResponse.json({
      items: filtrados.slice((page - 1) * 10, page * 10),
      total: filtrados.length,
    });
  });
}

// Escribe en un selector de producto o insumo, letra por letra (con un solo user.type, en jsdom el
// Combobox de Chakra pierde una letra), sin elegir nada todavía.
export async function typeInItem(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
  label: string,
  texto: string,
) {
  const campo = within(container).getByRole("combobox", { name: label });
  await user.clear(campo);
  for (const letra of texto) {
    await user.type(campo, letra);
  }
}

// Hace clic en una opción de la lista abierta del selector.
export async function clickItemOption(user: ReturnType<typeof userEvent.setup>, nombre: string) {
  await user.click(await within(screen.getByRole("listbox")).findByRole("option", { name: nombre }));
}

// Elige un producto o insumo en un selector que busca escribiendo, como lo haría el usuario.
export async function chooseItem(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
  label: string,
  nombre: string,
) {
  await typeInItem(user, container, label, nombre);
  await clickItemOption(user, nombre);
}
