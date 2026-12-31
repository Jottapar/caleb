import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ItemPage } from "../types";

// El aviso de nombres parecidos al crear un producto o un insumo (historias 8l y 3ac). Recibe el
// nombre que se está escribiendo, ya esperado a que se deje de escribir, y le pide al backend la
// primera página de los productos e insumos, activos e inactivos, que comparten con él una palabra
// de 3 letras o más. Devuelve esa página: los 10 primeros y el total, para decir cuántos más hay.
// `enabled` es false al editar: el producto ya existe y saldría parecido a sí mismo.
export function useSimilarItems(nombre: string, enabled: boolean) {
  return useQuery({
    queryKey: ["items", "similar", { nombre }],
    queryFn: () =>
      api
        .get<ItemPage>("/items", { params: { pantalla: "todos", page: 1, parecido: nombre } })
        .then((response) => response.data),
    enabled,
    // Mientras llega el aviso del nombre nuevo se sigue viendo el anterior: no parpadea
    placeholderData: keepPreviousData,
  });
}
