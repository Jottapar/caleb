import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { PurchaseInvoice, PurchaseInvoiceCreate } from "../types";

export function useCreatePurchaseInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: PurchaseInvoiceCreate) =>
      api
        .post<PurchaseInvoice>("/purchase-invoices", {
          tercero_id: data.terceroId,
          numero_documento: data.numeroDocumento,
          condicion: data.condicion,
          fecha_vencimiento:
            data.condicion === "credito" ? data.fechaVencimiento : undefined,
          notas: data.notas,
          impuestos_total: data.impuestosTotal,
          // Solo si hay: una compra sin ítems nuevos se envía como antes de la 8g
          items_nuevos: data.itemsNuevos.length ? data.itemsNuevos : undefined,
          lineas: data.lineas.map((linea) => ({
            // Un ítem nuevo no tiene id todavía: va su posición en items_nuevos (-1 → 0)
            ...(linea.itemId < 0
              ? { item_nuevo: -linea.itemId - 1 }
              : { item_id: linea.itemId }),
            cantidad: linea.cantidad,
            unidad: linea.unidad,
            costo_unitario: linea.costoUnitario,
          })),
        })
        .then((response) => response.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-invoices"] });
      // la compra sube las existencias: las de /items quedan obsoletas
      queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });
}
