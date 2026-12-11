import { Center, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { AccountsReceivableTable } from "../components/AccountsReceivableTable";
import { PaymentSummaryDialog } from "../components/PaymentSummaryDialog";
import { ReceiptDetailDialog } from "../components/ReceiptDetailDialog";
import { useAccountsReceivable } from "../hooks/useAccountsReceivable";
import type { Receipt } from "../types";

export function AccountsReceivablePage() {
  const accountsReceivable = useAccountsReceivable();
  const [viewingReceipt, setViewingReceipt] = useState<Receipt | null>(null);
  // El recibo cuyo resumen de pago está abierto (historia 5c); null si no hay ninguno
  const [summaryReceipt, setSummaryReceipt] = useState<Receipt | null>(null);

  return (
    <Stack gap="6">
      <Heading size="xl">Cuentas por cobrar</Heading>

      {accountsReceivable.isPending && (
        <Center py="8">
          <Spinner />
        </Center>
      )}

      {accountsReceivable.isError && (
        <Text color="fg.error">No pudimos cargar las cuentas por cobrar. Intenta de nuevo.</Text>
      )}

      {accountsReceivable.data && accountsReceivable.data.length === 0 && (
        <Text color="fg.muted">No tienes cuentas por cobrar pendientes.</Text>
      )}

      {accountsReceivable.data && accountsReceivable.data.length > 0 && (
        <AccountsReceivableTable
          receipts={accountsReceivable.data}
          onView={setViewingReceipt}
          onPaymentSummary={setSummaryReceipt}
        />
      )}

      {summaryReceipt && (
        <PaymentSummaryDialog receipt={summaryReceipt} onClose={() => setSummaryReceipt(null)} />
      )}

      {viewingReceipt && (
        <ReceiptDetailDialog
          receipt={viewingReceipt}
          clienteNombre={viewingReceipt.cliente_nombre}
          onClose={() => setViewingReceipt(null)}
        />
      )}
    </Stack>
  );
}
