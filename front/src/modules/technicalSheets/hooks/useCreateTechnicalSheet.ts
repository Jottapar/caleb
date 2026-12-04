import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { PendingImage } from "../../../shared/components/ui/ImageField";
import { api } from "../../../shared/lib/api";
import type { TechnicalSheet, TechnicalSheetCreate } from "../types";

// La imagen fallo DESPUES de que la ficha se guardo. Es un error aparte para que la pantalla pueda
// decirle al usuario que la ficha si quedo guardada (historia 7c).
export class SheetImageSaveError extends Error {
  // El error original (el de axios), para poder leer el mensaje que mando el backend.
  original: unknown;

  constructor(original: unknown) {
    super("No se pudo guardar la imagen");
    this.original = original;
  }
}

type Changes = {
  data: TechnicalSheetCreate;
  // La imagen recortada que se eligio en el formulario, o null si no se eligio ninguna.
  imagen: PendingImage;
};

export function useCreateTechnicalSheet() {
  const queryClient = useQueryClient();

  return useMutation({
    // Son dos pasos, como con los productos: primero se crea la ficha y despues, con su id, se
    // sube la imagen.
    mutationFn: async ({ data, imagen }: Changes) => {
      const sheet = await api
        .post<TechnicalSheet>("/technical-sheets", data)
        .then((response) => response.data);
      if (imagen instanceof File) {
        try {
          const body = new FormData();
          body.append("file", imagen);
          await api.put(`/technical-sheets/${sheet.id}/image`, body);
        } catch (error) {
          throw new SheetImageSaveError(error);
        }
      }
      return sheet;
    },
    // onSettled y no onSuccess: si la ficha se creo pero la imagen fallo, la lista tambien tiene
    // que mostrarla.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["technical-sheets"] });
    },
  });
}
