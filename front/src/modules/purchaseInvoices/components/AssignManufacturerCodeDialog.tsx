import {
  Button,
  Dialog,
  Field,
  HStack,
  NativeSelect,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useState } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { useUpdateItem, type Item } from "../../items";

const GENERIC_ERROR = "No se pudo asignar el código. Intenta de nuevo.";

type Props = {
  codigoFabricante: string; // el código escaneado que no existía
  items: Item[]; // solo productos e insumos activos
  onAssigned: (item: Item) => void;
  onClose: () => void;
  // Adónde va el cursor al cerrar: a «Cantidad», para seguir con la línea
  finalFocusEl: () => HTMLElement | null;
};

// Le asigna el código escaneado a un producto que no tiene (historia 8h). Se guarda en ese
// momento, en su propia petición: el código es del producto, no de la compra.
export function AssignManufacturerCodeDialog({
  codigoFabricante,
  items,
  onAssigned,
  onClose,
  finalFocusEl,
}: Props) {
  const updateItem = useUpdateItem();
  const [itemId, setItemId] = useState("");
  // También los que tienen marcada «No trae código de barras»: asignarles uno quita la casilla
  const sinCodigo = items.filter((item) => item.codigo_fabricante === "");

  const errorMessage = !updateItem.isError
    ? null
    : (backendMessage(updateItem.error) ?? GENERIC_ERROR);

  function handleAssign() {
    updateItem.mutate(
      {
        id: Number(itemId),
        data: {
          codigo_fabricante: codigoFabricante,
          sin_codigo_fabricante: false,
        },
      },
      { onSuccess: onAssigned },
    );
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(details) => !details.open && onClose()}
      finalFocusEl={finalFocusEl}
    >
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Asignar el código {codigoFabricante}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack gap="4">
              <Field.Root>
                <Field.Label>Producto sin código</Field.Label>
                <NativeSelect.Root>
                  <NativeSelect.Field
                    value={itemId}
                    onChange={(event) => setItemId(event.target.value)}
                  >
                    <option value="">Elige un producto</option>
                    {/* Con su código de Caleb, para reconocerlo: «Harina · P0012» */}
                    {sinCodigo.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nombre} · {item.codigo}
                      </option>
                    ))}
                  </NativeSelect.Field>
                </NativeSelect.Root>
              </Field.Root>
              {errorMessage && <Text color="fg.error">{errorMessage}</Text>}
            </Stack>
          </Dialog.Body>
          <Dialog.Footer>
            <HStack>
              <Button variant="outline" onClick={onClose}>
                Cancelar
              </Button>
              <Button
                onClick={handleAssign}
                disabled={!itemId}
                loading={updateItem.isPending}
              >
                Asignar
              </Button>
            </HStack>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
