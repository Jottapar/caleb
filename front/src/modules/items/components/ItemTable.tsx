import { Box, Button, HStack, Table, Text } from "@chakra-ui/react";

import { formatCop, formatStock, formatUpToTwoDecimals } from "../../../shared/lib/formatters";
import type { Item, ProductRow } from "../types";
import type { LabelData } from "./ProductLabelsDialog";
import { ProductImage } from "./ProductImage";
import { purchaseUnitLabel, saleUnitLabel } from "../packages";
import { unitSymbol } from "../../../shared/lib/units";
import type { TechnicalSheet } from "../../technicalSheets";

type Props = {
  rows: ProductRow[];
  onEdit: (item: Item) => void;
  onEditSheet: (sheet: TechnicalSheet) => void;
  // Recibe la fila completa (producto o ficha) y el estado al que se quiere pasar.
  // Quien la usa decide si pide confirmación (desactivar) o cambia directo (activar).
  onSetActive: (row: ProductRow, activo: boolean) => void;
  onDelete: (item: Item) => void;
  onLabels: (label: LabelData) => void;
  onDeleteSheet: (sheet: TechnicalSheet) => void;
};

export function ItemTable({
  rows,
  onEdit,
  onEditSheet,
  onSetActive,
  onDelete,
  onLabels,
  onDeleteSheet,
}: Props) {
  return (
    <Table.Root>
      <Table.Header>
        <Table.Row>
          <Table.ColumnHeader>Código</Table.ColumnHeader>
          <Table.ColumnHeader>Nombre</Table.ColumnHeader>
          <Table.ColumnHeader>Costo</Table.ColumnHeader>
          <Table.ColumnHeader>Precio de venta</Table.ColumnHeader>
          <Table.ColumnHeader>Existencias (compra)</Table.ColumnHeader>
          <Table.ColumnHeader>Existencias (venta)</Table.ColumnHeader>
          <Table.ColumnHeader></Table.ColumnHeader>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {rows.map((row) => {
          const activo = row.kind === "sheet" ? row.sheet.activo : row.item.activo;
          // El mismo botón sirve en las dos vistas: en Activos desactiva, en Inactivos activa.
          const activeButton = (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onSetActive(row, !activo)}
            >
              {activo ? "Desactivar" : "Activar"}
            </Button>
          );

          return row.kind === "sheet" ? (
            // Una ficha tecnica no tiene existencias propias: gasta las de sus insumos al venderse.
            <Table.Row key={`sheet-${row.sheet.id}`}>
              <Table.Cell>{row.sheet.codigo}</Table.Cell>
              <Table.Cell>
                {/* Una ficha que no se vende solo va dentro de otras (historia 7g). La caja de la
                    miniatura tiene medida fija, como en los productos (historia 7c). */}
                <HStack>
                  <Box boxSize="8" flexShrink="0">
                    <ProductImage
                      path={`/technical-sheets/${row.sheet.id}/image`}
                      version={row.sheet.imagen_ruta}
                      nombre={row.sheet.nombre}
                      boxSize="8"
                      fit="cover"
                      borderRadius="sm"
                    />
                  </Box>
                  <Text as="span">{row.sheet.nombre}</Text>
                  {!row.sheet.se_vende && (
                    <Text as="span" fontSize="xs" color="fg.muted">
                      No se vende
                    </Text>
                  )}
                </HStack>
              </Table.Cell>
              <Table.Cell>{formatCop(row.sheet.costo)}</Table.Cell>
              <Table.Cell>{formatCop(row.sheet.precio_venta)}</Table.Cell>
              {/* Una ficha no tiene existencias: ni de compra ni de venta */}
              <Table.Cell color="fg.muted">—</Table.Cell>
              <Table.Cell color="fg.muted">—</Table.Cell>
              <Table.Cell>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onEditSheet(row.sheet)}
                >
                  Editar
                </Button>
                {/* Su codigo de barras es su codigo F-. Una ficha que no se vende no lleva
                    etiqueta: solo va dentro de otras (historia 7b) */}
                {row.sheet.se_vende && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      // Una ficha no tiene unidad: el precio va solo («25.000 COP»)
                      onLabels({
                        nombre: row.sheet.nombre,
                        codigo: row.sheet.codigo,
                        precio: formatCop(row.sheet.precio_venta),
                      })
                    }
                  >
                    Etiquetas
                  </Button>
                )}
                {activeButton}
                <Button
                  size="sm"
                  variant="ghost"
                  colorPalette="red"
                  onClick={() => onDeleteSheet(row.sheet)}
                >
                  Eliminar
                </Button>
              </Table.Cell>
            </Table.Row>
          ) : (
            <Table.Row key={`item-${row.item.id}`}>
              <Table.Cell>{row.item.codigo}</Table.Cell>
              <Table.Cell>
                {/* La caja tiene medida fija: con o sin imagen, los nombres quedan alineados. */}
                <HStack>
                  <Box boxSize="8" flexShrink="0">
                    <ProductImage
                      path={`/items/${row.item.id}/image`}
                      version={row.item.imagen_ruta}
                      nombre={row.item.nombre}
                      boxSize="8"
                      fit="cover"
                      borderRadius="sm"
                    />
                  </Box>
                  {row.item.nombre}
                </HStack>
              </Table.Cell>
              {/* El costo como se escribio: lo que cuesta todo el contenido («19.000 COP · 250 ml») */}
              <Table.Cell>
                {formatCop(row.item.costo)} · {formatStock(row.item.contenido)}{" "}
                {unitSymbol(row.item.unidad)}
              </Table.Cell>
              <Table.Cell>{formatCop(row.item.precio_venta)}</Table.Cell>
              {/* En lo que se compra (2 rollos) y en lo que se vende (100 m): las calcula el backend */}
              <Table.Cell>
                {formatUpToTwoDecimals(row.item.existencias_compra)}{" "}
                {purchaseUnitLabel(row.item, Number(row.item.existencias_compra) !== 1)}
              </Table.Cell>
              <Table.Cell>
                {row.item.se_vende
                  ? `${formatUpToTwoDecimals(row.item.existencias_venta)} ${saleUnitLabel(
                      row.item,
                      Number(row.item.existencias_venta) !== 1,
                    )}`
                  : "—"}
              </Table.Cell>
              <Table.Cell>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onEdit(row.item)}
                >
                  Editar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    // El precio va por su unidad de venta: 3.500 COP / kg, 50.000 COP / botella
                    onLabels({
                      nombre: row.item.nombre,
                      codigo: row.item.codigo,
                      precio: `${formatCop(row.item.precio_venta)} / ${saleUnitLabel(row.item)}`,
                      codigoFabricante: row.item.codigo_fabricante,
                    })
                  }
                >
                  Etiquetas
                </Button>
                {activeButton}
                {/* Eliminar es borrado lógico: sale para todo producto, activo o inactivo, con o sin
                    historia. El backend rechaza un insumo que una ficha usa. */}
                <Button
                  size="sm"
                  variant="ghost"
                  colorPalette="red"
                  onClick={() => onDelete(row.item)}
                >
                  Eliminar
                </Button>
              </Table.Cell>
            </Table.Row>
          );
        })}
      </Table.Body>
    </Table.Root>
  );
}
