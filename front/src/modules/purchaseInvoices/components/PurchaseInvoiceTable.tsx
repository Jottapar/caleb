import { Badge, Button, Table } from "@chakra-ui/react";

import { condicionLabel } from "../../../shared/lib/conditionLabel";
import { formatCop } from "../../../shared/lib/formatters";
import { estadoColor, estadoLabel } from "../purchaseInvoiceLabels";
import type { PurchaseInvoice } from "../types";

type Props = {
  purchaseInvoices: PurchaseInvoice[];
  onView: (purchaseInvoice: PurchaseInvoice) => void;
  onEdit: (purchaseInvoice: PurchaseInvoice) => void;
  onCancel: (purchaseInvoice: PurchaseInvoice) => void;
  onDelete: (purchaseInvoice: PurchaseInvoice) => void;
};

export function PurchaseInvoiceTable({
  purchaseInvoices,
  onView,
  onEdit,
  onCancel,
  onDelete,
}: Props) {
  return (
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>Número de factura</Table.ColumnHeader>
          <Table.ColumnHeader>Fecha</Table.ColumnHeader>
          <Table.ColumnHeader>Proveedor</Table.ColumnHeader>
          <Table.ColumnHeader>Condición</Table.ColumnHeader>
          <Table.ColumnHeader>Total</Table.ColumnHeader>
          <Table.ColumnHeader>Estado</Table.ColumnHeader>
          <Table.ColumnHeader></Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {purchaseInvoices.map((compra) => (
          <Table.Row key={compra.id}>
            <Table.Cell>{compra.numero_documento}</Table.Cell>
            <Table.Cell>{compra.fecha}</Table.Cell>
            <Table.Cell>{compra.proveedor_nombre}</Table.Cell>
            <Table.Cell>{condicionLabel(compra.condicion)}</Table.Cell>
            <Table.Cell>{formatCop(compra.total)}</Table.Cell>
            <Table.Cell>
              <Badge colorPalette={estadoColor(compra.estado)}>
                {estadoLabel(compra.estado)}
              </Badge>
            </Table.Cell>
            <Table.Cell>
              <Button size="sm" variant="ghost" onClick={() => onView(compra)}>
                Ver
              </Button>
              {/* Como en Productos: las acciones en la fila, solo las que aplican (2026-12-19).
                  Una activa se edita o se cancela; una cancelada solo se elimina. */}
              {compra.estado === "emitido" && (
                <>
                  <Button size="sm" variant="ghost" onClick={() => onEdit(compra)}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    colorPalette="red"
                    onClick={() => onCancel(compra)}
                  >
                    Cancelar
                  </Button>
                </>
              )}
              {compra.estado === "anulado" && (
                <Button
                  size="sm"
                  variant="ghost"
                  colorPalette="red"
                  onClick={() => onDelete(compra)}
                >
                  Eliminar
                </Button>
              )}
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table.Root>
  );
}
