import { Center, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { AccountsPayableTable } from "../components/AccountsPayableTable";
import { PurchaseInvoiceDetailDialog } from "../components/PurchaseInvoiceDetailDialog";
import { PurchasePaymentDialog } from "../components/PurchasePaymentDialog";
import { PurchasePaymentSummaryDialog } from "../components/PurchasePaymentSummaryDialog";
import { useAccountsPayable } from "../hooks/useAccountsPayable";
import type { PurchaseInvoice } from "../types";

// «Cuentas por pagar» (historia 9): las compras a crédito que todavía se deben
export function AccountsPayablePage() {
  const accountsPayable = useAccountsPayable();
  // La compra cuyo detalle está abierto; null si no hay ninguno
  const [viewingPurchase, setViewingPurchase] = useState<PurchaseInvoice | null>(null);
  // La compra cuyo resumen de pago está abierto (historia 9c); null si no hay ninguna
  const [summaryPurchase, setSummaryPurchase] = useState<PurchaseInvoice | null>(null);
  // La compra a la que se le está registrando un abono (historia 9b); null si no hay ninguna
  const [paymentPurchase, setPaymentPurchase] = useState<PurchaseInvoice | null>(null);

  return (
    <Stack gap="6">
      <Heading size="xl">Cuentas por pagar</Heading>

      {accountsPayable.isPending && (
        <Center py="8">
          <Spinner />
        </Center>
      )}

      {accountsPayable.isError && (
        <Text color="fg.error">No pudimos cargar las cuentas por pagar. Intenta de nuevo.</Text>
      )}

      {accountsPayable.data && accountsPayable.data.length === 0 && (
        <Text color="fg.muted">No tienes cuentas por pagar pendientes.</Text>
      )}

      {accountsPayable.data && accountsPayable.data.length > 0 && (
        <AccountsPayableTable
          purchaseInvoices={accountsPayable.data}
          onView={setViewingPurchase}
          onPaymentSummary={setSummaryPurchase}
          onPayment={setPaymentPurchase}
        />
      )}

      {summaryPurchase && (
        <PurchasePaymentSummaryDialog
          purchaseInvoice={summaryPurchase}
          onClose={() => setSummaryPurchase(null)}
        />
      )}

      {paymentPurchase && (
        <PurchasePaymentDialog
          purchaseInvoice={paymentPurchase}
          onClose={() => setPaymentPurchase(null)}
        />
      )}

      {/* El mismo detalle de Compras: solo muestra, sin acciones */}
      {viewingPurchase && (
        <PurchaseInvoiceDetailDialog
          purchaseInvoice={viewingPurchase}
          onClose={() => setViewingPurchase(null)}
        />
      )}
    </Stack>
  );
}
