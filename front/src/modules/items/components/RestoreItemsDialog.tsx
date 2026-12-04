import { Button, Center, Dialog, Spinner, Table, Text } from "@chakra-ui/react";
import { isAxiosError } from "axios";

import { formatStock } from "../../../shared/lib/formatters";
import { unitSymbol } from "../../../shared/lib/units";
import { useDeletedItems } from "../hooks/useDeletedItems";
import { useRestoreItem } from "../hooks/useRestoreItem";
import { useDeletedTechnicalSheets, useRestoreTechnicalSheet } from "../../technicalSheets";

type Props = {
  // La pantalla que abrió el diálogo: cada una lista solo sus eliminados.
  kind: "products" | "supplies";
  onClose: () => void;
};

export function RestoreItemsDialog({ kind, onClose }: Props) {
  const deletedItems = useDeletedItems();
  const restoreItem = useRestoreItem();
  const isSupplies = kind === "supplies";
  // Cómo se nombran los ítems de esta pantalla en los textos
  const plural = isSupplies ? "insumos" : "productos";
  // El backend devuelve los eliminados de las dos clases; aquí se queda con los de esta pantalla.
  // Un ítem con las dos marcas sale en las dos listas.
  const items = (deletedItems.data ?? []).filter((item) =>
    isSupplies ? item.es_insumo : item.se_vende,
  );
  // Las fichas viven en Productos: sus eliminadas salen aquí, no en Insumos (historia 7j).
  const deletedSheets = useDeletedTechnicalSheets(!isSupplies);
  const restoreSheet = useRestoreTechnicalSheet();
  const sheets = isSupplies ? [] : (deletedSheets.data ?? []);
  const isPending = deletedItems.isPending || (!isSupplies && deletedSheets.isPending);
  // Cada lista se muestra aunque la otra falle: si no cargan las fichas, los productos siguen.
  const sheetsError = !isSupplies && deletedSheets.isError;
  const hasData = Boolean(deletedItems.data) && !isPending;
  const isEmpty = items.length === 0 && sheets.length === 0;
  // Si restaurar una ficha se rechaza (su receta se rompió mientras estuvo eliminada), el backend
  // dice qué arreglar.
  const restoreSheetError =
    restoreSheet.isError && isAxiosError(restoreSheet.error)
      ? (restoreSheet.error.response?.data?.message ?? "No se pudo restaurar. Intenta de nuevo.")
      : null;

  return (
    <Dialog.Root open size="lg" onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>{isSupplies ? "Insumos" : "Productos"} soft eliminados</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            {isPending && (
              <Center py="8">
                <Spinner />
              </Center>
            )}

            {deletedItems.isError && (
              <Text color="fg.error">
                No pudimos cargar tus {plural} soft eliminados. Intenta de nuevo.
              </Text>
            )}

            {sheetsError && (
              <Text color="fg.error">
                No pudimos cargar tus fichas técnicas soft eliminadas. Intenta de nuevo.
              </Text>
            )}

            {restoreSheetError && <Text color="fg.error">{restoreSheetError}</Text>}

            {hasData && isEmpty && (
              <Text color="fg.muted">No tienes {plural} soft eliminados.</Text>
            )}

            {hasData && !isEmpty && (
              <Table.Root>
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeader>Código</Table.ColumnHeader>
                    <Table.ColumnHeader>Nombre</Table.ColumnHeader>
                    <Table.ColumnHeader>Existencias</Table.ColumnHeader>
                    <Table.ColumnHeader></Table.ColumnHeader>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {items.map((item) => (
                    <Table.Row key={item.id}>
                      <Table.Cell>{item.codigo}</Table.Cell>
                      <Table.Cell>{item.nombre}</Table.Cell>
                      <Table.Cell>
                        {formatStock(item.existencias)} {unitSymbol(item.unidad)}
                      </Table.Cell>
                      <Table.Cell textAlign="end">
                        <Button
                          size="sm"
                          variant="outline"
                          loading={restoreItem.isPending && restoreItem.variables === item.id}
                          onClick={() => {
                            // El error de una ficha anterior ya no aplica a esta acción
                            restoreSheet.reset();
                            restoreItem.mutate(item.id);
                          }}
                        >
                          Restaurar
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                  {sheets.map((sheet) => (
                    // Una ficha no tiene existencias propias, como en la tabla de Productos
                    <Table.Row key={`sheet-${sheet.id}`}>
                      <Table.Cell>{sheet.codigo}</Table.Cell>
                      <Table.Cell>{sheet.nombre}</Table.Cell>
                      <Table.Cell>—</Table.Cell>
                      <Table.Cell textAlign="end">
                        <Button
                          size="sm"
                          variant="outline"
                          loading={restoreSheet.isPending && restoreSheet.variables === sheet.id}
                          onClick={() => restoreSheet.mutate(sheet.id)}
                        >
                          Restaurar
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Root>
            )}
          </Dialog.Body>
          <Dialog.Footer>
            <Button variant="outline" onClick={onClose}>
              Cerrar
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
