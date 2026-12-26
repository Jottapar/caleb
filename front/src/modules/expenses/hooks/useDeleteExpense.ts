import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";

export function useDeleteExpense() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => api.delete(`/expenses/${id}`),
    // Se devuelve la promesa: el aviso se cierra cuando el gasto ya salió de la lista
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["expenses"] }),
  });
}
