import { useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Item, ItemPage } from "../types";

// Escanear un código en el recibo o la compra (historia 3ab). No es una consulta que corra sola al
// pintar la pantalla, sino al escanear: por eso devuelve una función que se llama en cada escaneo.
// Le pide al backend el ítem ACTIVO con ese código exacto; como el código no se repite, llega uno o
// ninguno. `pantalla` dice dónde se busca: «productos» (los que se venden, el recibo) o «todos»
// (productos e insumos, la compra). `filtro` dice por cuál código: «codigo» es el de Caleb o el del
// fabricante, «codigo_fabricante» solo el del fabricante. Devuelve el ítem, o null si no hay.
export function useFindItemByCode(pantalla: "productos" | "todos") {
  const queryClient = useQueryClient();

  return (filtro: "codigo" | "codigo_fabricante", valor: string): Promise<Item | null> =>
    queryClient.fetchQuery({
      queryKey: ["items", "code", { pantalla, filtro, valor }],
      // Siempre pregunta: un «no existe» de hace un momento puede ya no ser cierto (se creó el
      // producto o se le asignó el código). Sin esto valdría el staleTime global de 30 segundos.
      staleTime: 0,
      queryFn: () =>
        api
          .get<ItemPage>("/items", {
            params: { pantalla, page: 1, activo: true, [filtro]: valor },
          })
          .then((response) => response.data.items[0] ?? null),
    });
}
