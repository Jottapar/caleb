import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Receipt } from "../types";

// La fecha de vencimiento nueva de un recibo a crédito (historia 14), como "AAAA-MM-DD"
type DueDateInput = {
  receiptId: number;
  fechaVencimiento: string;
};

export function useChangeDueDate() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ receiptId, fechaVencimiento }: DueDateInput) =>
      api
        .patch<Receipt>(`/receipts/${receiptId}/due-date`, {
          fecha_vencimiento: fechaVencimiento,
        })
        .then((response) => response.data),
    onSuccess: () => {
      // La fecha nueva se ve en Cuentas por cobrar, en Recibos y en el recibo impreso
      queryClient.invalidateQueries({ queryKey: ["receipts"] });
    },
  });
}
