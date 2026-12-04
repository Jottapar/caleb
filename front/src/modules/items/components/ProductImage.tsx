import { Image, type ImageProps } from "@chakra-ui/react";
import { useState } from "react";

type Props = Omit<ImageProps, "src" | "alt" | "onError"> & {
  // De donde se pide la imagen en la API, sin la base: "/items/5/image" o "/technical-sheets/2/image"
  path: string;
  // La ruta de la imagen en el bucket (`imagen_ruta`): cambia con cada imagen nueva
  version: string;
  nombre: string;
};

/**
 * La imagen de un producto o de una ficha tecnica, tal como la entrega la API (reglas en
 * "02. Reglas del Negocio").
 *
 * El bucket es privado: la imagen sale de la API, que revisa la sesion. La version (`imagen_ruta`)
 * va en la URL para que el navegador no muestre la vieja que tiene guardada en cache.
 *
 * Si no tiene imagen (version vacia) o la imagen no carga (sesion vencida, el almacen no responde),
 * no se pinta nada en vez de una imagen rota.
 */
export function ProductImage({ path, version, nombre, ...props }: Props) {
  // Se recuerda cual version fallo, no solo "fallo": con una imagen nueva la version cambia y se
  // vuelve a intentar sin necesidad de un efecto que reinicie el estado.
  const [failedVersion, setFailedVersion] = useState<string | null>(null);

  if (!version || failedVersion === version) {
    return null;
  }

  return (
    <Image
      src={`${import.meta.env.VITE_API_URL}${path}?v=${encodeURIComponent(version)}`}
      alt={`Imagen de ${nombre}`}
      onError={() => setFailedVersion(version)}
      {...props}
    />
  );
}
