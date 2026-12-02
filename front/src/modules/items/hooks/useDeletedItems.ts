import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Item } from "../types";

// Los productos soft eliminados de la empresa, insumos y de venta juntos. La clave empieza con
// "items", así que cualquier invalidación de la lista normal también refresca esta.
export function useDeletedItems() {
  return useQuery({
    queryKey: ["items", "deleted"],
    queryFn: () => api.get<Item[]>("/items/deleted").then((response) => response.data),
  });
}
