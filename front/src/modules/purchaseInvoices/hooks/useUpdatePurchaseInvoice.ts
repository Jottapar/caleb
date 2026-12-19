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
    // Solo cambia el encabezado: el inventario no se toca, así que no hace falta recargar los ítems
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] }),
  });
}
