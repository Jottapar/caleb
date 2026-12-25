import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";

export function useDeleteExpenseType() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => api.delete(`/expense-types/${id}`),
    // Se devuelve la promesa: el diálogo se cierra cuando la lista ya no trae el tipo eliminado.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["expense-types"] }),
  });
}
