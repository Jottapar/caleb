import { isAxiosError } from "axios";

// El mensaje en español que el backend manda cuando rechaza algo:
// { "error": "business_error", "message": "Una ficha que lleva otras fichas siempre se vende" }.
//
// Recibe cualquier error (unknown) y devuelve ese texto (string), o null si el error no vino del
// backend (sin conexión, un fallo del propio front) o si vino sin mensaje. Quien lo usa decide qué
// mostrar en ese caso, normalmente un mensaje genérico: backendMessage(error) ?? ERROR_GENERICO.
export function backendMessage(error: unknown): string | null {
  return isAxiosError(error) ? error.response?.data?.message || null : null;
}
