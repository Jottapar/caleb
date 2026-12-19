import { Button, Dialog, Stack, Table, Text } from "@chakra-ui/react";

import { formatCop } from "../../../shared/lib/formatters";
import type { PurchaseInvoice } from "../types";

type Props = {
  purchaseInvoice: PurchaseInvoice;
  onClose: () => void;
};

// Resumen de pago de una cuenta por pagar (historia 9c). Lo pagado, la deuda y lo que falta
// después de cada abono los calcula el backend: aquí solo se muestran.
export function PurchasePaymentSummaryDialog({ purchaseInvoice, onClose }: Props) {
  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Resumen de pago {purchaseInvoice.numero_documento}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack gap="4">
              <Stack gap="1">
                <Text>Proveedor: {purchaseInvoice.proveedor_nombre}</Text>
                <Text>Total: {formatCop(purchaseInvoice.total)}</Text>
              </Stack>

              {purchaseInvoice.pagos.length === 0 ? (
                <Text color="fg.muted">Todavía no hay abonos.</Text>
              ) : (
                <Table.Root size="sm">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeader>Fecha</Table.ColumnHeader>
                      <Table.ColumnHeader>Abono</Table.ColumnHeader>
                      <Table.ColumnHeader>Falta</Table.ColumnHeader>
                      <Table.ColumnHeader>Medio</Table.ColumnHeader>
                      <Table.ColumnHeader>Referencia</Table.ColumnHeader>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {/* El backend no manda id del pago: la posición basta, la lista no se reordena */}
                    {purchaseInvoice.pagos.map((pago, index) => (
                      <Table.Row key={index}>
                        <Table.Cell>{pago.fecha}</Table.Cell>
                        <Table.Cell>{formatCop(pago.monto)}</Table.Cell>
                        <Table.Cell>{formatCop(pago.falta)}</Table.Cell>
                        {/* El número de cuenta solo va si se pagó desde la cuenta del proveedor (historia 9f) */}
                        <Table.Cell>
                          {pago.numero_cuenta ? `${pago.medio} · ${pago.numero_cuenta}` : pago.medio}
                        </Table.Cell>
                        <Table.Cell>{pago.referencia}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
              )}

              <Stack gap="1">
                <Text>Pagado: {formatCop(purchaseInvoice.pagado)}</Text>
                <Text fontWeight="bold">Deuda: {formatCop(purchaseInvoice.saldo)}</Text>
              </Stack>
            </Stack>
          </Dialog.Body>
          <Dialog.Footer>
            <Button variant="outline" onClick={onClose}>
              Cerrar
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
