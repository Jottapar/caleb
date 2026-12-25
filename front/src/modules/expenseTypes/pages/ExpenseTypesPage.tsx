import {
  Button,
  Dialog,
  Field,
  HStack,
  Heading,
  Input,
  List,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useState, type FormEvent } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { useCreateExpenseType } from "../hooks/useCreateExpenseType";
import { useDeleteExpenseType } from "../hooks/useDeleteExpenseType";
import { useExpenseTypes } from "../hooks/useExpenseTypes";
import type { ExpenseType } from "../types";

const GENERIC_ERROR = "No se pudo crear el tipo de gasto. Intenta de nuevo.";
const GENERIC_DELETE_ERROR = "No se pudo eliminar el tipo de gasto. Intenta de nuevo.";

export function ExpenseTypesPage() {
  const expenseTypes = useExpenseTypes();
  const createExpenseType = useCreateExpenseType();
  const deleteExpenseType = useDeleteExpenseType();
  const [nombre, setNombre] = useState("");
  // El tipo que se está por eliminar: mientras no sea null, el diálogo de confirmación está abierto.
  const [deleting, setDeleting] = useState<ExpenseType | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // El nombre se manda tal cual: las reglas (obligatorio, largo, repetido) las valida el backend.
    createExpenseType.mutate(nombre, { onSuccess: () => setNombre("") });
  }

  function handleConfirmDelete() {
    if (!deleting) {
      return;
    }
    deleteExpenseType.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
  }

  // Al cerrar se limpia el error, para que el siguiente tipo no herede el mensaje del anterior.
  function closeDeleteDialog() {
    setDeleting(null);
    deleteExpenseType.reset();
  }

  return (
    <Stack gap="6">
      <Heading size="xl">Tipos de gasto</Heading>

      <form noValidate onSubmit={handleSubmit}>
        <HStack align="end">
          <Field.Root invalid={createExpenseType.isError} maxW="sm">
            <Field.Label>Nombre</Field.Label>
            <Input value={nombre} onChange={(event) => setNombre(event.target.value)} />
            <Field.ErrorText>
              {backendMessage(createExpenseType.error) ?? GENERIC_ERROR}
            </Field.ErrorText>
          </Field.Root>
          <Button type="submit" colorPalette="brand" loading={createExpenseType.isPending}>
            Crear
          </Button>
        </HStack>
      </form>

      {expenseTypes.isPending && <Text color="fg.muted">Cargando los tipos de gasto…</Text>}
      {expenseTypes.isError && (
        <Text color="fg.error">No pudimos cargar los tipos de gasto. Intenta de nuevo.</Text>
      )}
      {expenseTypes.data?.length === 0 && (
        <Text color="fg.muted">Todavía no hay tipos de gasto.</Text>
      )}
      {expenseTypes.data && expenseTypes.data.length > 0 && (
        <List.Root listStyle="none" gap="2" maxW="md">
          {expenseTypes.data.map((tipo) => (
            <List.Item key={tipo.id}>
              <HStack justify="space-between">
                <Text>{tipo.nombre}</Text>
                <Button
                  size="xs"
                  variant="outline"
                  colorPalette="red"
                  aria-label={`Eliminar ${tipo.nombre}`}
                  onClick={() => setDeleting(tipo)}
                >
                  Eliminar
                </Button>
              </HStack>
            </List.Item>
          ))}
        </List.Root>
      )}

      {deleting && (
        <Dialog.Root
          role="alertdialog"
          open
          onOpenChange={(details) => !details.open && closeDeleteDialog()}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Eliminar {deleting.nombre}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text>
                  ¿Seguro que quieres eliminar el tipo de gasto {deleting.nombre}? No se puede
                  deshacer.
                </Text>
                {deleteExpenseType.isError && (
                  <Text color="fg.error" mt="2">
                    {backendMessage(deleteExpenseType.error) ?? GENERIC_DELETE_ERROR}
                  </Text>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <HStack>
                  <Button variant="outline" onClick={closeDeleteDialog}>
                    Cancelar
                  </Button>
                  <Button
                    colorPalette="red"
                    loading={deleteExpenseType.isPending}
                    onClick={handleConfirmDelete}
                  >
                    Eliminar
                  </Button>
                </HStack>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}
    </Stack>
  );
}
