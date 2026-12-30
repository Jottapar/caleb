import { screen, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

const THIRD_PARTIES_URL = "/api/v1/third-parties";

type Tercero = { tipo: string; nombre: string; documento?: string; activo: boolean };

// El GET /third-parties simulado para las pantallas que eligen un tercero.
// - Con `page` (el selector que busca escribiendo, historia 2r) responde como el backend:
//   { items, total }, solo los del tipo pedido y con los filtros que lleguen.
// - Sin `page` responde la lista completa, como antes: la usan los filtros por cliente o por
//   proveedor de las listas hasta la historia 2s, que los pasa al selector nuevo.
// `terceros` puede ser una funcion, para los tests en que la lista cambia (al crear uno).
export function thirdPartiesHandler(terceros: Tercero[] | (() => Tercero[])) {
  return http.get(THIRD_PARTIES_URL, ({ request }) => {
    const lista = typeof terceros === "function" ? terceros() : terceros;
    const params = new URL(request.url).searchParams;
    if (!params.has("page")) {
      return HttpResponse.json(lista);
    }
    const search = (params.get("search") ?? "").toLowerCase();
    const documento = params.get("documento");
    const activo = params.get("activo");
    const items = lista.filter(
      (tercero) =>
        tercero.tipo === params.get("tipo") &&
        tercero.nombre.toLowerCase().includes(search) &&
        (!documento || tercero.documento === documento) &&
        (!activo || String(tercero.activo) === activo),
    );
    return HttpResponse.json({ items, total: items.length });
  });
}

// Elige un tercero en un selector que busca escribiendo, como lo haría el usuario: escribe el
// nombre en el campo y hace clic en la opción.
export async function chooseThirdParty(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
  label: string,
  nombre: string,
) {
  const campo = within(container).getByRole("combobox", { name: label });
  await user.clear(campo);
  // Letra por letra: con un solo user.type, en jsdom el Combobox de Chakra toca el campo a mitad
  // de la palabra y se pierde una letra (lo mismo pasa en «Producto o insumo» de la compra).
  for (const letra of nombre) {
    await user.type(campo, letra);
  }
  await user.click(await within(screen.getByRole("listbox")).findByRole("option", { name: nombre }));
}
