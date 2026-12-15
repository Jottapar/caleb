import { Badge, Button, HStack, Table } from "@chakra-ui/react";

import { condicionLabel } from "../../../shared/lib/conditionLabel";
import { estadoColor, estadoLabel, isPaid } from "../receiptLabels";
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
// «Vencido» en rojo reemplaza a «Pendiente» en naranja (historia 5g). Un pagado nunca llega vencido.
function pagoLabel(pagado: boolean, vencido: boolean) {
  if (pagado) return "Pagado";
  return vencido ? "Vencido" : "Pendiente";
}

function pagoColor(pagado: boolean, vencido: boolean) {
  if (pagado) return "green";
  return vencido ? "red" : "orange";
}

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
          const pagado = isPaid(receipt);
          return (
            <Table.Row key={receipt.id}>
              <Table.Cell>{receipt.numero}</Table.Cell>
              <Table.Cell>{receipt.cliente_nombre}</Table.Cell>
              <Table.Cell>{receipt.fecha}</Table.Cell>
              {/* Un vencido muestra su fecha en rojo (historia 5g) */}
              <Table.Cell color={receipt.vencido ? "fg.error" : undefined}>
                {receipt.fecha_vencimiento}
              </Table.Cell>
              <Table.Cell>{receipt.total}</Table.Cell>
              <Table.Cell>{receipt.saldo}</Table.Cell>
              <Table.Cell>{condicionLabel(receipt.condicion)}</Table.Cell>
              <Table.Cell>
                <Badge colorPalette={estadoColor(receipt.estado)}>
                  {estadoLabel(receipt.estado)}
                </Badge>
              </Table.Cell>
              <Table.Cell>
                <Badge colorPalette={pagoColor(pagado, receipt.vencido)}>
                  {pagoLabel(pagado, receipt.vencido)}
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
