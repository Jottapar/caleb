import { Dialog } from "@chakra-ui/react";

import { ItemForm } from "../../items";
import type { PurchaseInvoiceNewItem } from "../types";

type Props = {
  kind: "products" | "supplies";
  codigoFabricante: string; // el código escaneado que no existía, o "" si no se escaneó
  onSave: (item: PurchaseInvoiceNewItem) => void;
  onClose: () => void;
  // Adónde va el cursor al cerrar: a «Cantidad», para seguir con la línea
  finalFocusEl: () => HTMLElement | null;
};

// El formulario de Productos e Insumos dentro de la compra (historia 8g). No guarda nada: le
// devuelve los datos a la compra, que los envía con ella en una sola petición.
export function NewItemDialog({
  kind,
  codigoFabricante,
  onSave,
  onClose,
  finalFocusEl,
}: Props) {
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
            <Dialog.Title>
              {kind === "supplies"
                ? "Crear nuevo insumo"
                : "Crear nuevo producto"}
            </Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <ItemForm
              kind={kind}
              initialCodigoFabricante={codigoFabricante}
              forPurchase
              onSubmit={(data) => onSave(data)}
              onCancel={onClose}
              isSubmitting={false}
              errorMessage={null}
            />
          </Dialog.Body>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
