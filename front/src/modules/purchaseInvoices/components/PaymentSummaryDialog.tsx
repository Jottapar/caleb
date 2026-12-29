import { Button, Dialog, HStack, Stack, Table, Text } from "@chakra-ui/react";
import { useState } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { formatCop } from "../../../shared/lib/formatters";

const GENERIC_REMOVE_ERROR = "No se pudo quitar el abono. Intenta de nuevo.";

// Un abono activo, como lo manda el backend en la compra o en el gasto
type SummaryPayment = {
  id: number; // para quitarlo (historia 9o)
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
  // Quitar un abono (historia 9o): quien abre el resumen lo envía y llama a `onRemoved` si salió
  // bien, para cerrar la confirmación
  onRemove: (paymentId: number, onRemoved: () => void) => void;
  isRemoving: boolean;
  removeError: unknown; // el error al quitar; null si no hubo
  // Limpia el error al cerrar la confirmación, para que no aparezca en la de otro abono
  onRemoveReset: () => void;
  onClose: () => void;
};

// Resumen de pago en Cuentas por pagar, de una compra (historia 9c) o de un gasto (historia 9m).
// Lo pagado, la deuda y lo que falta después de cada abono los calcula el backend: aquí solo se
// muestran. Quien lo abre le pasa los datos ya puestos. Cada abono se puede quitar, con
// confirmación (historia 9o).
export function PaymentSummaryDialog({
  title,
  tercero,
  total,
  pagado,
  saldo,
  pagos,
  onRemove,
  isRemoving,
  removeError,
  onRemoveReset,
  onClose,
}: Props) {
  // El abono que se está confirmando para quitar; null si no hay confirmación abierta
  const [removingId, setRemovingId] = useState<number | null>(null);

  function closeConfirmation() {
    onRemoveReset();
    setRemovingId(null);
  }

  return (
    <>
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
                      <Table.ColumnHeader></Table.ColumnHeader>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {pagos.map((pago) => (
                      <Table.Row key={pago.id}>
                        <Table.Cell>{pago.fecha}</Table.Cell>
                        <Table.Cell>{formatCop(pago.monto)}</Table.Cell>
                        <Table.Cell>{formatCop(pago.falta)}</Table.Cell>
                        {/* El número de cuenta solo va si se pagó desde la cuenta del tercero (historia 9f) */}
                        <Table.Cell>
                          {pago.numero_cuenta ? `${pago.medio} · ${pago.numero_cuenta}` : pago.medio}
                        </Table.Cell>
                        <Table.Cell>{pago.referencia}</Table.Cell>
                        <Table.Cell>
                          <Button size="sm" variant="ghost" onClick={() => setRemovingId(pago.id)}>
                            Quitar
                          </Button>
                        </Table.Cell>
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

    {/* La confirmación de «Quitar» documento en Gastos (10k), copiada (historia 9o) */}
    {removingId !== null && (
      <Dialog.Root
        role="alertdialog"
        open
        onOpenChange={(details) => !details.open && closeConfirmation()}
      >
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Quitar el abono</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Text>¿Seguro que quieres quitar este abono? No se puede deshacer.</Text>
              {removeError ? (
                <Text color="fg.error" mt="2">
                  {backendMessage(removeError) ?? GENERIC_REMOVE_ERROR}
                </Text>
              ) : null}
            </Dialog.Body>
            <Dialog.Footer>
              <HStack>
                <Button variant="outline" onClick={closeConfirmation}>
                  Cancelar
                </Button>
                <Button
                  colorPalette="red"
                  loading={isRemoving}
                  onClick={() => onRemove(removingId, closeConfirmation)}
                >
                  Quitar
                </Button>
              </HStack>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    )}
    </>
  );
}
