import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";

export function useDeleteEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => api.delete(`/entries/${id}`),
    // Se devuelve la promesa: el diálogo se cierra cuando la lista ya no trae la entrada eliminada.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["entries"] }),
  });
}
