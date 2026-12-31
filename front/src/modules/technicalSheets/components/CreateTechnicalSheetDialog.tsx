import { Dialog } from "@chakra-ui/react";

import type { PendingImage } from "../../../shared/components/ui/ImageField";
import type { SupplyPicker, TechnicalSheetCreate } from "../types";
import { TechnicalSheetForm } from "./TechnicalSheetForm";

type Props = {
  // El selector de insumo, que busca escribiendo: lo arma quien abre la ficha (historia 3aa)
  renderSupplyPicker: SupplyPicker;
  onSubmit: (data: TechnicalSheetCreate, imagen: PendingImage) => void;
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

export function CreateTechnicalSheetDialog({
  renderSupplyPicker,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
}: Props) {
  return (
    <Dialog.Root
      open
      size="lg"
      onOpenChange={(details) => !details.open && onClose()}
    >
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Crear ficha técnica</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <TechnicalSheetForm
              renderSupplyPicker={renderSupplyPicker}
              onSubmit={onSubmit}
              onCancel={onClose}
              isSubmitting={isSubmitting}
              errorMessage={errorMessage}
              submitLabel="Crear ficha técnica"
            />
          </Dialog.Body>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
