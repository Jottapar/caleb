import {
  Button,
  Center,
  Dialog,
  Drawer,
  Heading,
  HStack,
  Spinner,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useState } from "react";

import type { PendingImage } from "../../../shared/components/ui/ImageField";
import { TablePagination } from "../../../shared/components/ui/TablePagination";
import { backendMessage } from "../../../shared/lib/backendMessage";
import { formatStock } from "../../../shared/lib/formatters";
import { normalizeText } from "../../../shared/lib/normalizeText";
import { PAGE_SIZE } from "../../../shared/lib/pagination";
import { useDebouncedValue } from "../../../shared/lib/useDebouncedValue";
import {
  CreateTechnicalSheetDialog,
  EditTechnicalSheetDrawer,
  SheetImageSaveError,
  type TechnicalSheet,
  type SupplyPicker,
  type TechnicalSheetCreate,
  useCreateTechnicalSheet,
  useDeleteTechnicalSheet,
  useSetTechnicalSheetActive,
  useTechnicalSheets,
  useUpdateTechnicalSheet,
} from "../../technicalSheets";
import { AddStockCartDialog } from "../components/AddStockCartDialog";
import { ItemCombobox } from "../components/ItemCombobox";
import { itemKey } from "../itemKey";
import { ItemFilters } from "../components/ItemFilters";
import { ItemForm } from "../components/ItemForm";
import { ItemTable } from "../components/ItemTable";
import { ProductImage } from "../components/ProductImage";
import { ProductLabelsDialog, type LabelData } from "../components/ProductLabelsDialog";
import { RestoreItemsDialog } from "../components/RestoreItemsDialog";
import { useAddStockBulk } from "../hooks/useAddStockBulk";
import { ItemImageSaveError, useCreateItem } from "../hooks/useCreateItem";
import { useDeleteItem } from "../hooks/useDeleteItem";
import { useItemsPage } from "../hooks/useItemsPage";
import { useUpdateItem } from "../hooks/useUpdateItem";
import type {
  Item,
  ItemCreate,
  ItemUpdate,
  ProductRow,
  StockCartLine,
} from "../types";

const GENERIC_DEACTIVATE_ERROR =
  "No se pudo desactivar. Intenta de nuevo.";
const GENERIC_ACTIVATE_ERROR = "No se pudo activar. Intenta de nuevo.";
const GENERIC_ADD_ERROR =
  "No se pudo actualizar las existencias. Intenta de nuevo.";
const GENERIC_EDIT_SHEET_ERROR =
  "No se pudo editar la ficha técnica. Intenta de nuevo.";
const GENERIC_SHEET_ERROR =
  "No se pudo crear la ficha técnica. Intenta de nuevo.";

function getErrorMessage(
  isError: boolean,
  error: unknown,
  errorGenerico: string,
) {
  if (!isError) {
    return null;
  }
  return backendMessage(error) ?? errorGenerico;
}

type View = "activos" | "inactivos";

function rowName(row: ProductRow) {
  return row.kind === "sheet" ? row.sheet.nombre : row.item.nombre;
}

// La pestaña de fichas técnicas todavía filtra y pagina en el navegador: la lista de fichas llega
// completa hasta la historia 7k. Sin mayúsculas ni tildes, como la búsqueda del backend.
function filterSheets(sheets: TechnicalSheet[], name: string, activos: boolean) {
  const search = normalizeText(name);
  return sheets.filter(
    (sheet) => sheet.activo === activos && normalizeText(sheet.nombre).includes(search),
  );
}

// En Productos se elige qué se ve: los productos o las fichas técnicas (historia 3z).
type Tab = "items" | "sheets";

type Props = {
  // La misma página sirve para Productos (lo que se vende) e Insumos (lo que se gasta en las fichas).
  kind?: "products" | "supplies";
};

export function ItemsPage({ kind = "products" }: Props) {
  const isSupplies = kind === "supplies";
  // La palabra con la que cada pantalla nombra sus ítems en los textos
  const noun = isSupplies ? "insumo" : "producto";
  // Los errores genéricos de guardar y eliminar nombran lo que se estaba guardando o eliminando
  const errorGuardar = `No se pudo guardar el ${noun}. Intenta de nuevo.`;
  const errorEliminar = `No se pudo eliminar el ${noun}. Intenta de nuevo.`;
  const sheets = useTechnicalSheets();
  const createSheet = useCreateTechnicalSheet();
  const updateSheet = useUpdateTechnicalSheet();
  const setSheetActive = useSetTechnicalSheetActive();
  const deleteSheet = useDeleteTechnicalSheet();
  const createItem = useCreateItem();
  const updateItem = useUpdateItem();
  const deleteItem = useDeleteItem();
  const addStockBulk = useAddStockBulk();
  const [creating, setCreating] = useState(false);
  const [creatingSheet, setCreatingSheet] = useState(false);
  const [editingSheet, setEditingSheet] = useState<TechnicalSheet | null>(null);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [deletingItem, setDeletingItem] = useState<Item | null>(null);
  // Si la ventana de «Restaurar productos» está abierta
  const [isRestoreOpen, setIsRestoreOpen] = useState(false);
  // El aviso de que un producto se creó pero su imagen no (la ventana de crear ya se cerró).
  const [imageWarning, setImageWarning] = useState<string | null>(null);
  // El producto del que se están imprimiendo etiquetas (null: la ventana está cerrada)
  const [labels, setLabels] = useState<LabelData | null>(null);
  const [deletingSheet, setDeletingSheet] = useState<TechnicalSheet | null>(
    null,
  );
  const [isAddStockDialogOpen, setIsAddStockDialogOpen] = useState(false);
  const [cartLines, setCartLines] = useState<StockCartLine[]>([]);
  const [page, setPage] = useState(1);
  const [nameFilter, setNameFilter] = useState("");
  const [tab, setTab] = useState<Tab>("items");
  const [view, setView] = useState<View>("activos");
  // La fila (producto o ficha) que se está por desactivar: mientras haya una, se pide confirmación.
  const [deactivating, setDeactivating] = useState<ProductRow | null>(null);

  // El selector de insumo de la ficha técnica (historia 3aa): busca en el backend los insumos
  // activos, los únicos que pueden entrar en una ficha. Se arma aquí porque technicalSheets no
  // depende de items.
  const renderSupplyPicker: SupplyPicker = (selected, onSelect) => (
    <ItemCombobox
      label="Insumo"
      placeholder="Elige un insumo"
      pantalla="insumos"
      onlyActive
      selected={selected ? { key: itemKey(selected), nombre: selected.nombre } : null}
      onSelectItem={onSelect}
      emptyText='No tienes productos marcados como insumo. Marca "Es insumo" en un producto para poder usarlo aquí.'
    />
  );
  const showingSheets = !isSupplies && tab === "sheets";
  // Al backend va lo escrito cuando se deja de escribir, no cada letra
  const search = useDebouncedValue(nameFilter);
  // La tabla de productos o de insumos: el backend trae solo esta página, de esta pantalla, con
  // la búsqueda y la vista puestas (historia 3z).
  const itemsPage = useItemsPage(
    isSupplies ? "insumos" : "productos",
    page,
    search,
    view === "activos",
  );

  // Lo que se muestra: una página de productos o de insumos, o una de fichas
  const sheetsFiltered = filterSheets(sheets.data ?? [], search, view === "activos");
  const shown = showingSheets ? sheets : itemsPage;
  const total = showingSheets ? sheetsFiltered.length : (itemsPage.data?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageRows: ProductRow[] = showingSheets
    ? sheetsFiltered
        .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
        .map((sheet): ProductRow => ({ kind: "sheet", sheet }))
    : (itemsPage.data?.items ?? []).map((item): ProductRow => ({ kind: "item", item }));

  // Si al eliminar se vacía la última página, se pasa a la última que existe. Se ajusta durante
  // el render, sin efecto: React vuelve a pintar con la página nueva.
  if (shown.data && pageRows.length === 0 && page > totalPages) {
    setPage(totalPages);
  }

  // Con otro filtro los resultados son otros: se empieza desde la primera pagina.
  function handleNameFilterChange(name: string) {
    setNameFilter(name);
    setPage(1);
  }

  // El mismo diálogo sirve para eliminar un producto o una ficha: solo uno de los dos está elegido.
  const deactivateErrorMessage =
    deactivating?.kind === "sheet"
      ? getErrorMessage(
          setSheetActive.isError,
          setSheetActive.error,
          GENERIC_DEACTIVATE_ERROR,
        )
      : getErrorMessage(
          updateItem.isError,
          updateItem.error,
          GENERIC_DEACTIVATE_ERROR,
        );
  // Activar no tiene diálogo: si falla, el aviso va arriba de la tabla. Activar y desactivar usan
  // la misma petición, así que solo se muestra cuando lo que falló fue activar (activo: true);
  // el error de desactivar se ve en su diálogo. Al volver a intentar, el aviso se borra solo.
  const activateErrorMessage =
    setSheetActive.variables?.activo === true
      ? getErrorMessage(setSheetActive.isError, setSheetActive.error, GENERIC_ACTIVATE_ERROR)
      : null;
  const deletingName = deletingItem?.nombre ?? deletingSheet?.nombre ?? "";
  const activeDelete = deletingSheet ? deleteSheet : deleteItem;
  const deleteErrorMessage = getErrorMessage(
    activeDelete.isError,
    activeDelete.error,
    errorEliminar,
  );

  function handleOpenCreate() {
    // Limpia el error de un intento anterior para que no aparezca al reabrir la ventana.
    createItem.reset();
    setImageWarning(null);
    setCreating(true);
  }

  function handleOpenCreateSheet() {
    // Limpia el error y el aviso de la imagen de un intento anterior, como al crear un producto.
    createSheet.reset();
    setImageWarning(null);
    setCreatingSheet(true);
  }

  function handleCreateSheet(data: TechnicalSheetCreate, imagen: PendingImage) {
    createSheet.mutate(
      { data, imagen },
      {
        onSuccess: () => setCreatingSheet(false),
        // La ficha ya quedó creada: la ventana se cierra para que guardar otra vez no la repita,
        // y el aviso queda arriba de la tabla. La imagen se puede subir desde Editar.
        onError: (error) => {
          if (error instanceof SheetImageSaveError) {
            setCreatingSheet(false);
            setImageWarning(
              `La ficha se guardó, pero la imagen no: ${backendMessage(error.original) ?? "no se pudo guardar"}`,
            );
          }
        },
      },
    );
  }

  function handleOpenEditSheet(sheet: TechnicalSheet) {
    updateSheet.reset();
    setEditingSheet(sheet);
  }

  function handleUpdateSheet(data: TechnicalSheetCreate, imagen: PendingImage) {
    if (!editingSheet) {
      return;
    }
    updateSheet.mutate(
      { id: editingSheet.id, data, imagen },
      { onSuccess: () => setEditingSheet(null) },
    );
  }

  // La ventana se cierra solo si el backend guardó: si falla, queda abierta con los
  // datos escritos y el error a la vista para que el usuario corrija.
  function handleCreate(data: ItemCreate, imagen: PendingImage) {
    createItem.mutate(
      { data, imagen },
      {
        onSuccess: () => setCreating(false),
        // El producto ya quedó creado: la ventana se cierra para que guardar otra vez no lo
        // repita, y el aviso queda arriba de la tabla. La imagen se puede subir desde Editar.
        onError: (error) => {
          if (error instanceof ItemImageSaveError) {
            setCreating(false);
            setImageWarning(
              `El ${noun} se guardó, pero la imagen no: ${backendMessage(error.original) ?? "no se pudo guardar"}`,
            );
          }
        },
      },
    );
  }

  // Productos o fichas: lo que se ve es otro, se empieza desde la primera página
  function handleTabChange(newTab: Tab) {
    setTab(newTab);
    setPage(1);
  }

  function handleViewChange(newView: View) {
    setView(newView);
    setPage(1);
    // El aviso de un intento fallido de activar es de la vista Inactivos: no se arrastra a otra
    setSheetActive.reset();
  }

  // Activar es reversible y no pierde nada: cambia directo. Desactivar pide confirmación.
  function handleSetActive(row: ProductRow, activo: boolean) {
    if (!activo) {
      updateItem.reset();
      setSheetActive.reset();
      setDeactivating(row);
      return;
    }
    if (row.kind === "sheet") {
      setSheetActive.mutate({ id: row.sheet.id, activo });
    } else {
      updateItem.mutate({ id: row.item.id, data: { activo } });
    }
  }

  function handleCloseDeactivate() {
    setDeactivating(null);
    updateItem.reset();
    setSheetActive.reset();
  }

  // El diálogo se cierra solo si el backend desactivó: si lo rechaza (un insumo que una ficha
  // activa usa), queda abierto con el mensaje del backend a la vista.
  function handleConfirmDeactivate() {
    if (!deactivating) {
      return;
    }
    const onSuccess = () => setDeactivating(null);
    if (deactivating.kind === "sheet") {
      setSheetActive.mutate(
        { id: deactivating.sheet.id, activo: false },
        { onSuccess },
      );
    } else {
      updateItem.mutate(
        { id: deactivating.item.id, data: { activo: false } },
        { onSuccess },
      );
    }
  }

  function handleUpdate(data: ItemUpdate, imagen: PendingImage) {
    if (!editingItem) {
      return;
    }
    updateItem.mutate(
      { id: editingItem.id, data, imagen },
      { onSuccess: () => setEditingItem(null) },
    );
  }

  function handleCloseDeleteDialog() {
    setDeletingItem(null);
    setDeletingSheet(null);
    deleteItem.reset();
    deleteSheet.reset();
  }

  function handleAddCartLine(linea: StockCartLine) {
    setCartLines((lineas) => [
      ...lineas.filter((l) => l.itemId !== linea.itemId),
      linea,
    ]);
  }

  function handleRemoveCartLine(itemId: number) {
    setCartLines((lineas) => lineas.filter((linea) => linea.itemId !== itemId));
  }

  function handleConfirmDelete() {
    if (deletingSheet) {
      deleteSheet.mutate(deletingSheet.id, {
        onSuccess: () => setDeletingSheet(null),
      });
      return;
    }
    if (deletingItem) {
      deleteItem.mutate(deletingItem.id, {
        onSuccess: () => setDeletingItem(null),
      });
    }
  }

  function handleCloseAddStockDialog() {
    setIsAddStockDialogOpen(false);
    addStockBulk.reset();
  }

  function handleConfirmAddStock() {
    addStockBulk.mutate(cartLines, {
      onSuccess: () => {
        setCartLines([]);
        setIsAddStockDialogOpen(false);
      },
    });
  }

  return (
    <Stack gap="6">
      <HStack justify="space-between">
        <Heading size="xl">{isSupplies ? "Insumos" : "Productos"}</Heading>
        <HStack>
          <Button
            variant="outline"
            onClick={() => setIsAddStockDialogOpen(true)}
          >
            Agregar existencias
          </Button>
          {/* Las fichas técnicas solo viven en Productos. */}
          {isSupplies && (
            <>
              {/* Siempre a la vista: si se eliminan todos los insumos, desde aquí se restauran. */}
              <Button variant="outline" onClick={() => setIsRestoreOpen(true)}>
                Restaurar insumos
              </Button>
              <Button colorPalette="brand" onClick={handleOpenCreate}>
                Crear insumo
              </Button>
            </>
          )}
          {!isSupplies && (
            <>
              {/* Siempre a la vista: si se eliminan todos los productos, desde aquí se restauran. */}
              <Button variant="outline" onClick={() => setIsRestoreOpen(true)}>
                Restaurar productos
              </Button>
              <Button variant="outline" onClick={handleOpenCreateSheet}>
                Crear ficha técnica
              </Button>
              <Button colorPalette="brand" onClick={handleOpenCreate}>
                Crear producto
              </Button>
            </>
          )}
        </HStack>
      </HStack>

      {shown.isPending && (
        <Center py="8">
          <Spinner />
        </Center>
      )}

      {shown.isError && (
        <Text color="fg.error">
          {showingSheets
            ? "No pudimos cargar tus fichas técnicas. Intenta de nuevo."
            : `No pudimos cargar tus ${noun}s. Intenta de nuevo.`}
        </Text>
      )}

      {imageWarning && <Text color="fg.error">{imageWarning}</Text>}

      {activateErrorMessage && <Text color="fg.error">{activateErrorMessage}</Text>}

      {shown.data && (
        <>
          {/* Las fichas técnicas solo viven en Productos, en su propia pestaña (historia 3z) */}
          {!isSupplies && (
            <HStack>
              <Button
                variant={tab === "items" ? "solid" : "outline"}
                aria-pressed={tab === "items"}
                onClick={() => handleTabChange("items")}
              >
                Productos
              </Button>
              <Button
                variant={tab === "sheets" ? "solid" : "outline"}
                aria-pressed={tab === "sheets"}
                onClick={() => handleTabChange("sheets")}
              >
                Fichas técnicas
              </Button>
            </HStack>
          )}
          <HStack>
            <Button
              variant={view === "activos" ? "solid" : "outline"}
              aria-pressed={view === "activos"}
              onClick={() => handleViewChange("activos")}
            >
              Activos
            </Button>
            <Button
              variant={view === "inactivos" ? "solid" : "outline"}
              aria-pressed={view === "inactivos"}
              onClick={() => handleViewChange("inactivos")}
            >
              Inactivos
            </Button>
          </HStack>
          <ItemFilters
            name={nameFilter}
            searchLabel={`Buscar ${noun}`}
            onNameChange={handleNameFilterChange}
          />
          {/* Sin búsqueda, vacío es «no hay de esta vista»; con búsqueda, «nada coincide» */}
          {total === 0 && nameFilter === "" ? (
            <Text color="fg.muted">
              {showingSheets
                ? `No tienes fichas técnicas ${view}.`
                : `No tienes ${noun}s ${view}.`}
            </Text>
          ) : total === 0 ? (
            <Text color="fg.muted">
              {showingSheets
                ? "Ninguna ficha técnica coincide con el filtro."
                : `Ningún ${noun} coincide con el filtro.`}
            </Text>
          ) : (
            <>
              <ItemTable
                rows={pageRows}
                onEdit={setEditingItem}
                onEditSheet={handleOpenEditSheet}
                onSetActive={handleSetActive}
                onDelete={setDeletingItem}
                onLabels={setLabels}
                onDeleteSheet={setDeletingSheet}
              />
              <TablePagination
                count={total}
                page={page}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
              />
            </>
          )}
        </>
      )}

      {creating && (
        <Dialog.Root
          open
          onOpenChange={(details) => !details.open && setCreating(false)}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>{isSupplies ? "Crear insumo" : "Crear producto"}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <ItemForm
                  kind={kind}
                  onSubmit={handleCreate}
                  onCancel={() => setCreating(false)}
                  isSubmitting={createItem.isPending}
                  errorMessage={getErrorMessage(
                    createItem.isError,
                    createItem.error,
                    errorGuardar,
                  )}
                />
              </Dialog.Body>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}

      {editingItem && (
        <Drawer.Root
          placement="end"
          open
          onOpenChange={(details) => !details.open && setEditingItem(null)}
        >
          <Drawer.Backdrop />
          <Drawer.Positioner>
            <Drawer.Content>
              <Drawer.Header>
                <Drawer.Title>Editar {noun}</Drawer.Title>
              </Drawer.Header>
              <Drawer.Body>
                <ItemForm
                  key={editingItem.id}
                  initialValues={editingItem}
                  onSubmit={handleUpdate}
                  onCancel={() => setEditingItem(null)}
                  isSubmitting={updateItem.isPending}
                  errorMessage={
                    // Los datos ya se guardaron: el drawer queda abierto para reintentar la imagen.
                    updateItem.error instanceof ItemImageSaveError
                      ? `El ${noun} se guardó, pero la imagen no: ${backendMessage(updateItem.error.original) ?? "no se pudo guardar"}`
                      : getErrorMessage(updateItem.isError, updateItem.error, errorGuardar)
                  }
                />
              </Drawer.Body>
            </Drawer.Content>
          </Drawer.Positioner>
        </Drawer.Root>
      )}

      {deactivating && (
        <Dialog.Root
          role="alertdialog"
          open
          onOpenChange={(details) => !details.open && handleCloseDeactivate()}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Desactivar {rowName(deactivating)}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text>
                  ¿Seguro que quieres desactivar {rowName(deactivating)}?
                  {deactivating.kind === "item" &&
                    ` Tiene ${formatStock(deactivating.item.existencias)} en existencias.`}{" "}
                  Dejará de verse en {isSupplies ? "Insumos" : "Productos"} y lo encontrarás en Inactivos.
                </Text>
                {deactivateErrorMessage && (
                  <Text color="fg.error" mt="2">
                    {deactivateErrorMessage}
                  </Text>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <HStack>
                  <Button variant="outline" onClick={handleCloseDeactivate}>
                    Cancelar
                  </Button>
                  <Button
                    colorPalette="brand"
                    loading={
                      deactivating.kind === "sheet"
                        ? setSheetActive.isPending
                        : updateItem.isPending
                    }
                    onClick={handleConfirmDeactivate}
                  >
                    Desactivar
                  </Button>
                </HStack>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}

      {(deletingItem || deletingSheet) && (
        <Dialog.Root
          role="alertdialog"
          open
          onOpenChange={(details) => !details.open && handleCloseDeleteDialog()}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Eliminar {deletingName}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                {/* Productos y fichas se eliminan con borrado lógico: el historial se conserva. Las
                    fichas se restauran desde «Restaurar productos» (historia 7j). */}
                <Text>
                  {deletingItem
                    ? `¿Seguro que quieres eliminar ${deletingName}? Dejará de aparecer en tus listas, pero los recibos y reportes viejos lo conservan. Podrás restaurarlo desde «Restaurar ${isSupplies ? "insumos" : "productos"}».`
                    : `¿Seguro que quieres eliminar ${deletingName}? Dejará de aparecer en tus listas, pero los recibos viejos la conservan. Podrás restaurarla desde «Restaurar productos».`}
                </Text>
                {deleteErrorMessage && (
                  <Text color="fg.error" mt="2">
                    {deleteErrorMessage}
                  </Text>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <HStack>
                  <Button variant="outline" onClick={handleCloseDeleteDialog}>
                    Cancelar
                  </Button>
                  <Button
                    colorPalette="red"
                    loading={activeDelete.isPending}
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

      {creatingSheet && (
        <CreateTechnicalSheetDialog
          renderSupplyPicker={renderSupplyPicker}
          onSubmit={handleCreateSheet}
          onClose={() => setCreatingSheet(false)}
          isSubmitting={createSheet.isPending}
          errorMessage={getErrorMessage(
            createSheet.isError,
            createSheet.error,
            GENERIC_SHEET_ERROR,
          )}
        />
      )}

      {editingSheet && (
        <EditTechnicalSheetDrawer
          sheet={editingSheet}
          renderSupplyPicker={renderSupplyPicker}
          onSubmit={handleUpdateSheet}
          currentImage={
            editingSheet.imagen_ruta ? (
              <ProductImage
                path={`/technical-sheets/${editingSheet.id}/image`}
                version={editingSheet.imagen_ruta}
                nombre={editingSheet.nombre}
                maxH="32"
              />
            ) : null
          }
          onClose={() => setEditingSheet(null)}
          isSubmitting={updateSheet.isPending}
          errorMessage={
            // Los datos ya se guardaron: el drawer queda abierto para reintentar la imagen.
            updateSheet.error instanceof SheetImageSaveError
              ? `La ficha se guardó, pero la imagen no: ${backendMessage(updateSheet.error.original) ?? "no se pudo guardar"}`
              : getErrorMessage(updateSheet.isError, updateSheet.error, GENERIC_EDIT_SHEET_ERROR)
          }
        />
      )}

      {isRestoreOpen && <RestoreItemsDialog kind={kind} onClose={() => setIsRestoreOpen(false)} />}

      {labels && (
        <ProductLabelsDialog label={labels} onClose={() => setLabels(null)} />
      )}

      {isAddStockDialogOpen && (
        <AddStockCartDialog
          pantalla={isSupplies ? "insumos" : "productos"}
          itemLabel={isSupplies ? "Insumo" : "Producto"}
          lineas={cartLines}
          onAddLine={handleAddCartLine}
          onRemoveLine={handleRemoveCartLine}
          onConfirm={handleConfirmAddStock}
          onClose={handleCloseAddStockDialog}
          isSubmitting={addStockBulk.isPending}
          errorMessage={getErrorMessage(
            addStockBulk.isError,
            addStockBulk.error,
            GENERIC_ADD_ERROR,
          )}
        />
      )}
    </Stack>
  );
}
