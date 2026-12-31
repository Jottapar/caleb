import {
  Button,
  Dialog,
  HStack,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useState } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { ItemCombobox, itemKey, useUpdateItem, type Item } from "../../items";

const GENERIC_ERROR = "No se pudo asignar el código. Intenta de nuevo.";

type Props = {
  codigoFabricante: string; // el código escaneado que no existía
  onAssigned: (item: Item) => void;
  onClose: () => void;
  // Adónde va el cursor al cerrar: a «Cantidad», para seguir con la línea
  finalFocusEl: () => HTMLElement | null;
};

// Le asigna el código escaneado a un producto que no tiene (historia 8h). Se guarda en ese
// momento, en su propia petición: el código es del producto, no de la compra.
export function AssignManufacturerCodeDialog({
  codigoFabricante,
  onAssigned,
  onClose,
  finalFocusEl,
}: Props) {
  const updateItem = useUpdateItem();
  // El producto elegido; null mientras no se elija
  const [item, setItem] = useState<Item | null>(null);

  const errorMessage = !updateItem.isError
    ? null
    : (backendMessage(updateItem.error) ?? GENERIC_ERROR);

  function handleAssign() {
    if (!item) {
      return;
    }
    updateItem.mutate(
      {
        id: item.id,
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
              {/* Con su código de Caleb, para reconocerlo: «Harina · P0012». Busca en el backend los
                  productos e insumos activos sin código del fabricante, también los de la casilla
                  «No trae código de barras»: asignarles uno quita la casilla (historia 3ab). */}
              <ItemCombobox
                label="Producto sin código"
                placeholder="Elige un producto"
                pantalla="todos"
                onlyActive
                withoutManufacturerCode
                itemLabel={(candidato) => `${candidato.nombre} · ${candidato.codigo}`}
                selected={
                  item
                    ? { key: itemKey(item), nombre: `${item.nombre} · ${item.codigo}` }
                    : null
                }
                onSelectItem={setItem}
              />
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
                disabled={!item}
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
