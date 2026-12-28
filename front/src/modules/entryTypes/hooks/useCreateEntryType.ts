import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { EntryType } from "../types";

export function useCreateEntryType() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (nombre: string) =>
      api.post<EntryType>("/entry-types", { nombre }).then((response) => response.data),
    // Se devuelve la promesa para que la mutación termine cuando la lista ya trae el tipo nuevo.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["entry-types"] }),
  });
}
