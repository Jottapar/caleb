import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Item } from "../types";

export function useRestoreItem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) =>
      api.post<Item>(`/items/${id}/restore`).then((response) => response.data),
    onSuccess: () => {
      // Refresca la lista normal y la de soft eliminados (las dos empiezan con "items").
      queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });
}
