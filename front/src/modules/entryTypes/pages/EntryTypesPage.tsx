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
import { useCreateEntryType } from "../hooks/useCreateEntryType";
import { useDeleteEntryType } from "../hooks/useDeleteEntryType";
import { useEntryTypes } from "../hooks/useEntryTypes";
import type { EntryType } from "../types";

const GENERIC_ERROR = "No se pudo crear el tipo de entrada. Intenta de nuevo.";
const GENERIC_DELETE_ERROR = "No se pudo eliminar el tipo de entrada. Intenta de nuevo.";

export function EntryTypesPage() {
  const entryTypes = useEntryTypes();
  const createEntryType = useCreateEntryType();
  const deleteEntryType = useDeleteEntryType();
  const [nombre, setNombre] = useState("");
  // El tipo que se está por eliminar: mientras no sea null, el diálogo de confirmación está abierto.
  const [deleting, setDeleting] = useState<EntryType | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // El nombre se manda tal cual: las reglas (obligatorio, largo, repetido) las valida el backend.
    createEntryType.mutate(nombre, { onSuccess: () => setNombre("") });
  }

  function handleConfirmDelete() {
    if (!deleting) {
      return;
    }
    deleteEntryType.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
  }

  // Al cerrar se limpia el error, para que el siguiente tipo no herede el mensaje del anterior.
  function closeDeleteDialog() {
    setDeleting(null);
    deleteEntryType.reset();
  }

  return (
    <Stack gap="6">
      <Heading size="xl">Tipos de entrada</Heading>

      <form noValidate onSubmit={handleSubmit}>
        <HStack align="end">
          <Field.Root invalid={createEntryType.isError} maxW="sm">
            <Field.Label>Nombre</Field.Label>
            <Input value={nombre} onChange={(event) => setNombre(event.target.value)} />
            <Field.ErrorText>
              {backendMessage(createEntryType.error) ?? GENERIC_ERROR}
            </Field.ErrorText>
          </Field.Root>
          <Button type="submit" colorPalette="brand" loading={createEntryType.isPending}>
            Crear
          </Button>
        </HStack>
      </form>

      {entryTypes.isPending && <Text color="fg.muted">Cargando los tipos de entrada…</Text>}
      {entryTypes.isError && (
        <Text color="fg.error">No pudimos cargar los tipos de entrada. Intenta de nuevo.</Text>
      )}
      {entryTypes.data?.length === 0 && (
        <Text color="fg.muted">Todavía no hay tipos de entrada.</Text>
      )}
      {entryTypes.data && entryTypes.data.length > 0 && (
        <List.Root listStyle="none" gap="2" maxW="md">
          {entryTypes.data.map((tipo) => (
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
                  ¿Seguro que quieres eliminar el tipo de entrada {deleting.nombre}? No se puede
                  deshacer.
                </Text>
                {deleteEntryType.isError && (
                  <Text color="fg.error" mt="2">
                    {backendMessage(deleteEntryType.error) ?? GENERIC_DELETE_ERROR}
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
                    loading={deleteEntryType.isPending}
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
