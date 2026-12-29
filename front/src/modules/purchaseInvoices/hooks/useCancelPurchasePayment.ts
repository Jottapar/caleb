import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { PurchaseInvoice } from "../types";

// Quita (anula) un abono de una compra (historia 9o). No lleva cuerpo: el backend lo anula y
// devuelve la compra con lo pagado y la deuda recalculados.
export function useCancelPurchasePayment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ purchaseInvoiceId, paymentId }: { purchaseInvoiceId: number; paymentId: number }) =>
      api
        .post<PurchaseInvoice>(
          `/purchase-invoices/${purchaseInvoiceId}/payments/${paymentId}/cancel`,
        )
        .then((response) => response.data),
    onSuccess: () => {
      // Cambia lo pagado y la deuda: Cuentas por pagar y Compras se vuelven a pedir
      queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] });
    },
  });
}
