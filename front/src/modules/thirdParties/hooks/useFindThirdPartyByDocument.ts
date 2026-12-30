import { useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { ThirdParty, ThirdPartyPage, ThirdPartyType } from "../types";

// «Buscar por documento» del recibo (historias 4i y 2r). No es una consulta que corra sola al
// pintar la pantalla, sino al tocar «Buscar»: por eso devuelve una funcion que se llama en el
// clic. Le pide al backend el documento exacto; como no se repite dentro de un tipo, llega uno
// o ninguno. Devuelve el tercero, o null si nadie tiene ese documento.
export function useFindThirdPartyByDocument(tipo: ThirdPartyType) {
  const queryClient = useQueryClient();

  return (documento: string): Promise<ThirdParty | null> =>
    queryClient.fetchQuery({
      queryKey: ["third-parties", "document", { tipo, documento }],
      // Siempre pregunta: un «no existe» de hace un momento puede ya no ser cierto (otro usuario
      // lo creo). Sin esto valdria el staleTime global de 30 segundos.
      staleTime: 0,
      queryFn: () =>
        api
          .get<ThirdPartyPage>("/third-parties", { params: { tipo, page: 1, documento } })
          .then((response) => response.data.items[0] ?? null),
    });
}
