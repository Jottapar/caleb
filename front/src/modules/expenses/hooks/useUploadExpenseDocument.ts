import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import { shrinkPhoto } from "../lib/shrinkPhoto";

// Sube el documento a un gasto que ya existe. La usan «Adjuntar» en la lista y «Registrar gasto».
// Recibe el id del gasto y el archivo que eligió el usuario; no devuelve nada (el backend
// responde 204). Una foto se achica antes de enviarla; un PDF va tal cual (no se puede achicar).
export async function sendExpenseDocument(
  id: number,
  file: File,
): Promise<void> {
  const documento = file.type.startsWith("image/")
    ? await shrinkPhoto(file)
    : file;
  const body = new FormData();
  body.append("file", documento);
  await api.put(`/expenses/${id}/document`, body);
}

type Upload = { id: number; file: File };

export function useUploadExpenseDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, file }: Upload) => sendExpenseDocument(id, file),
    // La lista trae `adjunto_ruta`: al volver a pedirla, la fila pasa a «Ver documento»
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["expenses"] }),
  });
}
