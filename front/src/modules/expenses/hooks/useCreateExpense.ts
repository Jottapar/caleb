import { useMutation } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ExpenseCreate } from "../types";

export function useCreateExpense() {
  return useMutation({
    mutationFn: (data: ExpenseCreate) => api.post("/expenses", data).then((response) => response.data),
  });
}
