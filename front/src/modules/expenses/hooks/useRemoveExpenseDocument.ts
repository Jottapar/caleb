import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";

export function useRemoveExpenseDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => api.delete(`/expenses/${id}/document`),
    // Se devuelve la promesa: el diálogo se cierra cuando la fila ya muestra «Adjuntar»
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["expenses"] }),
  });
}
