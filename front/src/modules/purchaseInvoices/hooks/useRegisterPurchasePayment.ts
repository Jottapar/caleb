import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { PurchaseInvoice } from "../types";

// Lo que se manda al registrar un abono a una compra (historia 9b). La fecha no va: la pone el
// backend. medio, numero_cuenta y referencia son de la historia 9f; medio va "" si no se eligió.
type PurchasePaymentInput = {
  purchaseInvoiceId: number;
  monto: string;
  nota: string;
  medio: string;
  numero_cuenta: string;
  referencia: string;
};

export function useRegisterPurchasePayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ purchaseInvoiceId, ...body }: PurchasePaymentInput) =>
      api
        .post<PurchaseInvoice>(`/purchase-invoices/${purchaseInvoiceId}/payments`, body)
        .then((response) => response.data),
    onSuccess: () => {
      // El abono cambia lo pagado y la deuda: Cuentas por pagar y Compras se vuelven a pedir
      queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] });
    },
  });
}
