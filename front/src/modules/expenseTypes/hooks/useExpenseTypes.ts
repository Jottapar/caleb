import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ExpenseType } from "../types";

export function useExpenseTypes() {
  return useQuery({
    queryKey: ["expense-types"],
    queryFn: () => api.get<ExpenseType[]>("/expense-types").then((response) => response.data),
  });
}
