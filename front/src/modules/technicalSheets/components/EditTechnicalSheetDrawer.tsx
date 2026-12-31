import { Drawer } from "@chakra-ui/react";
import type { ReactNode } from "react";

import type { PendingImage } from "../../../shared/components/ui/ImageField";
import type { SupplyPicker, TechnicalSheet, TechnicalSheetCreate } from "../types";
import { TechnicalSheetForm } from "./TechnicalSheetForm";

type Props = {
  sheet: TechnicalSheet; // la ficha que se edita; sus datos precargan el formulario
  // El selector de insumo, que busca escribiendo: lo arma quien abre la ficha (historia 3aa)
  renderSupplyPicker: SupplyPicker;
  onSubmit: (data: TechnicalSheetCreate, imagen: PendingImage) => void;
  currentImage: ReactNode; // la miniatura de su imagen actual, o null si no tiene
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

export function EditTechnicalSheetDrawer({
  sheet,
  renderSupplyPicker,
  onSubmit,
  currentImage,
  onClose,
  isSubmitting,
  errorMessage,
}: Props) {
  return (
    <Drawer.Root
      placement="end"
      open
      size="md"
      onOpenChange={(details) => !details.open && onClose()}
    >
      <Drawer.Backdrop />
      <Drawer.Positioner>
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>Editar ficha técnica {sheet.codigo}</Drawer.Title>
          </Drawer.Header>
          <Drawer.Body>
            {/* key: si se abre otra ficha, el formulario arranca de cero con sus datos */}
            <TechnicalSheetForm
              key={sheet.id}
              renderSupplyPicker={renderSupplyPicker}
              initialValues={sheet}
              onSubmit={onSubmit}
              currentImage={currentImage}
              onCancel={onClose}
              isSubmitting={isSubmitting}
              errorMessage={errorMessage}
              submitLabel="Guardar"
            />
          </Drawer.Body>
        </Drawer.Content>
      </Drawer.Positioner>
    </Drawer.Root>
  );
}
