import { Button, Dialog, HStack, Heading, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { TablePagination } from "../../../shared/components/ui/TablePagination";
import { backendMessage } from "../../../shared/lib/backendMessage";
import { formatCop } from "../../../shared/lib/formatters";
import { useEntryTypes } from "../../entryTypes";
import { useBanks } from "../../thirdParties";
import { EntryForm } from "../components/EntryForm";
import { EntryTable } from "../components/EntryTable";
import { useCreateEntry } from "../hooks/useCreateEntry";
import { useDeleteEntry } from "../hooks/useDeleteEntry";
import { useEntries } from "../hooks/useEntries";
import { useUpdateEntry } from "../hooks/useUpdateEntry";
import type { Entry } from "../types";

const GENERIC_ERROR = "No se pudo registrar la entrada. Intenta de nuevo.";
const GENERIC_UPDATE_ERROR = "No se pudo guardar la entrada. Intenta de nuevo.";

export function EntriesPage() {
  const entries = useEntries();
  const entryTypes = useEntryTypes();
  const banks = useBanks();
  const createEntry = useCreateEntry();
  const updateEntry = useUpdateEntry();
  const deleteEntry = useDeleteEntry();
  const [creating, setCreating] = useState(false);
  // La entrada que se está corrigiendo: mientras no sea null, el diálogo de editar está abierto
  const [editing, setEditing] = useState<Entry | null>(null);
  // La entrada que se está por eliminar: mientras no sea null, la confirmación está abierta
  const [deleting, setDeleting] = useState<Entry | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Al editar se ofrece también el banco actual aunque ya esté inactivo: así la entrada se corrige
  // sin cambiarlo (el backend solo valida el medio si cambia), como el acreedor en gastos.
  // Su id 0 no existe en el catálogo: solo sirve de key, porque el desplegable usa el nombre.
  const activeBanks = banks.data ?? [];
  const editBanks =
    editing &&
    editing.medio !== "Efectivo" &&
    !activeBanks.some((bank) => bank.nombre === editing.medio)
      ? [...activeBanks, { id: 0, nombre: editing.medio }]
      : activeBanks;

  // La lista ya llega ordenada del backend; aquí solo se corta la página
  const entradas = entries.data ?? [];
  const totalPages = Math.max(1, Math.ceil(entradas.length / pageSize));
  // Si la página quedó fuera de rango (por ejemplo, al ampliar a 50), se muestra la última
  const currentPage = Math.min(page, totalPages);
  const pageEntradas = entradas.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function handlePageSizeChange(newPageSize: number) {
    setPageSize(newPageSize);
    setPage(1);
  }

  // Al cerrar se limpia el error, para que el siguiente intento no herede el mensaje anterior
  function closeDialog() {
    setCreating(false);
    createEntry.reset();
  }

  // Al cerrar se limpia el error, para que la siguiente entrada no herede el mensaje anterior
  function closeEditDialog() {
    setEditing(null);
    updateEntry.reset();
  }

  function handleConfirmDelete() {
    if (!deleting) {
      return;
    }
    deleteEntry.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
  }

  return (
    <Stack gap="6">
      <HStack justify="space-between">
        <Heading size="xl">Entradas</Heading>
        <Button colorPalette="brand" onClick={() => setCreating(true)}>
          Registrar entrada
        </Button>
      </HStack>

      {entries.isPending && <Text color="fg.muted">Cargando tus entradas…</Text>}
      {entries.isError && (
        <Text color="fg.error">No pudimos cargar tus entradas. Intenta de nuevo.</Text>
      )}
      {entries.data?.length === 0 && <Text color="fg.muted">No tienes entradas registradas</Text>}
      {entradas.length > 0 && (
        <>
          <EntryTable entries={pageEntradas} onEdit={setEditing} onDelete={setDeleting} />
          <TablePagination
            count={entradas.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
            itemsPerPageLabel="Entradas por página"
          />
        </>
      )}

      {creating && (
        <Dialog.Root open onOpenChange={(details) => !details.open && closeDialog()}>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Registrar entrada</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <EntryForm
                  entryTypes={entryTypes.data ?? []}
                  banks={banks.data ?? []}
                  onSubmit={(data) => createEntry.mutate(data, { onSuccess: closeDialog })}
                  isSubmitting={createEntry.isPending}
                  errorMessage={
                    createEntry.isError
                      ? (backendMessage(createEntry.error) ?? GENERIC_ERROR)
                      : null
                  }
                />
              </Dialog.Body>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}

      {editing && (
        <Dialog.Root open onOpenChange={(details) => !details.open && closeEditDialog()}>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Editar entrada</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <EntryForm
                  entry={editing}
                  entryTypes={entryTypes.data ?? []}
                  banks={editBanks}
                  onSubmit={(data) =>
                    updateEntry.mutate({ id: editing.id, data }, { onSuccess: closeEditDialog })
                  }
                  isSubmitting={updateEntry.isPending}
                  errorMessage={
                    updateEntry.isError
                      ? (backendMessage(updateEntry.error) ?? GENERIC_UPDATE_ERROR)
                      : null
                  }
                />
              </Dialog.Body>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}

      {deleting && (
        <Dialog.Root
          role="alertdialog"
          open
          onOpenChange={(details) => !details.open && setDeleting(null)}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Eliminar entrada</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text>
                  La entrada de {deleting.fecha} por {formatCop(deleting.monto)} se oculta de la
                  lista y del flujo de caja. No se puede restaurar.
                </Text>
              </Dialog.Body>
              <Dialog.Footer>
                <HStack>
                  <Button variant="outline" onClick={() => setDeleting(null)}>
                    Cancelar
                  </Button>
                  <Button
                    colorPalette="red"
                    loading={deleteEntry.isPending}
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
