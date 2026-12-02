import { Button, Center, Dialog, Spinner, Table, Text } from "@chakra-ui/react";

import { formatStock } from "../../../shared/lib/formatters";
import { unitSymbol } from "../../../shared/lib/units";
import { useDeletedItems } from "../hooks/useDeletedItems";
import { useRestoreItem } from "../hooks/useRestoreItem";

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

  return (
    <Dialog.Root open size="lg" onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>{isSupplies ? "Insumos" : "Productos"} soft eliminados</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            {deletedItems.isPending && (
              <Center py="8">
                <Spinner />
              </Center>
            )}

            {deletedItems.isError && (
              <Text color="fg.error">
                No pudimos cargar tus {plural} soft eliminados. Intenta de nuevo.
              </Text>
            )}

            {deletedItems.data && items.length === 0 && (
              <Text color="fg.muted">No tienes {plural} soft eliminados.</Text>
            )}

            {deletedItems.data && items.length > 0 && (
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
                          onClick={() => restoreItem.mutate(item.id)}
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
