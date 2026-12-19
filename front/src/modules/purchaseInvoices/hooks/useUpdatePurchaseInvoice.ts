import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { PurchaseInvoice, PurchaseInvoiceUpdate } from "../types";

export function useUpdatePurchaseInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: PurchaseInvoiceUpdate }) =>
      api
        .patch<PurchaseInvoice>(`/purchase-invoices/${id}`, data)
        .then((response) => response.data),
    // Corregir las líneas (historia 8n) cambia las existencias y el costo de los productos: se
    // recargan también, como al cancelar
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] });
      queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });
}
