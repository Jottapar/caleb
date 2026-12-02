import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { PendingImage } from "../../../shared/components/ui/ImageField";
import { api } from "../../../shared/lib/api";
import type { Item, ItemCreate } from "../types";

// La imagen fallo DESPUES de que el producto se guardo. Es un error aparte para que la pantalla
// pueda decirle al usuario que el producto si quedo guardado.
export class ItemImageSaveError extends Error {
  // El error original (el de axios), para poder leer el mensaje que mando el backend.
  original: unknown;

  constructor(original: unknown) {
    super("No se pudo guardar la imagen");
    this.original = original;
  }
}

type Changes = {
  data: ItemCreate;
  // La imagen recortada que se eligio en el formulario, o null si no se eligio ninguna.
  imagen: PendingImage;
};

export function useCreateItem() {
  const queryClient = useQueryClient();

  return useMutation({
    // Son dos pasos: la imagen se sube a un producto que ya existe, asi que primero se crea el
    // producto y despues, con su id, se sube la imagen.
    mutationFn: async ({ data, imagen }: Changes) => {
      const item = await api.post<Item>("/items", data).then((response) => response.data);
      if (imagen instanceof File) {
        try {
          const body = new FormData();
          body.append("file", imagen);
          await api.put(`/items/${item.id}/image`, body);
        } catch (error) {
          throw new ItemImageSaveError(error);
        }
      }
      return item;
    },
    // onSettled y no onSuccess: si el producto se creo pero la imagen fallo, la lista tambien
    // tiene que mostrarlo.
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });
}
