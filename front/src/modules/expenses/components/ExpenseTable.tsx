import { Button, HStack, Table } from "@chakra-ui/react";

import { condicionLabel } from "../../../shared/lib/conditionLabel";
import { formatCop } from "../../../shared/lib/formatters";
import type { Expense } from "../types";
import { ExpenseDocumentCell } from "./ExpenseDocumentCell";

type Props = {
  expenses: Expense[];
  onEdit: (expense: Expense) => void;
  onDelete: (expense: Expense) => void;
  onUploadDocument: (expense: Expense, file: File) => void;
  onRemoveDocument: (expense: Expense) => void;
  uploadingId: number | null; // el gasto cuyo documento se está subiendo
};

export function ExpenseTable({
  expenses,
  onEdit,
  onDelete,
  onUploadDocument,
  onRemoveDocument,
  uploadingId,
}: Props) {
  return (
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>Fecha</Table.ColumnHeader>
          <Table.ColumnHeader>Número de factura</Table.ColumnHeader>
          <Table.ColumnHeader>Acreedor</Table.ColumnHeader>
          <Table.ColumnHeader>Tipo</Table.ColumnHeader>
          <Table.ColumnHeader>Monto</Table.ColumnHeader>
          <Table.ColumnHeader>Condición</Table.ColumnHeader>
          <Table.ColumnHeader>Documento</Table.ColumnHeader>
          <Table.ColumnHeader>Acciones</Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {expenses.map((gasto) => (
          <Table.Row key={gasto.id}>
            <Table.Cell>{gasto.fecha}</Table.Cell>
            <Table.Cell>{gasto.numero_documento}</Table.Cell>
            <Table.Cell>{gasto.tercero_nombre}</Table.Cell>
            <Table.Cell>{gasto.tipo_gasto_nombre}</Table.Cell>
            <Table.Cell>{formatCop(gasto.monto)}</Table.Cell>
            <Table.Cell>{condicionLabel(gasto.condicion)}</Table.Cell>
            <Table.Cell>
              <ExpenseDocumentCell
                expense={gasto}
                onUpload={(file) => onUploadDocument(gasto, file)}
                onRemove={() => onRemoveDocument(gasto)}
                isUploading={uploadingId === gasto.id}
              />
            </Table.Cell>
            <Table.Cell>
              <HStack>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Editar ${gasto.numero_documento}`}
                  onClick={() => onEdit(gasto)}
                >
                  Editar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  colorPalette="red"
                  aria-label={`Eliminar ${gasto.numero_documento}`}
                  onClick={() => onDelete(gasto)}
                >
                  Eliminar
                </Button>
              </HStack>
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table.Root>
  );
}
