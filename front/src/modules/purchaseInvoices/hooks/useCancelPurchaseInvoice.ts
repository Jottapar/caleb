import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { PurchaseInvoice } from "../types";

export function useCancelPurchaseInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (purchaseInvoiceId: number) =>
      api
        .post<PurchaseInvoice>(`/purchase-invoices/${purchaseInvoiceId}/cancel`)
        .then((response) => response.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] });
      // cancelar descuenta lo que la compra había subido al inventario
      queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });
}
