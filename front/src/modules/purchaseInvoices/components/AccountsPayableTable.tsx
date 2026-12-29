import { Badge, Button, HStack, Table } from "@chakra-ui/react";

import { formatCop } from "../../../shared/lib/formatters";
import { isPaid } from "../purchaseInvoiceLabels";
import type { ExpensePayable } from "../../expenses";
import type { PayableRow, PurchaseInvoice } from "../types";

type Props = {
  rows: PayableRow[];
  onView: (purchaseInvoice: PurchaseInvoice) => void;
  onPaymentSummary: (purchaseInvoice: PurchaseInvoice) => void;
  onPayment: (purchaseInvoice: PurchaseInvoice) => void;
  onExpensePayment: (expense: ExpensePayable) => void;
  onExpenseSummary: (expense: ExpensePayable) => void;
};

// Tabla propia de Cuentas por pagar (historia 9): la 9c y la 9b le agregan botones que la tabla de
// Compras no usa. Sin «Condición» ni «Estado»: todas serían «Crédito» y «Activa».
// Desde la 9i trae compras y gastos: «Tipo» dice cuál es. Un gasto lleva «Resumen de pago»
// (historia 9m) y, si está pendiente, «Abono» (historia 9j). «Ver» no existe para gastos.
// La columna «Pago» dice si ya se pagó todo (historia 9b), con la regla de `isPaid`.
// «Vencido» en rojo reemplaza a «Pendiente» en naranja (historia 9g). Una pagada nunca llega vencida.
function pagoLabel(pagada: boolean, vencida: boolean) {
  if (pagada) return "Pagado";
  return vencida ? "Vencido" : "Pendiente";
}

function pagoColor(pagada: boolean, vencida: boolean) {
  if (pagada) return "green";
  return vencida ? "red" : "orange";
}

export function AccountsPayableTable({
  rows,
  onView,
  onPaymentSummary,
  onPayment,
  onExpensePayment,
  onExpenseSummary,
}: Props) {
  return (
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>Número de factura</Table.ColumnHeader>
          <Table.ColumnHeader>Tipo</Table.ColumnHeader>
          <Table.ColumnHeader>Proveedor / Acreedor</Table.ColumnHeader>
          <Table.ColumnHeader>Fecha</Table.ColumnHeader>
          <Table.ColumnHeader>Vencimiento</Table.ColumnHeader>
          <Table.ColumnHeader>Total</Table.ColumnHeader>
          <Table.ColumnHeader>Deuda</Table.ColumnHeader>
          <Table.ColumnHeader>Pago</Table.ColumnHeader>
          <Table.ColumnHeader></Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {rows.map((row) => {
          const pagada = isPaid(row);
          const { compra, gasto } = row;
          return (
            <Table.Row key={row.key}>
              <Table.Cell>{row.numero_documento}</Table.Cell>
              <Table.Cell>{row.tipo}</Table.Cell>
              <Table.Cell>{row.nombre}</Table.Cell>
              <Table.Cell>{row.fecha}</Table.Cell>
              {/* Una vencida muestra su fecha en rojo (historia 9g) */}
              <Table.Cell color={row.vencida ? "fg.error" : undefined}>
                {row.fecha_vencimiento}
              </Table.Cell>
              <Table.Cell>{formatCop(row.total)}</Table.Cell>
              <Table.Cell>{formatCop(row.saldo)}</Table.Cell>
              <Table.Cell>
                <Badge colorPalette={pagoColor(pagada, row.vencida)}>
                  {pagoLabel(pagada, row.vencida)}
                </Badge>
              </Table.Cell>
              <Table.Cell>
                {gasto && (
                  <HStack gap="1">
                    <Button size="sm" variant="ghost" onClick={() => onExpenseSummary(gasto)}>
                      Resumen de pago
                    </Button>
                    {/* Un gasto pagado ya no se abona */}
                    {!pagada && (
                      <Button size="sm" variant="ghost" onClick={() => onExpensePayment(gasto)}>
                        Abono
                      </Button>
                    )}
                  </HStack>
                )}
                {compra && (
                  <HStack gap="1">
                    <Button size="sm" variant="ghost" onClick={() => onView(compra)}>
                      Ver
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onPaymentSummary(compra)}>
                      Resumen de pago
                    </Button>
                    {/* Una compra pagada ya no se abona */}
                    {!pagada && (
                      <Button size="sm" variant="ghost" onClick={() => onPayment(compra)}>
                        Abono
                      </Button>
                    )}
                  </HStack>
                )}
              </Table.Cell>
            </Table.Row>
          );
        })}
      </Table.Body>
    </Table.Root>
  );
}
