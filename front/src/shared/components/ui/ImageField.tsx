import { Button, Field, Image, Input, Stack, Text } from "@chakra-ui/react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { ImageCropDialog } from "./ImageCropDialog";

// Las mismas reglas del backend (es quien manda), para avisar antes de enviar. Los pixeles solo
// los revisa el backend: leerlos aqui exigiria decodificar la imagen.
const TIPOS_IMAGEN = ["image/png", "image/jpeg", "image/webp"];

const PESO_MAXIMO_IMAGEN = 5 * 1024 * 1024; // bytes

// Los textos de cada uso: el logo de la empresa, la imagen de un producto.
export type ImageFieldTexts = {
  label: string; // → "Logo"
  typeError: string; // → "El logo debe ser una imagen PNG, JPG o WebP"
  sizeError: string; // → "El logo no puede pesar más de 5 MB"
  remove: string; // → "Quitar logo"
  removedNote: string; // → "El logo se quitará al guardar."
  previewAlt: string; // → "Vista previa del logo"
  cropTitle: string; // → "Recortar logo"
};

// Lo que el usuario dejo pendiente: un archivo ya recortado, "remove" para quitar la imagen
// actual, o null si no toco nada.
export type PendingImage = File | "remove" | null;

type Props = {
  texts: ImageFieldTexts;
  // La imagen que hay hoy, ya pintada (el logo, la miniatura del producto); null si no hay.
  current: ReactNode | null;
  // Se llama cada vez que cambia lo pendiente. El formulario lo guarda y lo envia al pulsar Guardar.
  onChange: (pending: PendingImage) => void;
};

/**
 * Elegir, recortar en cuadrado, reemplazar o quitar una imagen antes de guardar
 * (reglas del logo y de la imagen del producto en "02. Reglas del Negocio").
 *
 * Nada se sube aqui: el campo solo avisa con `onChange` que hay pendiente. Para dejarlo limpio
 * despues de guardar, el formulario lo vuelve a montar cambiandole la `key`.
 */
export function ImageField({ texts, current, onChange }: Props) {
  // El archivo ya recortado que espera a Guardar, y su vista previa. `previewUrl` es una direccion
  // temporal del navegador; se crea al confirmar el recorte (no en el render) y se libera en el
  // efecto de abajo.
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // La imagen original que el usuario está recortando y su dirección temporal; null si no hay
  // recorte abierto.
  const [cropTarget, setCropTarget] = useState<{ file: File; src: string } | null>(null);
  // "Quitar" solo lo marca; el borrado ocurre al pulsar Guardar, como el resto de los cambios.
  const [removed, setRemoved] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // La direccion temporal retiene la imagen en memoria hasta que se libera. Este efecto la libera
  // cada vez que cambia (se elige otro archivo) y al salir de la pantalla o reiniciar el campo.
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  // Igual que con la vista previa: la dirección temporal de la imagen que se está recortando se
  // libera cuando el recorte se cierra y también si el usuario sale de la pantalla con él abierto.
  useEffect(() => {
    return () => {
      if (cropTarget) {
        URL.revokeObjectURL(cropTarget.src);
      }
    };
  }, [cropTarget]);

  // Solo el formato del archivo original: el peso se revisa después, sobre la imagen ya recortada.
  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const elegido = event.target.files?.[0] ?? null;
    const nuevoError = elegido && !TIPOS_IMAGEN.includes(elegido.type) ? texts.typeError : null;
    setError(nuevoError);
    if (nuevoError) {
      // Un archivo rechazado no se queda elegido, y el campo se vacia para que no siga mostrando
      // el nombre de un archivo que no vale. Una imagen que ya se habia recortado y confirmado no
      // se toca: solo la reemplaza otra cuyo recorte se confirme.
      event.target.value = "";
      return;
    }
    // El archivo elegido todavía no es la imagen: primero se recorta. Guardar nunca envía la
    // original sin recortar, porque lo pendiente solo cambia al confirmar el recorte.
    setCropTarget(elegido ? { file: elegido, src: URL.createObjectURL(elegido) } : null);
  }

  // Igual que un archivo rechazado: no se queda elegido y el campo se vacía para que no siga
  // mostrando el nombre de un archivo que no se va a usar.
  function clearInput() {
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  function handleCropCancel() {
    setCropTarget(null);
    clearInput();
  }

  // Recibe la imagen ya recortada. Cierra el recorte y, si no pesa de más, la deja pendiente,
  // con su vista previa.
  function handleCropConfirm(cropped: File) {
    setCropTarget(null);
    if (cropped.size > PESO_MAXIMO_IMAGEN) {
      setError(texts.sizeError);
      clearInput();
      return;
    }
    setFile(cropped);
    setPreviewUrl(URL.createObjectURL(cropped));
    onChange(cropped);
    // La imagen ya quedó elegida (recortada, con su vista previa). Se vacía el campo del archivo
    // original: si siguiera ahí, el navegador no avisaría al elegir ese mismo archivo otra vez
    // y el usuario no podría volver a recortarlo.
    clearInput();
  }

  function handleRemove(quitar: boolean) {
    setRemoved(quitar);
    onChange(quitar ? "remove" : null);
  }

  return (
    <>
      <Field.Root invalid={Boolean(error)}>
        <Field.Label>{texts.label}</Field.Label>
        <Input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
        />
        <Field.HelperText>PNG, JPG o WebP, de hasta 5 MB.</Field.HelperText>
        <Field.ErrorText>{error}</Field.ErrorText>
      </Field.Root>
      {!previewUrl && current && !removed && (
        <Stack alignSelf="start" gap="2">
          {current}
          <Button type="button" variant="outline" size="sm" onClick={() => handleRemove(true)}>
            {texts.remove}
          </Button>
        </Stack>
      )}
      {current && removed && !previewUrl && (
        <Stack alignSelf="start" gap="2">
          <Text color="fg.muted">{texts.removedNote}</Text>
          <Button type="button" variant="outline" size="sm" onClick={() => handleRemove(false)}>
            Deshacer
          </Button>
        </Stack>
      )}
      {previewUrl && file && (
        <Image src={previewUrl} alt={texts.previewAlt} maxH="32" alignSelf="start" />
      )}

      {cropTarget && (
        <ImageCropDialog
          title={texts.cropTitle}
          file={cropTarget.file}
          imageSrc={cropTarget.src}
          onConfirm={handleCropConfirm}
          onCancel={handleCropCancel}
        />
      )}
    </>
  );
}
