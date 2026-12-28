import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { EntryCreate } from "../types";

export function useCreateEntry() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: EntryCreate) => api.post("/entries", data),
    // Se devuelve la promesa: el diálogo se cierra cuando la lista ya trae la entrada nueva.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["entries"] }),
  });
}
