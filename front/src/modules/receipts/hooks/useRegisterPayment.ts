import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Receipt } from "../types";

// Lo que se manda al registrar un abono (historia 6). La fecha no va: la pone el backend.
type PaymentInput = {
  receiptId: number;
  monto: string;
  nota: string;
};

export function useRegisterPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ receiptId, monto, nota }: PaymentInput) =>
      api
        .post<Receipt>(`/receipts/${receiptId}/payments`, { monto, nota })
        .then((response) => response.data),
    onSuccess: () => {
      // El abono cambia lo pagado y la deuda: la lista y el resumen se vuelven a pedir
      queryClient.invalidateQueries({ queryKey: ["receipts"] });
    },
  });
}
