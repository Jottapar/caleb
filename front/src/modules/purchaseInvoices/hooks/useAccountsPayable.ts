import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { PurchaseInvoice } from "../types";

// Las compras a crédito que se deben (historia 9), ya ordenadas por el backend: la más reciente
// primero. La clave empieza por "purchase-invoices": al registrar, editar o cancelar una compra,
// invalidar esa clave refresca también esta lista.
export function useAccountsPayable() {
  return useQuery({
    queryKey: ["purchase-invoices", "accounts-payable"],
    queryFn: () =>
      api
        .get<PurchaseInvoice[]>("/purchase-invoices/accounts-payable")
        .then((response) => response.data),
  });
}
