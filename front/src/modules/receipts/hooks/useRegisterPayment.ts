import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Receipt } from "../types";

// Lo que se manda al registrar un abono (historia 6). La fecha no va: la pone el backend.
// medio, numero_cuenta y referencia son de la historia 6b; medio va "" si no se eligió.
type PaymentInput = {
  receiptId: number;
  monto: string;
  nota: string;
  medio: string;
  numero_cuenta: string;
  referencia: string;
};

export function useRegisterPayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ receiptId, ...body }: PaymentInput) =>
      api
        .post<Receipt>(`/receipts/${receiptId}/payments`, body)
        .then((response) => response.data),
    onSuccess: () => {
      // El abono cambia lo pagado y la deuda: la lista y el resumen se vuelven a pedir
      queryClient.invalidateQueries({ queryKey: ["receipts"] });
    },
  });
}
