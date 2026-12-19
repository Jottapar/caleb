import {
  Badge,
  Dialog,
  HStack,
  Stack,
  Table,
  Text,
} from "@chakra-ui/react";

import { condicionLabel } from "../../../shared/lib/conditionLabel";
import { formatCop } from "../../../shared/lib/formatters";
import {
  estadoColor,
  estadoLabel,
  quantityLabel,
} from "../purchaseInvoiceLabels";
import type { PurchaseInvoice } from "../types";

type Props = {
  purchaseInvoice: PurchaseInvoice;
  onClose: () => void;
};

// El detalle de una compra (historia 8i). Muestra lo que se copió al comprar: no depende de cómo
// estén hoy el producto o el proveedor. Solo muestra: las acciones van en la fila de la lista
// (2026-12-19).
export function PurchaseInvoiceDetailDialog({ purchaseInvoice, onClose }: Props) {
  return (
    <Dialog.Root
      open
      size="xl"
      onOpenChange={(details) => !details.open && onClose()}
    >
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>
              Compra {purchaseInvoice.numero_documento}
            </Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack gap="1">
              <HStack>
                <Text>Estado:</Text>
                <Badge colorPalette={estadoColor(purchaseInvoice.estado)}>
                  {estadoLabel(purchaseInvoice.estado)}
                </Badge>
              </HStack>
              <Text>Proveedor: {purchaseInvoice.proveedor_nombre}</Text>
              <Text>Fecha: {purchaseInvoice.fecha}</Text>
              <Text>
                Condición: {condicionLabel(purchaseInvoice.condicion)}
              </Text>
              {/* De contado vence el mismo día de la compra: no aporta nada mostrarlo */}
              {purchaseInvoice.condicion === "credito" && (
                <Text>Vencimiento: {purchaseInvoice.fecha_vencimiento}</Text>
              )}
              {/* Sin notas ('' en la base), la línea no aporta nada */}
              {purchaseInvoice.notas && (
                <Text>Notas: {purchaseInvoice.notas}</Text>
              )}
            </Stack>
            <Table.Root size="sm" my="4">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeader>Ítem</Table.ColumnHeader>
                  <Table.ColumnHeader>Cantidad</Table.ColumnHeader>
                  <Table.ColumnHeader>Costo unitario</Table.ColumnHeader>
                  <Table.ColumnHeader>Total</Table.ColumnHeader>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {purchaseInvoice.lineas.map((linea) => (
                  <Table.Row key={linea.id}>
                    <Table.Cell>{linea.descripcion}</Table.Cell>
                    <Table.Cell>
                      {quantityLabel(linea.cantidad, linea.unidad)}
                    </Table.Cell>
                    <Table.Cell>{formatCop(linea.costo_unitario)}</Table.Cell>
                    <Table.Cell>{formatCop(linea.total_linea)}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
            <Stack gap="1">
              <Text>Subtotal: {formatCop(purchaseInvoice.subtotal)}</Text>
              <Text>
                Impuesto: {formatCop(purchaseInvoice.impuestos_total)}
              </Text>
              <Text fontWeight="bold">
                Total: {formatCop(purchaseInvoice.total)}
              </Text>
            </Stack>
          </Dialog.Body>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
