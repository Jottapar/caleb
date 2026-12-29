import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ExpensePayable } from "../types";

// Quita (anula) un abono de un gasto (historia 9o). No lleva cuerpo: el backend lo anula y
// devuelve el gasto con lo pagado y la deuda recalculados.
export function useCancelExpensePayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ expenseId, paymentId }: { expenseId: number; paymentId: number }) =>
      api
        .post<ExpensePayable>(`/expenses/${expenseId}/payments/${paymentId}/cancel`)
        .then((response) => response.data),
    onSuccess: () => {
      // Cambia lo pagado y la deuda: los gastos de Cuentas por pagar se vuelven a pedir
      // Solo esa lista: la de «Gastos» no muestra pagos ni deuda (code review del módulo)
      queryClient.invalidateQueries({ queryKey: ["expenses", "accounts-payable"] });
    },
  });
}
