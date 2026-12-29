import { Button, Dialog, Stack, Table, Text } from "@chakra-ui/react";

import { formatCop } from "../../../shared/lib/formatters";

// Un abono activo, como lo manda el backend en la compra o en el gasto
type SummaryPayment = {
  fecha: string; // → "2026-12-18"
  monto: string; // → "300000.00"
  falta: string; // lo que quedaba por pagar justo después de este abono
  medio: string; // → "Efectivo", "Bancolombia"
  numero_cuenta: string; // "" si no se pagó desde la cuenta del tercero
  referencia: string;
};

type Props = {
  title: string; // → "Resumen de pago FAC-100"
  tercero: string; // la línea completa → "Proveedor: Distribuidora Uno" o "Acreedor: Arrendador"
  total: string;
  pagado: string;
  saldo: string; // la deuda
  pagos: SummaryPayment[]; // del más viejo al más nuevo
  onClose: () => void;
};

// Resumen de pago en Cuentas por pagar, de una compra (historia 9c) o de un gasto (historia 9m).
// Lo pagado, la deuda y lo que falta después de cada abono los calcula el backend: aquí solo se
// muestran. Quien lo abre le pasa los datos ya puestos.
export function PaymentSummaryDialog({
  title,
  tercero,
  total,
  pagado,
  saldo,
  pagos,
  onClose,
}: Props) {
  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>{title}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack gap="4">
              <Stack gap="1">
                <Text>{tercero}</Text>
                <Text>Total: {formatCop(total)}</Text>
              </Stack>

              {pagos.length === 0 ? (
                <Text color="fg.muted">Todavía no hay abonos.</Text>
              ) : (
                <Table.Root size="sm">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeader>Fecha</Table.ColumnHeader>
                      <Table.ColumnHeader>Abono</Table.ColumnHeader>
                      <Table.ColumnHeader>Falta</Table.ColumnHeader>
                      <Table.ColumnHeader>Medio</Table.ColumnHeader>
                      <Table.ColumnHeader>Referencia</Table.ColumnHeader>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {/* El backend no manda id del pago: la posición basta, la lista no se reordena */}
                    {pagos.map((pago, index) => (
                      <Table.Row key={index}>
                        <Table.Cell>{pago.fecha}</Table.Cell>
                        <Table.Cell>{formatCop(pago.monto)}</Table.Cell>
                        <Table.Cell>{formatCop(pago.falta)}</Table.Cell>
                        {/* El número de cuenta solo va si se pagó desde la cuenta del tercero (historia 9f) */}
                        <Table.Cell>
                          {pago.numero_cuenta ? `${pago.medio} · ${pago.numero_cuenta}` : pago.medio}
                        </Table.Cell>
                        <Table.Cell>{pago.referencia}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
              )}

              <Stack gap="1">
                <Text>Pagado: {formatCop(pagado)}</Text>
                <Text fontWeight="bold">Deuda: {formatCop(saldo)}</Text>
              </Stack>
            </Stack>
          </Dialog.Body>
          <Dialog.Footer>
            <Button variant="outline" onClick={onClose}>
              Cerrar
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
