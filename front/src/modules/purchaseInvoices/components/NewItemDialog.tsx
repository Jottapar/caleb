import { Dialog } from "@chakra-ui/react";
import { useState } from "react";

import { unitSymbol } from "../../../shared/lib/units";
import { ItemForm, type ItemCreate } from "../../items";
import type { PurchaseInvoiceNewItem } from "../types";

// Lo que el formulario arma para el carrito: cuántas presentaciones y a qué costo cada una
export type NewItemLine = { cantidad: string; costoUnitario: string };

type Props = {
  kind: "products" | "supplies";
  codigoFabricante: string; // el código escaneado que no existía, o "" si no se escaneó
  onSave: (item: PurchaseInvoiceNewItem, linea: NewItemLine) => void;
  onClose: () => void;
  // Adónde va el cursor al cerrar: a «Código de barras», listo para el siguiente escaneo
  finalFocusEl: () => HTMLElement | null;
};

// Cuántas presentaciones son, con los 4 decimales que guarda la línea, o null si no da exacto:
// 3.000 ml de un frasco de 250 ml son 12; 1.000 ml de uno de 300 ml (3,33333…) no dan exacto, y
// redondeado entrarían 999,99 ml (decisión del 2026-12-17).
function presentations(cantidad: number, contenido: number): string | null {
  const diezMilesimas = (cantidad / contenido) * 10000;
  if (Math.abs(diezMilesimas - Math.round(diezMilesimas)) > 1e-6) {
    return null;
  }
  return String(Math.round(diezMilesimas) / 10000);
}

// El formulario de Productos e Insumos dentro de la compra (historia 8g). No guarda nada: la
// cantidad inicial y el costo arman la línea en presentaciones, y el ítem se envía con la compra
// en una sola petición.
export function NewItemDialog({
  kind,
  codigoFabricante,
  onSave,
  onClose,
  finalFocusEl,
}: Props) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handleSubmit(data: ItemCreate) {
    // La cantidad inicial no viaja con el ítem: lo que entra al inventario es la línea
    const { cantidad_inicial: cantidadInicial = "", ...nuevo } = data;
    const cantidad = Number(cantidadInicial);
    const contenido = Number(nuevo.contenido);
    // Las mismas condiciones de cualquier línea de compra
    if (!(cantidad > 0) || !(Number(nuevo.costo) > 0)) {
      setErrorMessage(
        "En la compra, la cantidad inicial y el costo deben ser mayores que 0",
      );
      return;
    }
    // Sin contenido el backend rechaza el ítem al registrar; aquí no hay cuenta que hacer
    const cantidadEnPresentaciones =
      contenido > 0 ? presentations(cantidad, contenido) : String(cantidad);
    if (cantidadEnPresentaciones === null) {
      setErrorMessage(
        `La cantidad inicial no da un número exacto de presentaciones de ${nuevo.contenido} ${unitSymbol(nuevo.unidad ?? "und")}`,
      );
      return;
    }
    onSave(nuevo, {
      cantidad: cantidadEnPresentaciones,
      costoUnitario: nuevo.costo ?? "",
    });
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
