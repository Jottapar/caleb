import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ExpensePayable } from "../types";

// Lo que se manda al registrar un abono a un gasto (historia 9j). La fecha no va: la pone el
// backend. medio va "" si no se eligió, y el backend lo rechaza con su mensaje.
type ExpensePaymentInput = {
  expenseId: number;
  monto: string;
  nota: string;
  medio: string;
  numero_cuenta: string;
  referencia: string;
};

export function useRegisterExpensePayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ expenseId, ...body }: ExpensePaymentInput) =>
      api
        .post<ExpensePayable>(`/expenses/${expenseId}/payments`, body)
        .then((response) => response.data),
    onSuccess: () => {
      // El abono cambia lo pagado y la deuda: los gastos de Cuentas por pagar se vuelven a pedir
      // Solo esa lista: la de «Gastos» no muestra pagos ni deuda (code review del módulo)
      queryClient.invalidateQueries({ queryKey: ["expenses", "accounts-payable"] });
    },
  });
}
