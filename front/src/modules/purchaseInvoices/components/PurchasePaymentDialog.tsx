import { Button, Dialog, Field, HStack, Input, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { formatCop } from "../../../shared/lib/formatters";
import { useRegisterPurchasePayment } from "../hooks/useRegisterPurchasePayment";
import type { PurchaseInvoice } from "../types";

const GENERIC_ERROR = "No se pudo registrar el abono. Intenta de nuevo.";

type Props = {
  purchaseInvoice: PurchaseInvoice;
  onClose: () => void;
};

// La ventana para registrar un abono a una cuenta por pagar (historia 9b). Pide el monto y una
// nota opcional; la fecha la pone el backend. Las reglas (mayor que 0, hasta 2 decimales, no más
// que la deuda) las valida el backend, y su mensaje se muestra tal cual.
export function PurchasePaymentDialog({ purchaseInvoice, onClose }: Props) {
  const registerPayment = useRegisterPurchasePayment();
  const [monto, setMonto] = useState("");
  const [nota, setNota] = useState("");
  const errorMessage = registerPayment.isError
    ? (backendMessage(registerPayment.error) ?? GENERIC_ERROR)
    : null;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    registerPayment.mutate(
      { purchaseInvoiceId: purchaseInvoice.id, monto, nota },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Abono a la compra {purchaseInvoice.numero_documento}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack asChild gap="4">
              <form noValidate onSubmit={handleSubmit}>
                <Text>Deuda: {formatCop(purchaseInvoice.saldo)}</Text>
                <Field.Root required>
                  <Field.Label>Monto</Field.Label>
                  <Input
                    inputMode="decimal"
                    value={monto}
                    onChange={(event) => setMonto(event.target.value)}
                  />
                </Field.Root>
                <Field.Root>
                  <Field.Label>Nota</Field.Label>
                  <Input value={nota} onChange={(event) => setNota(event.target.value)} />
                </Field.Root>
                {errorMessage && <Text color="fg.error">{errorMessage}</Text>}
                <HStack>
                  <Button type="submit" colorPalette="brand" loading={registerPayment.isPending}>
                    Registrar abono
                  </Button>
                  <Button type="button" variant="outline" onClick={onClose}>
                    Cancelar
                  </Button>
                </HStack>
              </form>
            </Stack>
          </Dialog.Body>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
