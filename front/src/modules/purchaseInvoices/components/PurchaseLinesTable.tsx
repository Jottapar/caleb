import { Button, Input, Table } from "@chakra-ui/react";

import { formatCop, sanitizeDecimal } from "../../../shared/lib/formatters";
import { lineTotal, quantityLabel } from "../purchaseInvoiceLabels";
import type { PurchaseInvoiceCartLine } from "../types";

type Props = {
  lineas: PurchaseInvoiceCartLine[];
  // Con onChange, la cantidad y el costo se escriben en la tabla (corregir la compra, historia 8n)
  onChange?: (index: number, linea: PurchaseInvoiceCartLine) => void;
  // Con onRemove, cada línea tiene su botón «Quitar» (historia 8n)
  onRemove?: (index: number) => void;
};

// Las líneas de la compra mientras se arma o se corrige: ítem, cantidad, costo unitario y total.
export function PurchaseLinesTable({ lineas, onChange, onRemove }: Props) {
  return (
    <Table.Root size="sm">
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>Ítem</Table.ColumnHeader>
          <Table.ColumnHeader>Cantidad</Table.ColumnHeader>
          <Table.ColumnHeader>Costo unitario</Table.ColumnHeader>
          <Table.ColumnHeader>Total</Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {lineas.map((linea, index) => (
          <Table.Row key={index}>
            <Table.Cell>{linea.nombre}</Table.Cell>
            <Table.Cell>
              {onChange ? (
                <Input
                  aria-label={`Cantidad de ${linea.nombre}`}
                  inputMode="decimal"
                  value={linea.cantidad}
                  onChange={(event) =>
                    onChange(index, { ...linea, cantidad: sanitizeDecimal(event.target.value) })
                  }
                />
              ) : (
                quantityLabel(linea.cantidad, linea.unidad)
              )}
            </Table.Cell>
            <Table.Cell>
              {onChange ? (
                <Input
                  aria-label={`Costo de ${linea.nombre}`}
                  inputMode="decimal"
                  value={linea.costoUnitario}
                  onChange={(event) =>
                    onChange(index, {
                      ...linea,
                      costoUnitario: sanitizeDecimal(event.target.value),
                    })
                  }
                />
              ) : (
                formatCop(linea.costoUnitario)
              )}
            </Table.Cell>
            <Table.Cell>{formatCop(lineTotal(linea).toString())}</Table.Cell>
            {onRemove && (
              <Table.Cell>
                <Button
                  size="xs"
                  variant="outline"
                  aria-label={`Quitar ${linea.nombre}`}
                  onClick={() => onRemove(index)}
                >
                  Quitar
                </Button>
              </Table.Cell>
            )}
          </Table.Row>
        ))}
      </Table.Body>
    </Table.Root>
  );
}
