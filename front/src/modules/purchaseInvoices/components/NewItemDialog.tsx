import { Dialog } from "@chakra-ui/react";
import { useState } from "react";

import { ItemForm, type ItemCreate } from "../../items";
import type { PurchaseInvoiceNewItem } from "../types";

// Lo que el formulario arma para el carrito: cuánto, en qué unidad y a qué costo cada uno
export type NewItemLine = { cantidad: string; unidad: string; costoUnitario: string };

type Props = {
  kind: "products" | "supplies";
  codigoFabricante: string; // el código escaneado que no existía, o "" si no se escaneó
  onSave: (item: PurchaseInvoiceNewItem, linea: NewItemLine) => void;
  onClose: () => void;
  // Adónde va el cursor al cerrar: a «Código de barras», listo para el siguiente escaneo
  finalFocusEl: () => HTMLElement | null;
};

// El formulario de Productos e Insumos dentro de la compra (historia 8g). No guarda nada: lo que
// se tiene hoy y el costo arman la línea, y el ítem se envía con la compra en una sola petición.
export function NewItemDialog({
  kind,
  codigoFabricante,
  onSave,
  onClose,
  finalFocusEl,
}: Props) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handleSubmit(data: ItemCreate) {
    // La cantidad no viaja con el ítem: lo que entra al inventario es la línea. Ya viene como se
    // compra (decisión del 2026-12-17): en presentaciones si es por empaque («12 botellas»), o en
    // la medida del producto («30 m»). Por eso aquí no se divide nada.
    const { cantidad_inicial: cantidad = "", unidad_inicial: unidad, ...nuevo } = data;
    // Las mismas condiciones de cualquier línea de compra
    if (!(Number(cantidad) > 0) || !(Number(nuevo.costo) > 0)) {
      setErrorMessage("En la compra, lo que tienes hoy y el costo deben ser mayores que 0");
      return;
    }
    onSave(nuevo, { cantidad, unidad, costoUnitario: nuevo.costo ?? "" });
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
              onSubmit={handleSubmit}
              onCancel={onClose}
              isSubmitting={false}
              errorMessage={errorMessage}
            />
          </Dialog.Body>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
