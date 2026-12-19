import { Badge, Button, HStack, Table } from "@chakra-ui/react";

import { formatCop } from "../../../shared/lib/formatters";
import { isPaid } from "../purchaseInvoiceLabels";
import type { PurchaseInvoice } from "../types";

type Props = {
  purchaseInvoices: PurchaseInvoice[];
  onView: (purchaseInvoice: PurchaseInvoice) => void;
  onPaymentSummary: (purchaseInvoice: PurchaseInvoice) => void;
  onPayment: (purchaseInvoice: PurchaseInvoice) => void;
};

// Tabla propia de Cuentas por pagar (historia 9): la 9c y la 9b le agregan botones que la tabla de
// Compras no usa. Sin «Condición» ni «Estado»: todas serían «Crédito» y «Activa».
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
  purchaseInvoices,
  onView,
  onPaymentSummary,
  onPayment,
}: Props) {
  return (
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>Número de factura</Table.ColumnHeader>
          <Table.ColumnHeader>Proveedor</Table.ColumnHeader>
          <Table.ColumnHeader>Fecha</Table.ColumnHeader>
          <Table.ColumnHeader>Vencimiento</Table.ColumnHeader>
          <Table.ColumnHeader>Total</Table.ColumnHeader>
          <Table.ColumnHeader>Deuda</Table.ColumnHeader>
          <Table.ColumnHeader>Pago</Table.ColumnHeader>
          <Table.ColumnHeader></Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {purchaseInvoices.map((compra) => {
          const pagada = isPaid(compra);
          return (
            <Table.Row key={compra.id}>
              <Table.Cell>{compra.numero_documento}</Table.Cell>
              <Table.Cell>{compra.proveedor_nombre}</Table.Cell>
              <Table.Cell>{compra.fecha}</Table.Cell>
              {/* Una vencida muestra su fecha en rojo (historia 9g) */}
              <Table.Cell color={compra.vencida ? "fg.error" : undefined}>
                {compra.fecha_vencimiento}
              </Table.Cell>
              <Table.Cell>{formatCop(compra.total)}</Table.Cell>
              <Table.Cell>{formatCop(compra.saldo)}</Table.Cell>
              <Table.Cell>
                <Badge colorPalette={pagoColor(pagada, compra.vencida)}>
                  {pagoLabel(pagada, compra.vencida)}
                </Badge>
              </Table.Cell>
              <Table.Cell>
                <HStack gap="1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onView(compra)}
                  >
                    Ver
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onPaymentSummary(compra)}
                  >
                    Resumen de pago
                  </Button>
                  {/* Una compra pagada ya no se abona */}
                  {!pagada && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onPayment(compra)}
                    >
                      Abono
                    </Button>
                  )}
                </HStack>
              </Table.Cell>
            </Table.Row>
          );
        })}
      </Table.Body>
    </Table.Root>
  );
}
