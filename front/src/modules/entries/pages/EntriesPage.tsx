import { Button, Dialog, HStack, Heading, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { TablePagination } from "../../../shared/components/ui/TablePagination";
import { backendMessage } from "../../../shared/lib/backendMessage";
import { useEntryTypes } from "../../entryTypes";
import { useBanks } from "../../thirdParties";
import { EntryForm } from "../components/EntryForm";
import { EntryTable } from "../components/EntryTable";
import { useCreateEntry } from "../hooks/useCreateEntry";
import { useEntries } from "../hooks/useEntries";

const GENERIC_ERROR = "No se pudo registrar la entrada. Intenta de nuevo.";

export function EntriesPage() {
  const entries = useEntries();
  const entryTypes = useEntryTypes();
  const banks = useBanks();
  const createEntry = useCreateEntry();
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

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
          <EntryTable entries={pageEntradas} />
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
    </Stack>
  );
}
