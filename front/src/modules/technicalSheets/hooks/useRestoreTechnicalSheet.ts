import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { TechnicalSheet } from "../types";

export function useRestoreTechnicalSheet() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) =>
      api
        .post<TechnicalSheet>(`/technical-sheets/${id}/restore`)
        .then((response) => response.data),
    onSuccess: () => {
      // Refresca la lista normal y la de soft eliminadas (las dos empiezan con "technical-sheets").
      queryClient.invalidateQueries({ queryKey: ["technical-sheets"] });
    },
  });
}
