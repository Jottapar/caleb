import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api } from "../../../shared/lib/api";
import type { Expense, ExpenseCreate } from "../types";
import { sendExpenseDocument } from "./useUploadExpenseDocument";

// El documento falló DESPUÉS de que el gasto se registró. Es un error aparte para que la pantalla
// pueda decirle al usuario que el gasto sí quedó registrado (igual que la imagen de un producto).
export class ExpenseDocumentSaveError extends Error {
  // El error original (el de axios), para poder leer el mensaje que mandó el backend.
  original: unknown;

  constructor(original: unknown) {
    super("No se pudo guardar el documento");
    this.original = original;
  }
}

type Registration = {
  data: ExpenseCreate;
  documento: File | null; // el que se eligió en el formulario, o null si no se eligió ninguno
};

export function useCreateExpense() {
  const queryClient = useQueryClient();

  return useMutation({
    // Son dos pasos: el documento se sube a un gasto que ya existe, así que primero se registra
    // el gasto y después, con su id, se sube el documento.
    mutationFn: async ({ data, documento }: Registration) => {
      const expense = await api
        .post<Expense>("/expenses", data)
        .then((response) => response.data);
      if (documento) {
        try {
          await sendExpenseDocument(expense.id, documento);
        } catch (error) {
          throw new ExpenseDocumentSaveError(error);
        }
      }
      return expense;
    },
    // onSettled y no onSuccess: si el gasto se registró pero el documento falló, la lista también
    // tiene que mostrarlo. Se devuelve la promesa: el diálogo se cierra con la lista ya al día.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["expenses"] }),
  });
}
