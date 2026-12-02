import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { PendingImage } from "../../../shared/components/ui/ImageField";
import { api } from "../../../shared/lib/api";
import type { Item, ItemUpdate } from "../types";
import { ItemImageSaveError } from "./useCreateItem";

type UpdateVariables = {
  id: number;
  data: ItemUpdate;
  // Lo que se hizo con la imagen en el formulario: un archivo nuevo, "remove" para quitar la
  // actual, o nada (activar y desactivar no tocan la imagen).
  imagen?: PendingImage;
};

export function useUpdateItem() {
  const queryClient = useQueryClient();

  return useMutation({
    // Los datos y la imagen viajan en peticiones distintas (JSON y archivo), pero una sola mutacion:
    // asi "guardado" significa que terminaron las dos, y el error de cualquiera queda en un lugar.
    mutationFn: async ({ id, data, imagen }: UpdateVariables) => {
      const item = await api.patch<Item>(`/items/${id}`, data).then((response) => response.data);
      try {
        if (imagen === "remove") {
          await api.delete(`/items/${id}/image`);
        } else if (imagen) {
          const body = new FormData();
          body.append("file", imagen);
          await api.put(`/items/${id}/image`, body);
        }
      } catch (error) {
        throw new ItemImageSaveError(error);
      }
      return item;
    },
    // onSettled y no onSuccess: si los datos se guardaron pero la imagen fallo, la lista tambien
    // quedaria vieja.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });
}
