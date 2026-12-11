import { Badge, Button, HStack, Table } from "@chakra-ui/react";

import { condicionLabel, estadoColor, estadoLabel } from "../receiptLabels";
import type { Receipt } from "../types";

type Props = {
  receipts: Receipt[];
  onView: (receipt: Receipt) => void;
  onPaymentSummary: (receipt: Receipt) => void;
  onPayment: (receipt: Receipt) => void;
  onDueDate: (receipt: Receipt) => void;
};

// Tabla propia de Cuentas por cobrar (historia 5c): las mismas columnas que la de Recibos, pero
// con las acciones de una cuenta por cobrar (resumen de pago, abono y cambiar vencimiento).
// La columna «Pago» dice si ya se cobró todo (historia 6): no se guarda, se deduce de la deuda que
// manda el backend.
export function AccountsReceivableTable({
  receipts,
  onView,
  onPaymentSummary,
  onPayment,
  onDueDate,
}: Props) {
  return (
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>Número</Table.ColumnHeader>
          <Table.ColumnHeader>Cliente</Table.ColumnHeader>
          <Table.ColumnHeader>Fecha</Table.ColumnHeader>
          <Table.ColumnHeader>Vencimiento</Table.ColumnHeader>
          <Table.ColumnHeader>Total</Table.ColumnHeader>
          <Table.ColumnHeader>Deuda</Table.ColumnHeader>
          <Table.ColumnHeader>Condición</Table.ColumnHeader>
          <Table.ColumnHeader>Estado</Table.ColumnHeader>
          <Table.ColumnHeader>Pago</Table.ColumnHeader>
          <Table.ColumnHeader></Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {receipts.map((receipt) => {
          // `saldo` llega como texto ("0.00"): se pasa a número solo para compararlo con 0
          const pagado = Number(receipt.saldo) === 0;
          return (
            <Table.Row key={receipt.id}>
              <Table.Cell>{receipt.numero}</Table.Cell>
              <Table.Cell>{receipt.cliente_nombre}</Table.Cell>
              <Table.Cell>{receipt.fecha}</Table.Cell>
              <Table.Cell>{receipt.fecha_vencimiento}</Table.Cell>
              <Table.Cell>{receipt.total}</Table.Cell>
              <Table.Cell>{receipt.saldo}</Table.Cell>
              <Table.Cell>{condicionLabel(receipt.condicion)}</Table.Cell>
              <Table.Cell>
                <Badge colorPalette={estadoColor(receipt.estado)}>
                  {estadoLabel(receipt.estado)}
                </Badge>
              </Table.Cell>
              <Table.Cell>
                <Badge colorPalette={pagado ? "green" : "orange"}>
                  {pagado ? "Pagado" : "Pendiente"}
                </Badge>
              </Table.Cell>
              <Table.Cell>
                <HStack gap="1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onView(receipt)}
                  >
                    Ver
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onPaymentSummary(receipt)}
                  >
                    Resumen de pago
                  </Button>
                  {/* Un recibo pagado ya no se abona ni se le mueve el vencimiento */}
                  {!pagado && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => onPayment(receipt)}>
                        Abono
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => onDueDate(receipt)}>
                        Cambiar vencimiento
                      </Button>
                    </>
                  )}
                </HStack>
              </Table.Cell>
            </Table.Row>
          );
        })}
      </Table.Body>
    </Table.Root>
  );
}
