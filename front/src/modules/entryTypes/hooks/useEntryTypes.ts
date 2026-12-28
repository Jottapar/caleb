import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { EntryType } from "../types";

export function useEntryTypes() {
  return useQuery({
    queryKey: ["entry-types"],
    queryFn: () => api.get<EntryType[]>("/entry-types").then((response) => response.data),
  });
}
