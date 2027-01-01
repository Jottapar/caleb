import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { TechnicalSheet, TechnicalSheetPage } from "../types";

// PROVISIONAL, hasta la historia 7l: el recibo y la ficha dentro de otra ficha todavía eligen entre
// todas las fichas. El backend ya solo entrega de a 10, así que aquí se piden todas las páginas y
// se juntan. La 7l cambia esos dos selectores para que busquen en el backend, y este hook se borra.
export function useTechnicalSheets() {
  return useQuery({
    queryKey: ["technical-sheets", "all"],
    queryFn: async () => {
      const sheets: TechnicalSheet[] = [];
      let page = 1;
      let total: number;
      let received: number;
      do {
        const response = await api.get<TechnicalSheetPage>("/technical-sheets", {
          params: { page },
        });
        sheets.push(...response.data.items);
        total = response.data.total;
        received = response.data.items.length;
        page += 1;
        // Una página vacía con el total sin completar no debe dejar el ciclo girando
      } while (sheets.length < total && received > 0);
      return sheets;
    },
  });
}
