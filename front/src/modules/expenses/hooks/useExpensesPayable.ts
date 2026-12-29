import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ExpensePayable } from "../types";

// Los gastos a crédito, para «Cuentas por pagar» (historia 9i), ya ordenados por el backend: la
// fecha más reciente primero. La clave empieza por "expenses": al registrar, editar o eliminar un
// gasto, invalidar esa clave refresca también esta lista.
export function useExpensesPayable() {
  return useQuery({
    queryKey: ["expenses", "accounts-payable"],
    queryFn: () =>
      api
        .get<ExpensePayable[]>("/expenses/accounts-payable")
        .then((response) => response.data),
  });
}
