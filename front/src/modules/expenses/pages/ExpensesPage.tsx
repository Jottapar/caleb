import { Button, Dialog, HStack, Heading, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { TablePagination } from "../../../shared/components/ui/TablePagination";
import { backendMessage } from "../../../shared/lib/backendMessage";
import { normalizeText } from "../../../shared/lib/normalizeText";
import { useExpenseTypes } from "../../expenseTypes";
import { useThirdParties } from "../../thirdParties";
import { ExpenseFilters } from "../components/ExpenseFilters";
import { ExpenseForm } from "../components/ExpenseForm";
import { ExpenseTable } from "../components/ExpenseTable";
import {
  ExpenseDocumentSaveError,
  useCreateExpense,
} from "../hooks/useCreateExpense";
import { useDeleteExpense } from "../hooks/useDeleteExpense";
import { useExpenses } from "../hooks/useExpenses";
import { useRemoveExpenseDocument } from "../hooks/useRemoveExpenseDocument";
import { useUpdateExpense } from "../hooks/useUpdateExpense";
import { useUploadExpenseDocument } from "../hooks/useUploadExpenseDocument";
import type { Expense } from "../types";

const GENERIC_ERROR = "No se pudo registrar el gasto. Intenta de nuevo.";
const GENERIC_UPDATE_ERROR = "No se pudo guardar el gasto. Intenta de nuevo.";
const GENERIC_DELETE_ERROR = "No se pudo eliminar el gasto. Intenta de nuevo.";
const GENERIC_REMOVE_ERROR = "No se pudo quitar el documento. Intenta de nuevo.";
const GENERIC_UPLOAD_ERROR =
  "No se pudo adjuntar el documento. Intenta de nuevo.";

type ExpenseFilterValues = {
  texto: string;
  tipoGastoId: string;
  desde: string;
  hasta: string;
};

const NO_FILTERS: ExpenseFilterValues = {
  texto: "",
  tipoGastoId: "",
  desde: "",
  hasta: "",
};

// Busca en la descripción, el acreedor y el número de factura, sin mayúsculas ni tildes, y filtra
// por tipo y por fecha (desde y hasta, inclusivas). Las fechas son texto "AAAA-MM-DD", así que
// comparar el texto es comparar las fechas. No reordena: la lista ya llega ordenada del backend.
function filterExpenses(gastos: Expense[], filters: ExpenseFilterValues) {
  const buscado = normalizeText(filters.texto);
  return gastos.filter(
    (gasto) =>
      [gasto.descripcion, gasto.tercero_nombre, gasto.numero_documento].some(
        (campo) => normalizeText(campo).includes(buscado),
      ) &&
      (!filters.tipoGastoId ||
        gasto.tipo_gasto_id === Number(filters.tipoGastoId)) &&
      (!filters.desde || gasto.fecha >= filters.desde) &&
      (!filters.hasta || gasto.fecha <= filters.hasta),
  );
}

export function ExpensesPage() {
  const expenses = useExpenses();
  const expenseTypes = useExpenseTypes();
  const thirdParties = useThirdParties();
  const createExpense = useCreateExpense();
  const uploadDocument = useUploadExpenseDocument();
  const removeDocument = useRemoveExpenseDocument();
  const updateExpense = useUpdateExpense();
  const deleteExpense = useDeleteExpense();
  // El gasto que se está por eliminar: mientras no sea null, la confirmación está abierta
  const [deleting, setDeleting] = useState<Expense | null>(null);
  // El gasto que se está editando: mientras no sea null, el diálogo «Editar gasto» está abierto
  const [editing, setEditing] = useState<Expense | null>(null);
  // El gasto cuyo documento se está por quitar: mientras no sea null, la confirmación está abierta
  const [removing, setRemoving] = useState<Expense | null>(null);
  const [creating, setCreating] = useState(false);
  // El aviso de un gasto que se registró sin su documento; queda encima de la lista
  const [documentWarning, setDocumentWarning] = useState<string | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Un gasto solo se le registra a un acreedor activo, igual que la compra con los proveedores
  const creditors = (thirdParties.data ?? []).filter(
    (thirdParty) => thirdParty.tipo === "acreedor" && thirdParty.activo,
  );

  // Al editar se ofrece también el acreedor actual, aunque esté inactivo: así el gasto se corrige
  // sin cambiarlo (el backend solo valida el acreedor si cambia), como en compras
  const editCreditors = (thirdParties.data ?? []).filter(
    (thirdParty) =>
      (thirdParty.tipo === "acreedor" && thirdParty.activo) ||
      thirdParty.id === editing?.tercero_id,
  );

  // La lista ya llega ordenada del backend; aquí se filtra y se corta la página
  const todosLosGastos = expenses.data ?? [];
  const gastos = filterExpenses(todosLosGastos, filters);
  const totalPages = Math.max(1, Math.ceil(gastos.length / pageSize));
  // Si la página quedó fuera de rango (por ejemplo, al ampliar a 50), se muestra la última
  const currentPage = Math.min(page, totalPages);
  const pageGastos = gastos.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  // Cambiar un filtro vuelve a la primera página: la que se veía puede no existir en el resultado
  function changeFilter(field: keyof ExpenseFilterValues, value: string) {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
  }

  function clearFilters() {
    setFilters(NO_FILTERS);
    setPage(1);
  }

  function handlePageSizeChange(newPageSize: number) {
    setPageSize(newPageSize);
    setPage(1);
  }

  function handleConfirmRemove() {
    if (!removing) {
      return;
    }
    removeDocument.mutate(removing.id, { onSuccess: () => setRemoving(null) });
  }

  // Al cerrar se limpia el error, para que el siguiente gasto no herede el mensaje del anterior
  function closeRemoveDialog() {
    setRemoving(null);
    removeDocument.reset();
  }

  function handleConfirmDelete() {
    if (!deleting) {
      return;
    }
    deleteExpense.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
  }

  // Al cerrar se limpia el error, para que el siguiente gasto no herede el mensaje del anterior
  function closeDeleteDialog() {
    setDeleting(null);
    deleteExpense.reset();
  }

  function closeEditDialog() {
    setEditing(null);
    updateExpense.reset();
  }

  // Al cerrar se limpia el error, para que el siguiente intento no herede el mensaje anterior
  function closeDialog() {
    setCreating(false);
    createExpense.reset();
  }

  return (
    <Stack gap="6">
      <HStack justify="space-between">
        <Heading size="xl">Gastos</Heading>
        <Button colorPalette="brand" onClick={() => setCreating(true)}>
          Registrar gasto
        </Button>
      </HStack>

      {documentWarning && <Text color="fg.warning">{documentWarning}</Text>}
      {expenses.isPending && <Text color="fg.muted">Cargando tus gastos…</Text>}
      {expenses.isError && (
        <Text color="fg.error">
          No pudimos cargar tus gastos. Intenta de nuevo.
        </Text>
      )}
      {expenses.data?.length === 0 && (
        <Text color="fg.muted">No tienes gastos registrados</Text>
      )}
      {todosLosGastos.length > 0 && (
        <ExpenseFilters
          expenseTypes={expenseTypes.data ?? []}
          texto={filters.texto}
          onTextoChange={(texto) => changeFilter("texto", texto)}
          tipoGastoId={filters.tipoGastoId}
          onTipoGastoIdChange={(id) => changeFilter("tipoGastoId", id)}
          desde={filters.desde}
          onDesdeChange={(fecha) => changeFilter("desde", fecha)}
          hasta={filters.hasta}
          onHastaChange={(fecha) => changeFilter("hasta", fecha)}
          onClear={clearFilters}
        />
      )}
      {todosLosGastos.length > 0 && gastos.length === 0 && (
        <Text color="fg.muted">No hay gastos que coincidan con los filtros</Text>
      )}
      {gastos.length > 0 && (
        <>
          {uploadDocument.isError && (
            <Text color="fg.error">
              {backendMessage(uploadDocument.error) ?? GENERIC_UPLOAD_ERROR}
            </Text>
          )}
          <ExpenseTable
            expenses={pageGastos}
            onEdit={setEditing}
            onDelete={setDeleting}
            onUploadDocument={(expense, file) =>
              uploadDocument.mutate({ id: expense.id, file })
            }
            onRemoveDocument={setRemoving}
            uploadingId={
              uploadDocument.isPending
                ? (uploadDocument.variables?.id ?? null)
                : null
            }
          />
          <TablePagination
            itemsPerPageLabel="Gastos por página"
            count={gastos.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
          />
        </>
      )}

      {removing && (
        <Dialog.Root
          role="alertdialog"
          open
          onOpenChange={(details) => !details.open && closeRemoveDialog()}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Quitar el documento de {removing.numero_documento}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text>¿Seguro que quieres quitar el documento? No se puede deshacer.</Text>
                {removeDocument.isError && (
                  <Text color="fg.error" mt="2">
                    {backendMessage(removeDocument.error) ?? GENERIC_REMOVE_ERROR}
                  </Text>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <HStack>
                  <Button variant="outline" onClick={closeRemoveDialog}>
                    Cancelar
                  </Button>
                  <Button
                    colorPalette="red"
                    loading={removeDocument.isPending}
                    onClick={handleConfirmRemove}
                  >
                    Quitar
                  </Button>
                </HStack>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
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
                <Dialog.Title>Eliminar el gasto {deleting.numero_documento}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text>El gasto se oculta de la lista y no se puede restaurar.</Text>
                {deleteExpense.isError && (
                  <Text color="fg.error" mt="2">
                    {backendMessage(deleteExpense.error) ?? GENERIC_DELETE_ERROR}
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
                    loading={deleteExpense.isPending}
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

      {editing && (
        <Dialog.Root
          open
          onOpenChange={(details) => !details.open && closeEditDialog()}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Editar gasto</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                {(expenseTypes.isPending || thirdParties.isPending) && (
                  <Text color="fg.muted">Cargando el formulario…</Text>
                )}
                {(expenseTypes.isError || thirdParties.isError) && (
                  <Text color="fg.error">
                    No pudimos cargar los tipos de gasto o los acreedores.
                    Intenta de nuevo.
                  </Text>
                )}
                {expenseTypes.data && thirdParties.data && (
                  <ExpenseForm
                    expense={editing}
                    expenseTypes={expenseTypes.data}
                    creditors={editCreditors}
                    // Solo viaja lo que se corrige: la factura y la condición no se editan.
                    // El formulario trae el vencimiento solo a crédito.
                    onSubmit={(data) =>
                      updateExpense.mutate(
                        {
                          id: editing.id,
                          data: {
                            tipo_gasto_id: data.tipo_gasto_id,
                            tercero_id: data.tercero_id,
                            descripcion: data.descripcion,
                            monto: data.monto,
                            fecha: data.fecha,
                            fecha_vencimiento: data.fecha_vencimiento,
                          },
                        },
                        { onSuccess: closeEditDialog },
                      )
                    }
                    isSubmitting={updateExpense.isPending}
                    errorMessage={
                      updateExpense.isError
                        ? (backendMessage(updateExpense.error) ??
                          GENERIC_UPDATE_ERROR)
                        : null
                    }
                  />
                )}
              </Dialog.Body>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}

      {creating && (
        <Dialog.Root
          open
          onOpenChange={(details) => !details.open && closeDialog()}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Registrar gasto</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                {(expenseTypes.isPending || thirdParties.isPending) && (
                  <Text color="fg.muted">Cargando el formulario…</Text>
                )}
                {(expenseTypes.isError || thirdParties.isError) && (
                  <Text color="fg.error">
                    No pudimos cargar los tipos de gasto o los acreedores.
                    Intenta de nuevo.
                  </Text>
                )}
                {expenseTypes.data && thirdParties.data && (
                  <ExpenseForm
                    expenseTypes={expenseTypes.data}
                    creditors={creditors}
                    onSubmit={(data, documento) => {
                      createExpense.reset();
                      setDocumentWarning(null);
                      createExpense.mutate(
                        { data, documento },
                        {
                          onSuccess: closeDialog,
                          // El gasto ya quedó registrado: el diálogo se cierra para que guardar
                          // otra vez no lo repita, y el aviso queda encima de la lista. El
                          // documento se adjunta después desde «Adjuntar».
                          onError: (error) => {
                            if (error instanceof ExpenseDocumentSaveError) {
                              closeDialog();
                              setDocumentWarning(
                                `El gasto se registró, pero el documento no: ${backendMessage(error.original) ?? "no se pudo guardar"}`,
                              );
                            }
                          },
                        },
                      );
                    }}
                    isSubmitting={createExpense.isPending}
                    errorMessage={
                      createExpense.isError
                        ? (backendMessage(createExpense.error) ?? GENERIC_ERROR)
                        : null
                    }
                  />
                )}
              </Dialog.Body>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}
    </Stack>
  );
}
