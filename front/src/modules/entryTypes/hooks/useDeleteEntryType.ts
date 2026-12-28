import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";

export function useDeleteEntryType() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => api.delete(`/entry-types/${id}`),
    // Se devuelve la promesa: el diálogo se cierra cuando la lista ya no trae el tipo eliminado.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["entry-types"] }),
  });
}
