import { Center, Heading, Spinner, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { normalizeText } from "../../../shared/lib/normalizeText";
import {
  useExpensesPayable,
  useCancelExpensePayment,
  useRegisterExpensePayment,
  type ExpensePayable,
} from "../../expenses";
import { AccountsPayableFilters, type PaymentFilter } from "../components/AccountsPayableFilters";
import { AccountsPayableTable } from "../components/AccountsPayableTable";
import { PurchaseInvoiceDetailDialog } from "../components/PurchaseInvoiceDetailDialog";
import { PaymentDialog } from "../components/PaymentDialog";
import { PaymentSummaryDialog } from "../components/PaymentSummaryDialog";
import { useAccountsPayable } from "../hooks/useAccountsPayable";
import { useCancelPurchasePayment } from "../hooks/useCancelPurchasePayment";
import { useRegisterPurchasePayment } from "../hooks/useRegisterPurchasePayment";
import { isPaid } from "../purchaseInvoiceLabels";
import type { PayableRow, PurchaseInvoice } from "../types";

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

// ¿La fila cumple el estado de pago elegido? (historia 9e)
function matchesPago(row: PayableRow, pago: PaymentFilter) {
  if (pago === "pendientes") return !isPaid(row);
  if (pago === "pagados") return isPaid(row);
  return true;
}

// Deja solo las filas cuyo nombre y cuyo número contienen lo buscado, y cuya fecha y cuyo
// vencimiento caen en sus rangos (las dos puntas incluidas). Desde la 9i alcanza también a los
// gastos, tal como salen; la 9l renombra los filtros y lo prueba.
function filterRows(rows: PayableRow[], filters: Filters) {
  const proveedorBuscado = normalizeText(filters.proveedor);
  const facturaBuscada = normalizeText(filters.factura);
  const { compraDesde, compraHasta, venceDesde, venceHasta } = filters;
  return rows.filter(
    (row) =>
      normalizeText(row.nombre).includes(proveedorBuscado) &&
      normalizeText(row.numero_documento).includes(facturaBuscada) &&
      (!compraDesde || row.fecha >= compraDesde) &&
      (!compraHasta || row.fecha <= compraHasta) &&
      (!venceDesde || row.fecha_vencimiento >= venceDesde) &&
      (!venceHasta || row.fecha_vencimiento <= venceHasta) &&
      matchesPago(row, filters.pago),
  );
}

function purchaseRow(compra: PurchaseInvoice): PayableRow {
  return {
    key: `compra-${compra.id}`,
    tipo: "Compra",
    nombre: compra.proveedor_nombre,
    numero_documento: compra.numero_documento,
    fecha: compra.fecha,
    fecha_vencimiento: compra.fecha_vencimiento,
    total: compra.total,
    saldo: compra.saldo,
    vencida: compra.vencida,
    created_at: compra.created_at,
    compra,
    gasto: null,
  };
}

function expenseRow(gasto: ExpensePayable): PayableRow {
  return {
    key: `gasto-${gasto.id}`,
    tipo: "Gasto",
    nombre: gasto.tercero_nombre,
    numero_documento: gasto.numero_documento,
    fecha: gasto.fecha,
    fecha_vencimiento: gasto.fecha_vencimiento,
    total: gasto.monto,
    saldo: gasto.saldo,
    vencida: gasto.vencido, // lo calcula el backend (historia 9k)
    created_at: gasto.created_at,
    compra: null,
    gasto,
  };
}

// ¿La fila `a` va antes que `b`? La fecha más reciente primero y, si empatan, la última registrada.
// Las fechas "AAAA-MM-DD" se comparan como texto; la hora de registro, como instante.
function goesFirst(a: PayableRow, b: PayableRow) {
  if (a.fecha !== b.fecha) return a.fecha > b.fecha;
  return new Date(a.created_at).getTime() > new Date(b.created_at).getTime();
}

// Intercala compras y gastos (historia 9i). Las dos listas ya llegan ordenadas del backend, así
// que en cada paso basta tomar la que vaya primero entre la siguiente de cada una; el orden propio
// de cada lista se respeta.
function mergeRows(compras: PayableRow[], gastos: PayableRow[]) {
  const merged: PayableRow[] = [];
  let i = 0;
  let j = 0;
  while (i < compras.length && j < gastos.length) {
    if (goesFirst(gastos[j], compras[i])) merged.push(gastos[j++]);
    else merged.push(compras[i++]);
  }
  // Lo que sobre de una de las dos ya está en orden
  return [...merged, ...compras.slice(i), ...gastos.slice(j)];
}

// «Cuentas por pagar» (historia 9): las compras a crédito y, desde la 9i, los gastos a crédito
export function AccountsPayablePage() {
  const accountsPayable = useAccountsPayable();
  const expensesPayable = useExpensesPayable();
  const registerPurchasePayment = useRegisterPurchasePayment();
  const registerExpensePayment = useRegisterExpensePayment();
  const cancelPurchasePayment = useCancelPurchasePayment();
  const cancelExpensePayment = useCancelExpensePayment();
  // La compra cuyo detalle está abierto; null si no hay ninguno
  const [viewingPurchase, setViewingPurchase] = useState<PurchaseInvoice | null>(null);
  // La compra cuyo resumen de pago está abierto (historia 9c); null si no hay ninguna
  // Se guarda solo el id: el resumen se busca en la lista recién cargada, para que muestre los
  // datos nuevos después de quitar un abono (historia 9o) sin cerrarse
  const [summaryPurchaseId, setSummaryPurchaseId] = useState<number | null>(null);
  // La compra a la que se le está registrando un abono (historia 9b); null si no hay ninguna
  const [paymentPurchase, setPaymentPurchase] = useState<PurchaseInvoice | null>(null);
  // El gasto cuyo resumen de pago está abierto (historia 9m); null si no hay ninguno
  const [summaryExpenseId, setSummaryExpenseId] = useState<number | null>(null);
  // El gasto al que se le está registrando un abono (historia 9j); null si no hay ninguno
  const [paymentExpense, setPaymentExpense] = useState<ExpensePayable | null>(null);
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

  // El resumen abierto, buscado en la lista recién cargada por su id (historia 9o)
  const summaryPurchase =
    accountsPayable.data?.find((compra) => compra.id === summaryPurchaseId) ?? null;
  const summaryExpense =
    expensesPayable.data?.find((gasto) => gasto.id === summaryExpenseId) ?? null;

  // Al cerrar el resumen se limpia la petición de quitar, para que su error no aparezca en otro
  function closePurchaseSummary() {
    cancelPurchasePayment.reset();
    setSummaryPurchaseId(null);
  }

  function closeExpenseSummary() {
    cancelExpensePayment.reset();
    setSummaryExpenseId(null);
  }

  // La petición del abono vive en la página: al cerrar se limpia, para que el error de un abono
  // fallido no aparezca al abrir la ventana de otra compra o de otro gasto
  function closePurchasePayment() {
    registerPurchasePayment.reset();
    setPaymentPurchase(null);
  }

  function closeExpensePayment() {
    registerExpensePayment.reset();
    setPaymentExpense(null);
  }

  // Mientras alguna de las dos listas carga, se espera; si falla cualquiera, la pantalla lo dice
  const isPending = accountsPayable.isPending || expensesPayable.isPending;
  const isError = accountsPayable.isError || expensesPayable.isError;
  // Solo con las dos listas: sin una de ellas, «no tienes cuentas» podría ser falso
  const rows =
    accountsPayable.data && expensesPayable.data
      ? mergeRows(accountsPayable.data.map(purchaseRow), expensesPayable.data.map(expenseRow))
      : null;

  const filtered = filterRows(rows ?? [], {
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

      {isPending && !isError && (
        <Center py="8">
          <Spinner />
        </Center>
      )}

      {isError && (
        <Text color="fg.error">No pudimos cargar las cuentas por pagar. Intenta de nuevo.</Text>
      )}

      {rows && rows.length === 0 && (
        <Text color="fg.muted">No tienes cuentas por pagar pendientes.</Text>
      )}

      {rows && rows.length > 0 && (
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
      {rows && rows.length > 0 && filtered.length === 0 && (
        <Text color="fg.muted">No hay cuentas por pagar que coincidan con los filtros</Text>
      )}

      {/* Sin coincidencias no se muestra la tabla: quedaría solo con los encabezados */}
      {filtered.length > 0 && (
        <AccountsPayableTable
          rows={filtered}
          onView={setViewingPurchase}
          onPaymentSummary={(compra) => setSummaryPurchaseId(compra.id)}
          onPayment={setPaymentPurchase}
          onExpensePayment={setPaymentExpense}
          onExpenseSummary={(gasto) => setSummaryExpenseId(gasto.id)}
        />
      )}

      {summaryPurchase && (
        <PaymentSummaryDialog
          title={`Resumen de pago ${summaryPurchase.numero_documento}`}
          tercero={`Proveedor: ${summaryPurchase.proveedor_nombre}`}
          total={summaryPurchase.total}
          pagado={summaryPurchase.pagado}
          saldo={summaryPurchase.saldo}
          pagos={summaryPurchase.pagos}
          onRemove={(paymentId, onRemoved) =>
            cancelPurchasePayment.mutate(
              { purchaseInvoiceId: summaryPurchase.id, paymentId },
              { onSuccess: onRemoved },
            )
          }
          isRemoving={cancelPurchasePayment.isPending}
          removeError={cancelPurchasePayment.error}
          onRemoveReset={cancelPurchasePayment.reset}
          onClose={closePurchaseSummary}
        />
      )}

      {paymentPurchase && (
        <PaymentDialog
          title={`Abono a la compra ${paymentPurchase.numero_documento}`}
          saldo={paymentPurchase.saldo}
          cuenta={paymentPurchase.proveedor_cuenta}
          isPending={registerPurchasePayment.isPending}
          error={registerPurchasePayment.error}
          onSubmit={(pago) =>
            registerPurchasePayment.mutate(
              { purchaseInvoiceId: paymentPurchase.id, ...pago },
              { onSuccess: closePurchasePayment },
            )
          }
          onClose={closePurchasePayment}
        />
      )}

      {/* El mismo resumen, para un gasto (historia 9m) */}
      {summaryExpense && (
        <PaymentSummaryDialog
          title={`Resumen de pago ${summaryExpense.numero_documento}`}
          tercero={`Acreedor: ${summaryExpense.tercero_nombre}`}
          total={summaryExpense.monto}
          pagado={summaryExpense.pagado}
          saldo={summaryExpense.saldo}
          pagos={summaryExpense.pagos}
          onRemove={(paymentId, onRemoved) =>
            cancelExpensePayment.mutate(
              { expenseId: summaryExpense.id, paymentId },
              { onSuccess: onRemoved },
            )
          }
          isRemoving={cancelExpensePayment.isPending}
          removeError={cancelExpensePayment.error}
          onRemoveReset={cancelExpensePayment.reset}
          onClose={closeExpenseSummary}
        />
      )}

      {/* La misma ventana, para un gasto (historia 9j) */}
      {paymentExpense && (
        <PaymentDialog
          title={`Abono al gasto ${paymentExpense.numero_documento}`}
          saldo={paymentExpense.saldo}
          cuenta={paymentExpense.acreedor_cuenta}
          isPending={registerExpensePayment.isPending}
          error={registerExpensePayment.error}
          onSubmit={(pago) =>
            registerExpensePayment.mutate(
              { expenseId: paymentExpense.id, ...pago },
              { onSuccess: closeExpensePayment },
            )
          }
          onClose={closeExpensePayment}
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
