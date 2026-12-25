import { Button, HStack, Link } from "@chakra-ui/react";
import { useRef } from "react";

import type { Expense } from "../types";

type Props = {
  expense: Expense;
  onUpload: (file: File) => void; // adjuntar o cambiar: los dos suben un archivo
  onRemove: () => void; // abre la confirmación de quitar
  isUploading: boolean;
};

// Lo que el navegador deja elegir; el backend igual revisa el tipo real del archivo
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

export function ExpenseDocumentCell({ expense, onUpload, onRemove, isUploading }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const tieneDocumento = Boolean(expense.adjunto_ruta);

  // El mismo selector sirve para adjuntar y para cambiar: el backend reemplaza el anterior
  const selector = (
    <input
      ref={input}
      type="file"
      accept={ACCEPT}
      hidden
      aria-label={`${tieneDocumento ? "Cambiar" : "Adjuntar"} documento de ${expense.numero_documento}`}
      onChange={(event) => {
        const file = event.target.files?.[0];
        // Se vacía para que elegir el mismo archivo otra vez (tras un error) vuelva a dispararse
        event.target.value = "";
        if (file) {
          onUpload(file);
        }
      }}
    />
  );

  if (!tieneDocumento) {
    return (
      <>
        {selector}
        <Button
          size="xs"
          variant="outline"
          loading={isUploading}
          onClick={() => input.current?.click()}
        >
          Adjuntar
        </Button>
      </>
    );
  }

  return (
    <HStack gap="2">
      {selector}
      <Link
        // El bucket es privado: el documento sale de la API, que revisa la sesión. La ruta va como
        // versión para que el navegador no muestre uno viejo guardado en caché.
        href={`${import.meta.env.VITE_API_URL}/expenses/${expense.id}/document?v=${encodeURIComponent(expense.adjunto_ruta)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Ver documento
      </Link>
      <Button
        size="xs"
        variant="outline"
        loading={isUploading}
        onClick={() => input.current?.click()}
      >
        Cambiar
      </Button>
      <Button size="xs" variant="outline" colorPalette="red" onClick={onRemove}>
        Quitar
      </Button>
    </HStack>
  );
}
