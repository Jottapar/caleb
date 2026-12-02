import { Image, type ImageProps } from "@chakra-ui/react";
import { useState } from "react";

import type { Item } from "../types";

type Props = Omit<ImageProps, "src" | "alt" | "onError"> & {
  item: Item;
};

/**
 * La imagen de un producto, tal como la entrega la API (reglas en "02. Reglas del Negocio").
 *
 * El bucket es privado: la imagen sale de GET /items/{id}/image, que revisa la sesion. La version
 * (`imagen_ruta`, que cambia con cada imagen nueva) va en la URL para que el navegador no muestre
 * la vieja que tiene guardada en cache.
 *
 * Si la imagen no carga (sesion vencida, el almacen no responde), no se pinta nada en vez de
 * una imagen rota.
 */
export function ProductImage({ item, ...props }: Props) {
  // Se recuerda cual version fallo, no solo "fallo": con una imagen nueva la version cambia y se
  // vuelve a intentar sin necesidad de un efecto que reinicie el estado.
  const [failedVersion, setFailedVersion] = useState<string | null>(null);

  if (!item.imagen_ruta || failedVersion === item.imagen_ruta) {
    return null;
  }

  return (
    <Image
      src={`${import.meta.env.VITE_API_URL}/items/${item.id}/image?v=${encodeURIComponent(item.imagen_ruta)}`}
      alt={`Imagen de ${item.nombre}`}
      onError={() => setFailedVersion(item.imagen_ruta)}
      {...props}
    />
  );
}
