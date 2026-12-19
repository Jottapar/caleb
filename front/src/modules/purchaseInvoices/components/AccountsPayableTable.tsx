import { Button, HStack, Table } from "@chakra-ui/react";

import { formatCop } from "../../../shared/lib/formatters";
import type { PurchaseInvoice } from "../types";

type Props = {
  purchaseInvoices: PurchaseInvoice[];
  onView: (purchaseInvoice: PurchaseInvoice) => void;
  onPaymentSummary: (purchaseInvoice: PurchaseInvoice) => void;
};

// Tabla propia de Cuentas por pagar (historia 9): la 9c, la 9b y la 14b le agregan botones que la
// tabla de Compras no usa. Sin «Condición» ni «Estado»: todas serían «Crédito» y «Activa».
export function AccountsPayableTable({ purchaseInvoices, onView, onPaymentSummary }: Props) {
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
          <Table.ColumnHeader></Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {purchaseInvoices.map((compra) => (
          <Table.Row key={compra.id}>
            <Table.Cell>{compra.numero_documento}</Table.Cell>
            <Table.Cell>{compra.proveedor_nombre}</Table.Cell>
            <Table.Cell>{compra.fecha}</Table.Cell>
            <Table.Cell>{compra.fecha_vencimiento}</Table.Cell>
            <Table.Cell>{formatCop(compra.total)}</Table.Cell>
            <Table.Cell>{formatCop(compra.saldo)}</Table.Cell>
            <Table.Cell>
              <HStack gap="1">
                <Button size="sm" variant="ghost" onClick={() => onView(compra)}>
                  Ver
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onPaymentSummary(compra)}>
                  Resumen de pago
                </Button>
              </HStack>
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table.Root>
  );
}
