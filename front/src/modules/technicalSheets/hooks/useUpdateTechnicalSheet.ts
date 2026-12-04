import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { PendingImage } from "../../../shared/components/ui/ImageField";
import { api } from "../../../shared/lib/api";
import type { TechnicalSheet, TechnicalSheetCreate } from "../types";
import { SheetImageSaveError } from "./useCreateTechnicalSheet";

type UpdateVariables = {
  id: number;
  data: TechnicalSheetCreate;
  // Lo que se hizo con la imagen en el formulario: un archivo nuevo, "remove" para quitar la
  // actual, o null si no se toco.
  imagen: PendingImage;
};

export function useUpdateTechnicalSheet() {
  const queryClient = useQueryClient();

  return useMutation({
    // PUT y no PATCH: se manda la ficha completa y el backend reemplaza sus lineas. La imagen va en
    // otra peticion, pero en la misma mutacion: "guardado" significa que terminaron las dos.
    mutationFn: async ({ id, data, imagen }: UpdateVariables) => {
      const sheet = await api
        .put<TechnicalSheet>(`/technical-sheets/${id}`, data)
        .then((response) => response.data);
      try {
        if (imagen === "remove") {
          await api.delete(`/technical-sheets/${id}/image`);
        } else if (imagen) {
          const body = new FormData();
          body.append("file", imagen);
          await api.put(`/technical-sheets/${id}/image`, body);
        }
      } catch (error) {
        throw new SheetImageSaveError(error);
      }
      return sheet;
    },
    // onSettled y no onSuccess: si los datos se guardaron pero la imagen fallo, la lista tambien
    // quedaria vieja.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["technical-sheets"] });
    },
  });
}
