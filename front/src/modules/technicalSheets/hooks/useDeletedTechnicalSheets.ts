import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { TechnicalSheet } from "../types";

// Las fichas soft eliminadas de la empresa (historia 7j). La clave empieza con "technical-sheets",
// así que cualquier invalidación de la lista normal también refresca esta. `enabled` en false no
// las pide (la pantalla de Insumos no las muestra).
export function useDeletedTechnicalSheets(enabled = true) {
  return useQuery({
    queryKey: ["technical-sheets", "deleted"],
    queryFn: () =>
      api.get<TechnicalSheet[]>("/technical-sheets/deleted").then((response) => response.data),
    enabled,
  });
}
