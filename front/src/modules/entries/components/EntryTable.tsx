import { Table } from "@chakra-ui/react";

import { formatCop } from "../../../shared/lib/formatters";
import type { Entry } from "../types";

type Props = {
  entries: Entry[];
};

export function EntryTable({ entries }: Props) {
  return (
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>Fecha</Table.ColumnHeader>
          <Table.ColumnHeader>Tipo</Table.ColumnHeader>
          <Table.ColumnHeader>Descripción</Table.ColumnHeader>
          <Table.ColumnHeader>Medio</Table.ColumnHeader>
          <Table.ColumnHeader>Referencia</Table.ColumnHeader>
          <Table.ColumnHeader>Monto</Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {entries.map((entrada) => (
          <Table.Row key={entrada.id}>
            <Table.Cell>{entrada.fecha}</Table.Cell>
            <Table.Cell>{entrada.tipo_entrada_nombre}</Table.Cell>
            <Table.Cell>{entrada.descripcion}</Table.Cell>
            <Table.Cell>{entrada.medio}</Table.Cell>
            <Table.Cell>{entrada.referencia}</Table.Cell>
            <Table.Cell>{formatCop(entrada.monto)}</Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table.Root>
  );
}
