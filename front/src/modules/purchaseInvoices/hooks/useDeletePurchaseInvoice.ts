import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";

// Elimina una compra cancelada (historia 8e): el backend la oculta y responde 204, sin cuerpo.
// No toca el inventario (cancelar ya lo devolvió), así que solo se recarga la lista de compras.
export function useDeletePurchaseInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (purchaseInvoiceId: number) =>
      api.delete(`/purchase-invoices/${purchaseInvoiceId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] }),
  });
}
