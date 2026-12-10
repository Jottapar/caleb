import { Button, Dialog, HStack, Stack, Table, Text } from "@chakra-ui/react";

import { formatQuantity } from "../../../shared/lib/formatters";
import { formatMargin } from "../margin";
import { estadoLabel } from "../receiptLabels";
import type { Receipt } from "../types";

type Props = {
  receipt: Receipt;
  clienteNombre: string;
  onClose: () => void;
  onCancelRequest?: () => void;
};

export function ReceiptDetailDialog({
  receipt,
  clienteNombre,
  onClose,
  onCancelRequest,
}: Props) {
  return (
    // Ancha: la tabla lleva siete columnas desde que muestra el costo y el margen (historia 4j)
    <Dialog.Root
      open
      size="xl"
      onOpenChange={(details) => !details.open && onClose()}
    >
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Recibo {receipt.numero}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack gap="4">
              <Stack gap="1">
                <Text>Cliente: {clienteNombre}</Text>
                <Text>Fecha: {receipt.fecha}</Text>
                <Text>Estado: {estadoLabel(receipt.estado)}</Text>
              </Stack>

              <Table.ScrollArea>
                <Table.Root>
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeader>Producto</Table.ColumnHeader>
                      <Table.ColumnHeader>Cantidad</Table.ColumnHeader>
                      <Table.ColumnHeader>Precio</Table.ColumnHeader>
                      <Table.ColumnHeader>Total</Table.ColumnHeader>
                      <Table.ColumnHeader>Costo unitario</Table.ColumnHeader>
                      <Table.ColumnHeader>Costo total</Table.ColumnHeader>
                      <Table.ColumnHeader>Margen</Table.ColumnHeader>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {/* El costo y el margen son los del momento de la venta: los trae el backend */}
                    {[
                      ...receipt.lineas.map((linea) => ({
                        ...linea,
                        key: `item-${linea.id}`,
                        nombre: linea.descripcion,
                      })),
                      ...receipt.lineas_fichas.map((linea) => ({
                        ...linea,
                        key: `ficha-${linea.id}`,
                        nombre: `${linea.descripcion} (ficha)`,
                      })),
                    ].map((linea) => (
                      <Table.Row key={linea.key}>
                        <Table.Cell>{linea.nombre}</Table.Cell>
                        {/* "1.0000" → "1" y "1.2300" → "1,23" */}
                        <Table.Cell>
                          {formatQuantity(linea.cantidad)}
                        </Table.Cell>
                        <Table.Cell>{linea.precio_unitario}</Table.Cell>
                        <Table.Cell>{linea.total_linea}</Table.Cell>
                        <Table.Cell
                          aria-label={`Costo unitario de ${linea.descripcion}`}
                        >
                          {linea.costo_unitario}
                        </Table.Cell>
                        <Table.Cell
                          aria-label={`Costo total de ${linea.descripcion}`}
                        >
                          {linea.costo_total}
                        </Table.Cell>
                        <Table.Cell
                          aria-label={`Margen de ${linea.descripcion}`}
                        >
                          {formatMargin(linea.margen)}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
              </Table.ScrollArea>

              <Stack gap="1">
                <Text>Subtotal: {receipt.subtotal}</Text>
                <Text>Impuesto: {receipt.impuestos_total}</Text>
                <Text fontWeight="bold">Total: {receipt.total}</Text>
                <Text>Costo total: {receipt.costo_total}</Text>
                <Text>Margen total: {formatMargin(receipt.margen)}</Text>
              </Stack>
            </Stack>
          </Dialog.Body>
          <Dialog.Footer>
            <HStack>
              <Button variant="outline" onClick={onClose}>
                Cerrar
              </Button>
              {/* Se cancela un recibo emitido, sea de contado o a crédito */}
              {onCancelRequest && receipt.estado === "emitido" && (
                <Button
                  colorPalette="red"
                  variant="outline"
                  onClick={onCancelRequest}
                >
                  Cancelar recibo
                </Button>
              )}
            </HStack>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
