import { Table } from "@chakra-ui/react";

import { condicionLabel } from "../../../shared/lib/conditionLabel";
import { formatCop } from "../../../shared/lib/formatters";
import type { Expense } from "../types";

type Props = {
  expenses: Expense[];
};

export function ExpenseTable({ expenses }: Props) {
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
          </Table.Row>
        ))}
      </Table.Body>
    </Table.Root>
  );
}
