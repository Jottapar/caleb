import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ThirdPartyPage, ThirdPartyType } from "../types";

// Una pagina de la lista de un tipo de tercero. El backend pagina y busca (historia 2q): aqui
// solo se le pasa que pagina y que texto. La clave empieza con "third-parties", asi que crear,
// editar, eliminar o restaurar la refrescan solas.
export function useThirdPartiesPage(tipo: ThirdPartyType, page: number, search: string) {
  return useQuery({
    queryKey: ["third-parties", "page", { tipo, page, search }],
    queryFn: () =>
      api
        .get<ThirdPartyPage>("/third-parties", {
          params: { tipo, page, search: search || undefined },
        })
        .then((response) => response.data),
    // Mientras llega la pagina nueva se sigue viendo la anterior: la tabla y el buscador no
    // desaparecen en cada cambio de pagina ni en cada letra que se escribe.
    placeholderData: keepPreviousData,
  });
}
