import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Expense } from "../types";

export function useExpenses() {
  return useQuery({
    queryKey: ["expenses"],
    queryFn: () => api.get<Expense[]>("/expenses").then((response) => response.data),
  });
}
