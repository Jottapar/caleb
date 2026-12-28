import { useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Entry } from "../types";

export function useEntries() {
  return useQuery({
    queryKey: ["entries"],
    queryFn: () => api.get<Entry[]>("/entries").then((response) => response.data),
  });
}
