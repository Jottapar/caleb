import {
  Button,
  Dialog,
  Field,
  HStack,
  Input,
  NativeSelect,
  Stack,
  Text,
  Textarea,
} from "@chakra-ui/react";
import { useState } from "react";

import type { PurchaseInvoice, PurchaseInvoiceUpdate } from "../types";

type Props = {
  purchaseInvoice: PurchaseInvoice;
  suppliers: { id: number; nombre: string }[];
  onSave: (data: PurchaseInvoiceUpdate) => void;
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

// Corrige el encabezado de una compra (historia 8d): el proveedor y las notas. El número de factura
// se ve pero no se edita, porque identifica la compra. Las líneas, los totales, las existencias y
// los pagos no cambian.
export function EditPurchaseInvoiceDialog({
  purchaseInvoice,
  suppliers,
  onSave,
  onClose,
  isSubmitting,
  errorMessage,
}: Props) {
  const [terceroId, setTerceroId] = useState(purchaseInvoice.tercero_id.toString());
  const [notas, setNotas] = useState(purchaseInvoice.notas);

  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Editar compra {purchaseInvoice.numero_documento}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack gap="4">
              <Field.Root readOnly>
                <Field.Label>Número de factura</Field.Label>
                <Input value={purchaseInvoice.numero_documento} readOnly />
              </Field.Root>
              <Field.Root>
                <Field.Label>Proveedor</Field.Label>
                <NativeSelect.Root>
                  <NativeSelect.Field
                    value={terceroId}
                    onChange={(event) => setTerceroId(event.target.value)}
                  >
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.nombre}
                      </option>
                    ))}
                  </NativeSelect.Field>
                </NativeSelect.Root>
              </Field.Root>
              <Field.Root>
                <Field.Label>Notas</Field.Label>
                <Textarea value={notas} onChange={(event) => setNotas(event.target.value)} />
              </Field.Root>
              {errorMessage && <Text color="fg.error">{errorMessage}</Text>}
            </Stack>
          </Dialog.Body>
          <Dialog.Footer>
            <HStack>
              <Button variant="outline" onClick={onClose}>
                Cerrar
              </Button>
              <Button
                loading={isSubmitting}
                onClick={() =>
                  onSave({ tercero_id: Number(terceroId), notas })
                }
              >
                Guardar
              </Button>
            </HStack>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
