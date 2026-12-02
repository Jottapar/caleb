import { Button, Dialog, Field, HStack, Input, NativeSelect, Stack, Table, Text } from "@chakra-ui/react";
import { useState } from "react";

import { sanitizeDecimal } from "../../../shared/lib/formatters";
import type { Item, StockCartLine } from "../types";
import { unitLabel, unitSymbol } from "../../../shared/lib/units";

type Props = {
  items: Item[];
  // «Producto» o «Insumo», según la pantalla que abrió el carrito
  itemLabel: string;
  lineas: StockCartLine[];
  onAddLine: (linea: StockCartLine) => void;
  onRemoveLine: (itemId: number) => void;
  onConfirm: () => void;
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

export function AddStockCartDialog({
  items,
  itemLabel,
  lineas,
  onAddLine,
  onRemoveLine,
  onConfirm,
  onClose,
  isSubmitting,
  errorMessage,
}: Props) {
  const [itemId, setItemId] = useState(items[0]?.id.toString() ?? "");
  const [cantidad, setCantidad] = useState("");
  const item = items.find((candidate) => candidate.id === Number(itemId));

  function handleAddLine() {
    if (!item || !cantidad) {
      return;
    }
    onAddLine({ itemId: item.id, nombre: item.nombre, unidad: item.unidad, cantidad });
    setCantidad("");
  }

  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Agregar existencias</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack gap="4">
              <Field.Root required>
                <Field.Label>{itemLabel}</Field.Label>
                <NativeSelect.Root>
                  <NativeSelect.Field
                    value={itemId}
                    onChange={(event) => setItemId(event.target.value)}
                  >
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nombre}
                      </option>
                    ))}
                  </NativeSelect.Field>
                </NativeSelect.Root>
              </Field.Root>

              <Field.Root required>
                <Field.Label>Cantidad</Field.Label>
                {/* La cantidad va siempre en la unidad del producto: se muestra para que no se
                    escriban gramos en un producto que está en kilos. No se elige ni se edita. */}
                <HStack width="full">
                  <Input
                    inputMode="decimal"
                    value={cantidad}
                    onChange={(event) => setCantidad(sanitizeDecimal(event.target.value))}
                  />
                  {item && (
                    <Text color="fg.muted" whiteSpace="nowrap">
                      {unitLabel(item.unidad)}
                    </Text>
                  )}
                </HStack>
              </Field.Root>

              <HStack>
                <Button onClick={handleAddLine}>Agregar</Button>
              </HStack>

              {lineas.length > 0 && (
                <Table.Root>
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeader>{itemLabel}</Table.ColumnHeader>
                      <Table.ColumnHeader>Cantidad</Table.ColumnHeader>
                      <Table.ColumnHeader></Table.ColumnHeader>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {lineas.map((linea) => (
                      <Table.Row key={linea.itemId}>
                        <Table.Cell>{linea.nombre}</Table.Cell>
                        <Table.Cell>
                          {linea.cantidad} {unitSymbol(linea.unidad)}
                        </Table.Cell>
                        <Table.Cell>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onRemoveLine(linea.itemId)}
                          >
                            Quitar
                          </Button>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
              )}

              {errorMessage && <Text color="fg.error">{errorMessage}</Text>}
            </Stack>
          </Dialog.Body>
          <Dialog.Footer>
            <HStack>
              <Button variant="outline" onClick={onClose}>
                Cerrar
              </Button>
              <Button
                colorPalette="brand"
                loading={isSubmitting}
                disabled={lineas.length === 0}
                onClick={onConfirm}
              >
                Actualizar existencias
              </Button>
            </HStack>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
