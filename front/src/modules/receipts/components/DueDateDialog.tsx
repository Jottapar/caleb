import { Button, Dialog, Field, HStack, Input, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { useChangeDueDate } from "../hooks/useChangeDueDate";
import type { Receipt } from "../types";

const ERROR_GENERICO = "No se pudo cambiar el vencimiento. Intenta de nuevo.";

type Props = {
  receipt: Receipt;
  onClose: () => void;
};

// La ventana para cambiar la fecha de vencimiento de una cuenta pendiente (historia 14). Empieza
// con la fecha actual. Que no sea una fecha pasada lo valida el backend, y su mensaje se muestra.
export function DueDateDialog({ receipt, onClose }: Props) {
  const changeDueDate = useChangeDueDate();
  const [fecha, setFecha] = useState(receipt.fecha_vencimiento);

  const errorMessage = changeDueDate.isError
    ? (backendMessage(changeDueDate.error) ?? ERROR_GENERICO)
    : null;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    changeDueDate.mutate({ receiptId: receipt.id, fechaVencimiento: fecha }, { onSuccess: onClose });
  }

  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Cambiar vencimiento {receipt.numero}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack asChild gap="4">
              <form noValidate onSubmit={handleSubmit}>
                <Field.Root required>
                  <Field.Label>Fecha de vencimiento</Field.Label>
                  <Input
                    type="date"
                    value={fecha}
                    onChange={(event) => setFecha(event.target.value)}
                  />
                </Field.Root>
                {errorMessage && <Text color="fg.error">{errorMessage}</Text>}
                <HStack>
                  <Button type="submit" colorPalette="brand" loading={changeDueDate.isPending}>
                    Guardar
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
