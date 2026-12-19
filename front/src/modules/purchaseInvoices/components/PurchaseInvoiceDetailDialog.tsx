import {
  Badge,
  Button,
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
  onCancelRequest: () => void;
  onEditRequest: () => void;
  onDeleteRequest: () => void;
};

// El detalle de una compra (historia 8i). Muestra lo que se copió al comprar: no depende de cómo
// estén hoy el producto o el proveedor.
export function PurchaseInvoiceDetailDialog({
  purchaseInvoice,
  onClose,
  onCancelRequest,
  onEditRequest,
  onDeleteRequest,
}: Props) {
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
          <Dialog.Footer>
            {/* Solo en el detalle, nunca en la lista, para que no se pulse por accidente; y solo
                si la compra está activa: una cancelada no se cancela de nuevo */}
            {purchaseInvoice.estado === "emitido" && (
              <HStack>
                {/* Corrige el encabezado (historia 8d); una cancelada no se edita */}
                <Button variant="outline" onClick={onEditRequest}>
                  Editar
                </Button>
                <Button
                  colorPalette="red"
                  variant="outline"
                  onClick={onCancelRequest}
                >
                  Cancelar compra
                </Button>
              </HStack>
            )}
            {/* Solo una cancelada se elimina (historia 8e): una activa primero se cancela */}
            {purchaseInvoice.estado === "anulado" && (
              <Button colorPalette="red" variant="outline" onClick={onDeleteRequest}>
                Eliminar
              </Button>
            )}
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
