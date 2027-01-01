import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { TechnicalSheetPage } from "../types";

// Una página de la pestaña «Fichas técnicas». El backend pagina, busca y filtra (historia 7k):
// aquí solo se le pasa qué página, qué texto y qué vista. La clave empieza con "technical-sheets",
// así que crear, editar, eliminar o activar una ficha la refrescan solas.
export function useTechnicalSheetsPage(
  page: number,
  search: string,
  activo: boolean,
  // En false no pide nada (Insumos y la pestaña de productos no muestran fichas)
  enabled = true,
) {
  return useQuery({
    queryKey: ["technical-sheets", "page", { page, search, activo }],
    queryFn: () =>
      api
        .get<TechnicalSheetPage>("/technical-sheets", {
          params: { page, search: search || undefined, activo },
        })
        .then((response) => response.data),
    // Mientras llega la página nueva se sigue viendo la anterior: la tabla y el buscador no
    // desaparecen en cada cambio de página ni de vista.
    placeholderData: keepPreviousData,
    enabled,
  });
}
