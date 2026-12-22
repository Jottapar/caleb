import { Center, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { normalizeText } from "../../../shared/lib/normalizeText";
import { AccountsPayableFilters, type PaymentFilter } from "../components/AccountsPayableFilters";
import { AccountsPayableTable } from "../components/AccountsPayableTable";
import { PurchaseInvoiceDetailDialog } from "../components/PurchaseInvoiceDetailDialog";
import { PurchasePaymentDialog } from "../components/PurchasePaymentDialog";
import { PurchasePaymentSummaryDialog } from "../components/PurchasePaymentSummaryDialog";
import { useAccountsPayable } from "../hooks/useAccountsPayable";
import { isPaid } from "../purchaseInvoiceLabels";
import type { PurchaseInvoice } from "../types";

// Lo elegido en los filtros de la pantalla (historia 9d). "" significa sin filtro. Las fechas van
// como "AAAA-MM-DD": así se comparan como texto, igual que en Compras.
type Filters = {
  proveedor: string;
  factura: string;
  compraDesde: string;
  compraHasta: string;
  venceDesde: string;
  venceHasta: string;
  pago: PaymentFilter;
};

// ¿La compra cumple el estado de pago elegido? (historia 9e)
function matchesPago(compra: PurchaseInvoice, pago: PaymentFilter) {
  if (pago === "pendientes") return !isPaid(compra);
  if (pago === "pagados") return isPaid(compra);
  return true;
}

// Deja solo las compras cuyo proveedor y cuyo número contienen lo buscado, y cuya fecha y cuyo
// vencimiento caen en sus rangos (las dos puntas incluidas)
function filterPurchases(compras: PurchaseInvoice[], filters: Filters) {
  const proveedorBuscado = normalizeText(filters.proveedor);
  const facturaBuscada = normalizeText(filters.factura);
  const { compraDesde, compraHasta, venceDesde, venceHasta } = filters;
  return compras.filter(
    (compra) =>
      normalizeText(compra.proveedor_nombre).includes(proveedorBuscado) &&
      normalizeText(compra.numero_documento).includes(facturaBuscada) &&
      (!compraDesde || compra.fecha >= compraDesde) &&
      (!compraHasta || compra.fecha <= compraHasta) &&
      (!venceDesde || compra.fecha_vencimiento >= venceDesde) &&
      (!venceHasta || compra.fecha_vencimiento <= venceHasta) &&
      matchesPago(compra, filters.pago),
  );
}

// «Cuentas por pagar» (historia 9): las compras a crédito que todavía se deben
export function AccountsPayablePage() {
  const accountsPayable = useAccountsPayable();
  // La compra cuyo detalle está abierto; null si no hay ninguno
  const [viewingPurchase, setViewingPurchase] = useState<PurchaseInvoice | null>(null);
  // La compra cuyo resumen de pago está abierto (historia 9c); null si no hay ninguna
  const [summaryPurchase, setSummaryPurchase] = useState<PurchaseInvoice | null>(null);
  // La compra a la que se le está registrando un abono (historia 9b); null si no hay ninguna
  const [paymentPurchase, setPaymentPurchase] = useState<PurchaseInvoice | null>(null);
  // Lo que se escribió en «Buscar proveedor» (historia 9d)
  const [proveedorFilter, setProveedorFilter] = useState("");
  // Lo que se escribió en «Buscar factura» (historia 9d)
  const [facturaFilter, setFacturaFilter] = useState("");
  // El rango de la fecha de la compra (historia 9d)
  const [compraDesdeFilter, setCompraDesdeFilter] = useState("");
  const [compraHastaFilter, setCompraHastaFilter] = useState("");
  // El rango del vencimiento (historia 9d)
  const [venceDesdeFilter, setVenceDesdeFilter] = useState("");
  const [venceHastaFilter, setVenceHastaFilter] = useState("");
  // El estado de pago elegido (historia 9e); la pantalla abre en «Todos»
  const [pagoFilter, setPagoFilter] = useState<PaymentFilter>("todos");

  const filtered = filterPurchases(accountsPayable.data ?? [], {
    proveedor: proveedorFilter,
    factura: facturaFilter,
    compraDesde: compraDesdeFilter,
    compraHasta: compraHastaFilter,
    venceDesde: venceDesdeFilter,
    venceHasta: venceHastaFilter,
    pago: pagoFilter,
  });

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
        <AccountsPayableFilters
          proveedor={proveedorFilter}
          onProveedorChange={setProveedorFilter}
          factura={facturaFilter}
          onFacturaChange={setFacturaFilter}
          compraDesde={compraDesdeFilter}
          onCompraDesdeChange={setCompraDesdeFilter}
          compraHasta={compraHastaFilter}
          onCompraHastaChange={setCompraHastaFilter}
          venceDesde={venceDesdeFilter}
          onVenceDesdeChange={setVenceDesdeFilter}
          venceHasta={venceHastaFilter}
          onVenceHastaChange={setVenceHastaFilter}
          pago={pagoFilter}
          onPagoChange={setPagoFilter}
        />
      )}

      {/* Hay cuentas, pero ninguna cumple los filtros (historia 9d) */}
      {accountsPayable.data && accountsPayable.data.length > 0 && filtered.length === 0 && (
        <Text color="fg.muted">No hay cuentas por pagar que coincidan con los filtros</Text>
      )}

      {/* Sin coincidencias no se muestra la tabla: quedaría solo con los encabezados */}
      {filtered.length > 0 && (
        <AccountsPayableTable
          purchaseInvoices={filtered}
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
