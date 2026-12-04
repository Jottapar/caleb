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
import { isAxiosError } from "axios";
import { useState } from "react";

import type { PendingImage } from "../../../shared/components/ui/ImageField";
import { TablePagination } from "../../../shared/components/ui/TablePagination";
import { formatStock } from "../../../shared/lib/formatters";
import { normalizeText } from "../../../shared/lib/normalizeText";
import {
  CreateTechnicalSheetDialog,
  EditTechnicalSheetDrawer,
  SheetImageSaveError,
  type TechnicalSheet,
  type TechnicalSheetCreate,
  useCreateTechnicalSheet,
  useDeleteTechnicalSheet,
  useSetTechnicalSheetActive,
  useTechnicalSheets,
  useUpdateTechnicalSheet,
} from "../../technicalSheets";
import { AddStockCartDialog } from "../components/AddStockCartDialog";
import { ItemFilters, type UseFilter } from "../components/ItemFilters";
import { ItemForm } from "../components/ItemForm";
import { ItemTable } from "../components/ItemTable";
import { ProductImage } from "../components/ProductImage";
import { ProductLabelsDialog, type LabelData } from "../components/ProductLabelsDialog";
import { RestoreItemsDialog } from "../components/RestoreItemsDialog";
import { useAddStockBulk } from "../hooks/useAddStockBulk";
import { ItemImageSaveError, useCreateItem } from "../hooks/useCreateItem";
import { useDeleteItem } from "../hooks/useDeleteItem";
import { useItems } from "../hooks/useItems";
import { useUpdateItem } from "../hooks/useUpdateItem";
import type {
  Item,
  ItemCreate,
  ItemUpdate,
  ProductRow,
  StockCartLine,
} from "../types";

const ERROR_GENERICO_DESACTIVAR =
  "No se pudo desactivar. Intenta de nuevo.";
const ERROR_GENERICO_ACTIVAR = "No se pudo activar. Intenta de nuevo.";
const ERROR_GENERICO_AGREGAR =
  "No se pudo actualizar las existencias. Intenta de nuevo.";
const ERROR_GENERICO_EDITAR_FICHA =
  "No se pudo editar la ficha técnica. Intenta de nuevo.";
const ERROR_GENERICO_FICHA =
  "No se pudo crear la ficha técnica. Intenta de nuevo.";

// El mensaje en espanol que el backend manda en un error de negocio, si lo hay.
function backendMessage(error: unknown): string | null {
  return isAxiosError(error) ? (error.response?.data?.message ?? null) : null;
}

function getErrorMessage(
  isError: boolean,
  error: unknown,
  errorGenerico: string,
) {
  if (!isError) {
    return null;
  }
  return isAxiosError(error) && error.response?.data?.message
    ? error.response.data.message
    : errorGenerico;
}

type View = "activos" | "inactivos";

function isActive(row: ProductRow) {
  return row.kind === "sheet" ? row.sheet.activo : row.item.activo;
}

function rowName(row: ProductRow) {
  return row.kind === "sheet" ? row.sheet.nombre : row.item.nombre;
}

function matchesUse(row: ProductRow, use: UseFilter) {
  if (use === "todos") {
    return true;
  }
  // Una ficha tecnica nunca es insumo, y pasa «Se venden» solo si se vende (historia 7g).
  if (row.kind === "sheet") {
    return use === "fichas" || (use === "se_vende" && row.sheet.se_vende);
  }
  // Un producto pasa «Se venden» y no «Fichas técnicas».
  return use !== "fichas" && row.item[use];
}

function filterRows(rows: ProductRow[], name: string, use: UseFilter) {
  const search = normalizeText(name);
  return rows.filter((row) => {
    const nombre = row.kind === "item" ? row.item.nombre : row.sheet.nombre;
    return matchesUse(row, use) && normalizeText(nombre).includes(search);
  });
}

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
  const items = useItems();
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
  const [pageSize, setPageSize] = useState(10);
  const [nameFilter, setNameFilter] = useState("");
  const [useFilter, setUseFilter] = useState<UseFilter>("todos");
  const [view, setView] = useState<View>("activos");
  // La fila (producto o ficha) que se está por desactivar: mientras haya una, se pide confirmación.
  const [deactivating, setDeactivating] = useState<ProductRow | null>(null);

  // Los ítems de esta pantalla: en Productos los que se venden, en Insumos los que son insumo.
  // Un ítem con las dos marcas sale en las dos. Los usan la tabla y el carrito de «Agregar existencias».
  const screenItems = (items.data ?? []).filter((item) =>
    isSupplies ? item.es_insumo : item.se_vende,
  );
  // Productos y fichas tecnicas van en la misma tabla: primero los productos, despues las fichas.
  // Las fichas solo viven en Productos.
  const rows: ProductRow[] = [
    ...screenItems.map((item): ProductRow => ({ kind: "item", item })),
    ...(isSupplies ? [] : (sheets.data ?? [])).map((sheet): ProductRow => ({
      kind: "sheet",
      sheet,
    })),
  ];
  // Solo los productos activos marcados como insumo pueden entrar en una ficha tecnica.
  const supplies = (items.data ?? []).filter(
    (item) => item.es_insumo && item.activo,
  );
  // Insumos no muestra fichas: no espera su carga ni se cae si fallan.
  const isPending = items.isPending || (!isSupplies && sheets.isPending);
  const isError = items.isError || (!isSupplies && sheets.isError);
  const hasData = Boolean(items.data && (isSupplies || sheets.data));

  // La API devuelve todos los productos (los desplegables de Recibos los necesitan
  // completos). Primero se filtra y despues se pagina: la pagina se corta del
  // resultado filtrado, no de la lista completa.
  // La vista decide si se ven los activos o los inactivos; los filtros se aplican sobre esa vista.
  const viewRows = rows.filter((row) => isActive(row) === (view === "activos"));
  const filtered = filterRows(viewRows, nameFilter, useFilter);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // Si al eliminar se vacia la ultima pagina, se muestra la anterior en vez de una vacia.
  const currentPage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  function handlePageSizeChange(newPageSize: number) {
    setPageSize(newPageSize);
    // Con otro tamano, la pagina en la que estaba ya no tiene sentido: vuelve a la primera.
    setPage(1);
  }

  // Con otro filtro los resultados son otros: se empieza desde la primera pagina.
  function handleNameFilterChange(name: string) {
    setNameFilter(name);
    setPage(1);
  }

  function handleUseFilterChange(use: UseFilter) {
    setUseFilter(use);
    setPage(1);
  }

  // El mismo diálogo sirve para eliminar un producto o una ficha: solo uno de los dos está elegido.
  const deactivateErrorMessage =
    deactivating?.kind === "sheet"
      ? getErrorMessage(
          setSheetActive.isError,
          setSheetActive.error,
          ERROR_GENERICO_DESACTIVAR,
        )
      : getErrorMessage(
          updateItem.isError,
          updateItem.error,
          ERROR_GENERICO_DESACTIVAR,
        );
  // Activar no tiene diálogo: si falla, el aviso va arriba de la tabla. Activar y desactivar usan
  // la misma petición, así que solo se muestra cuando lo que falló fue activar (activo: true);
  // el error de desactivar se ve en su diálogo. Al volver a intentar, el aviso se borra solo.
  const activateErrorMessage =
    setSheetActive.variables?.activo === true
      ? getErrorMessage(setSheetActive.isError, setSheetActive.error, ERROR_GENERICO_ACTIVAR)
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

      {isPending && (
        <Center py="8">
          <Spinner />
        </Center>
      )}

      {isError && (
        <Text color="fg.error">
          No pudimos cargar tus {noun}s. Intenta de nuevo.
        </Text>
      )}

      {imageWarning && <Text color="fg.error">{imageWarning}</Text>}

      {activateErrorMessage && <Text color="fg.error">{activateErrorMessage}</Text>}

      {hasData && rows.length === 0 && (
        <Text color="fg.muted">No tienes {noun}s registrados todavía.</Text>
      )}

      {hasData && rows.length > 0 && (
        <>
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
            // Insumos no tiene filtro de uso: no hay nada que separar ahí.
            use={isSupplies ? undefined : useFilter}
            onUseChange={isSupplies ? undefined : handleUseFilterChange}
          />
          {viewRows.length === 0 ? (
            <Text color="fg.muted">
              {view === "activos"
                ? `No tienes ${noun}s activos.`
                : `No tienes ${noun}s inactivos.`}
            </Text>
          ) : total === 0 ? (
            <Text color="fg.muted">
              Ningún {noun} coincide con el filtro.
            </Text>
          ) : (
            <>
              <ItemTable
                rows={pageItems}
                onEdit={setEditingItem}
                onEditSheet={handleOpenEditSheet}
                onSetActive={handleSetActive}
                onDelete={setDeletingItem}
                onLabels={setLabels}
                onDeleteSheet={setDeletingSheet}
              />
              <TablePagination
                itemsPerPageLabel={isSupplies ? "Insumos por página" : "Productos por página"}
                count={total}
                page={currentPage}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={handlePageSizeChange}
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
          supplies={supplies}
          onSubmit={handleCreateSheet}
          onClose={() => setCreatingSheet(false)}
          isSubmitting={createSheet.isPending}
          errorMessage={getErrorMessage(
            createSheet.isError,
            createSheet.error,
            ERROR_GENERICO_FICHA,
          )}
        />
      )}

      {editingSheet && (
        <EditTechnicalSheetDrawer
          sheet={editingSheet}
          supplies={supplies}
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
              : getErrorMessage(updateSheet.isError, updateSheet.error, ERROR_GENERICO_EDITAR_FICHA)
          }
        />
      )}

      {isRestoreOpen && <RestoreItemsDialog kind={kind} onClose={() => setIsRestoreOpen(false)} />}

      {labels && (
        <ProductLabelsDialog label={labels} onClose={() => setLabels(null)} />
      )}

      {isAddStockDialogOpen && items.data && (
        <AddStockCartDialog
          items={screenItems}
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
            ERROR_GENERICO_AGREGAR,
          )}
        />
      )}
    </Stack>
  );
}
