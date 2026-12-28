import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { EntryCreate } from "../types";

export function useUpdateEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    // Viajan todos los campos del formulario; el backend solo cambia los que son distintos
    mutationFn: ({ id, data }: { id: number; data: EntryCreate }) =>
      api.patch(`/entries/${id}`, data),
    // Se devuelve la promesa: el diálogo se cierra cuando la lista ya trae la entrada corregida.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["entries"] }),
  });
}
