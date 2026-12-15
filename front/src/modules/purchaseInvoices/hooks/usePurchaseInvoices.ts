import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { PurchaseInvoice } from "../types";

// Las compras de la empresa, ya ordenadas por el backend: la más reciente primero
export function usePurchaseInvoices() {
  return useQuery({
    queryKey: ["purchase-invoices"],
    queryFn: () =>
      api
        .get<PurchaseInvoice[]>("/purchase-invoices")
        .then((response) => response.data),
  });
}
