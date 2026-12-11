import { Center, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { normalizeText } from "../../../shared/lib/normalizeText";
import {
  AccountsReceivableFilters,
  type PaymentFilter,
} from "../components/AccountsReceivableFilters";
import { AccountsReceivableTable } from "../components/AccountsReceivableTable";
import { DueDateDialog } from "../components/DueDateDialog";
import { PaymentDialog } from "../components/PaymentDialog";
import { PaymentSummaryDialog } from "../components/PaymentSummaryDialog";
import { ReceiptDetailDialog } from "../components/ReceiptDetailDialog";
import { useAccountsReceivable } from "../hooks/useAccountsReceivable";
import { isPaid } from "../receiptLabels";
import type { Receipt } from "../types";

// ¿El recibo cumple el estado de pago elegido? (historia 5f)
function matchesPago(receipt: Receipt, pago: PaymentFilter) {
  if (pago === "pendientes") return !isPaid(receipt);
  if (pago === "pagados") return isPaid(receipt);
  return true;
}

// Deja solo los recibos cuyo cliente y cuyo número contienen lo buscado (historia 5e) y que
// cumplen el estado de pago elegido (historia 5f)
function filterReceipts(
  receipts: Receipt[],
  cliente: string,
  numero: string,
  pago: PaymentFilter,
) {
  const clienteBuscado = normalizeText(cliente);
  const numeroBuscado = normalizeText(numero);
  return receipts.filter(
    (receipt) =>
      normalizeText(receipt.cliente_nombre).includes(clienteBuscado) &&
      normalizeText(receipt.numero).includes(numeroBuscado) &&
      matchesPago(receipt, pago),
  );
}

export function AccountsReceivablePage() {
  const accountsReceivable = useAccountsReceivable();
  const [viewingReceipt, setViewingReceipt] = useState<Receipt | null>(null);
  // El recibo cuyo resumen de pago está abierto (historia 5c); null si no hay ninguno
  const [summaryReceipt, setSummaryReceipt] = useState<Receipt | null>(null);
  // El recibo al que se le está registrando un abono (historia 6); null si no hay ninguno
  const [paymentReceipt, setPaymentReceipt] = useState<Receipt | null>(null);
  // El recibo al que se le está cambiando el vencimiento (historia 14); null si no hay ninguno
  const [dueDateReceipt, setDueDateReceipt] = useState<Receipt | null>(null);
  // Lo que se escribió en «Buscar cliente» (historia 5e)
  const [clienteFilter, setClienteFilter] = useState("");
  // Lo que se escribió en «Buscar número» (historia 5e)
  const [numeroFilter, setNumeroFilter] = useState("");
  // El estado de pago elegido (historia 5f); la pantalla abre en «Todos»
  const [pagoFilter, setPagoFilter] = useState<PaymentFilter>("todos");

  const filtered = filterReceipts(
    accountsReceivable.data ?? [],
    clienteFilter,
    numeroFilter,
    pagoFilter,
  );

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
        <AccountsReceivableFilters
          cliente={clienteFilter}
          onClienteChange={setClienteFilter}
          numero={numeroFilter}
          onNumeroChange={setNumeroFilter}
          pago={pagoFilter}
          onPagoChange={setPagoFilter}
        />
      )}

      {/* Hay cuentas, pero ninguna cumple los filtros (historias 5e y 5f) */}
      {accountsReceivable.data && accountsReceivable.data.length > 0 && filtered.length === 0 && (
        <Text color="fg.muted">No hay cuentas por cobrar que coincidan con los filtros</Text>
      )}

      {accountsReceivable.data && accountsReceivable.data.length > 0 && (
        <AccountsReceivableTable
          receipts={filtered}
          onView={setViewingReceipt}
          onPaymentSummary={setSummaryReceipt}
          onPayment={setPaymentReceipt}
          onDueDate={setDueDateReceipt}
        />
      )}

      {summaryReceipt && (
        <PaymentSummaryDialog receipt={summaryReceipt} onClose={() => setSummaryReceipt(null)} />
      )}

      {paymentReceipt && (
        <PaymentDialog receipt={paymentReceipt} onClose={() => setPaymentReceipt(null)} />
      )}

      {dueDateReceipt && (
        <DueDateDialog receipt={dueDateReceipt} onClose={() => setDueDateReceipt(null)} />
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
