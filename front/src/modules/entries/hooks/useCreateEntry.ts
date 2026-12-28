import { useMutation } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { EntryCreate } from "../types";

export function useCreateEntry() {
  return useMutation({
    mutationFn: (data: EntryCreate) => api.post("/entries", data),
  });
}
