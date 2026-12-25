import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Expense, ExpenseCreate } from "../types";

export function useCreateExpense() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: ExpenseCreate) =>
      api.post<Expense>("/expenses", data).then((response) => response.data),
    // Se devuelve la promesa: el diálogo se cierra cuando la lista ya trae el gasto nuevo
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["expenses"] }),
  });
}
