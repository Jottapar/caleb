import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ItemPage } from "../types";

// Una página de la tabla de Productos («productos») o de Insumos («insumos»). El backend pagina,
// busca y filtra (historia 3z): aquí solo se le pasa qué página, qué texto y qué vista. La clave
// empieza con "items", así que crear, editar, eliminar o agregar existencias la refrescan solas.
export function useItemsPage(
  pantalla: "productos" | "insumos" | "todos",
  page: number,
  search: string,
  // Sin él llegan activos e inactivos («Agregar existencias» los ofrece todos)
  activo?: boolean,
  // true: solo los que no tienen código del fabricante, también los de la casilla «No trae código
  // de barras» (la lista de «Asignar a un producto que ya tengo», historia 3ab)
  sinCodigoFabricante?: boolean,
) {
  return useQuery({
    queryKey: ["items", "page", { pantalla, page, search, activo, sinCodigoFabricante }],
    queryFn: () =>
      api
        .get<ItemPage>("/items", {
          params: {
            pantalla,
            page,
            search: search || undefined,
            activo,
            codigo_fabricante_vacio: sinCodigoFabricante || undefined,
          },
        })
        .then((response) => response.data),
    // Mientras llega la página nueva se sigue viendo la anterior: la tabla y el buscador no
    // desaparecen en cada cambio de página ni de vista.
    placeholderData: keepPreviousData,
  });
}
