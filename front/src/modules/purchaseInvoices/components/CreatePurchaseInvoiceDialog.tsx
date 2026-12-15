import {
  Button,
  Dialog,
  Field,
  HStack,
  Input,
  NativeSelect,
  Stack,
  Table,
  Text,
  Textarea,
} from "@chakra-ui/react";
import { useState } from "react";

import { formatCop, sanitizeDecimal } from "../../../shared/lib/formatters";
import { unitsOfFamily } from "../../../shared/lib/units";
import type { Item } from "../../items/types";
import { CreateThirdPartyDialog, type ThirdParty } from "../../thirdParties";
import type { PurchaseInvoiceCartLine, PurchaseInvoiceCreate } from "../types";

// La línea en presentaciones: «12 × Shampoo 250 ml» (decisión del 2026-12-12)
const PRESENTATION = "presentacion";

// Solo para mostrar mientras se arma la compra: el total que vale lo calcula el backend.
// Redondea a centavos, como el backend redondea cada línea.
function lineTotal(linea: PurchaseInvoiceCartLine) {
  return (
    Math.round(Number(linea.cantidad) * Number(linea.costoUnitario) * 100) / 100
  );
}

type Props = {
  suppliers: ThirdParty[]; // solo proveedores activos
  items: Item[]; // solo productos e insumos activos
  onConfirm: (data: PurchaseInvoiceCreate) => void;
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

export function CreatePurchaseInvoiceDialog({
  suppliers,
  items,
  onConfirm,
  onClose,
  isSubmitting,
  errorMessage,
}: Props) {
  const [terceroId, setTerceroId] = useState("");
  const [numeroDocumento, setNumeroDocumento] = useState("");
  const [condicion, setCondicion] = useState("");
  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [notas, setNotas] = useState("");
  const [impuestosTotal, setImpuestosTotal] = useState("");
  const [lineas, setLineas] = useState<PurchaseInvoiceCartLine[]>([]);
  const [creatingSupplier, setCreatingSupplier] = useState(false);

  // Lo que se está escribiendo para agregar una línea al carrito
  const [itemId, setItemId] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [unidad, setUnidad] = useState("");
  const [costoUnitario, setCostoUnitario] = useState("");
  const item = items.find((candidate) => candidate.id.toString() === itemId);
  // La unidad arranca en la del producto; solo se ofrecen las de su familia y la presentación
  const unidadElegida = unidad || item?.unidad || "";

  const subtotal = lineas.reduce((suma, linea) => suma + lineTotal(linea), 0);
  const total = subtotal + Number(impuestosTotal || 0);

  function handleItemChange(nuevoId: string) {
    setItemId(nuevoId);
    setUnidad("");
  }

  function handleAddLine() {
    if (!item) {
      return;
    }
    setLineas([
      ...lineas,
      {
        itemId: item.id,
        nombre: item.nombre,
        cantidad,
        unidad: unidadElegida,
        costoUnitario,
      },
    ]);
    setCantidad("");
    setCostoUnitario("");
  }

  function handleConfirm() {
    onConfirm({
      terceroId: Number(terceroId),
      numeroDocumento,
      condicion,
      fechaVencimiento,
      notas,
      impuestosTotal: impuestosTotal || "0",
      lineas,
    });
  }

  return (
    <>
      <Dialog.Root
        open
        size="xl"
        onOpenChange={(details) => !details.open && onClose()}
      >
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Registrar compra</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Stack gap="4">
                <Field.Root>
                  <Field.Label>Proveedor</Field.Label>
                  <NativeSelect.Root>
                    <NativeSelect.Field
                      value={terceroId}
                      onChange={(event) => setTerceroId(event.target.value)}
                    >
                      <option value="">Elige un proveedor</option>
                      {suppliers.map((supplier) => (
                        <option key={supplier.id} value={supplier.id}>
                          {supplier.nombre}
                        </option>
                      ))}
                    </NativeSelect.Field>
                  </NativeSelect.Root>
                </Field.Root>
                <Button
                  variant="outline"
                  alignSelf="start"
                  onClick={() => setCreatingSupplier(true)}
                >
                  Crear proveedor
                </Button>

                <Field.Root>
                  <Field.Label>Número de factura</Field.Label>
                  <Input
                    value={numeroDocumento}
                    onChange={(event) => setNumeroDocumento(event.target.value)}
                  />
                  <Field.HelperText>
                    Si la factura no trae número, déjalo vacío: Caleb le pone
                    uno (FCC0001).
                  </Field.HelperText>
                </Field.Root>

                <Field.Root>
                  <Field.Label>Condición</Field.Label>
                  <NativeSelect.Root>
                    <NativeSelect.Field
                      value={condicion}
                      onChange={(event) => setCondicion(event.target.value)}
                    >
                      <option value="">Elige la condición</option>
                      <option value="contado">Contado</option>
                      <option value="credito">Crédito</option>
                    </NativeSelect.Field>
                  </NativeSelect.Root>
                </Field.Root>

                {condicion === "credito" && (
                  <Field.Root>
                    <Field.Label>Vencimiento</Field.Label>
                    <Input
                      type="date"
                      value={fechaVencimiento}
                      onChange={(event) =>
                        setFechaVencimiento(event.target.value)
                      }
                    />
                  </Field.Root>
                )}

                <Field.Root>
                  <Field.Label>Notas</Field.Label>
                  <Textarea
                    value={notas}
                    onChange={(event) => setNotas(event.target.value)}
                  />
                </Field.Root>

                <HStack align="end">
                  <Field.Root>
                    <Field.Label>Producto o insumo</Field.Label>
                    <NativeSelect.Root>
                      <NativeSelect.Field
                        value={itemId}
                        onChange={(event) =>
                          handleItemChange(event.target.value)
                        }
                      >
                        <option value="">Elige un ítem</option>
                        {items.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.nombre}
                          </option>
                        ))}
                      </NativeSelect.Field>
                    </NativeSelect.Root>
                  </Field.Root>
                  <Field.Root>
                    <Field.Label>Cantidad</Field.Label>
                    <Input
                      inputMode="decimal"
                      value={cantidad}
                      onChange={(event) =>
                        setCantidad(sanitizeDecimal(event.target.value))
                      }
                    />
                  </Field.Root>
                  <Field.Root>
                    <Field.Label>Unidad</Field.Label>
                    <NativeSelect.Root>
                      <NativeSelect.Field
                        value={unidadElegida}
                        onChange={(event) => setUnidad(event.target.value)}
                      >
                        {item &&
                          unitsOfFamily(item.unidad).map((unit) => (
                            <option
                              key={unit.abreviatura}
                              value={unit.abreviatura}
                            >
                              {unit.simbolo}
                            </option>
                          ))}
                        {item && (
                          <option value={PRESENTATION}>Presentación</option>
                        )}
                      </NativeSelect.Field>
                    </NativeSelect.Root>
                  </Field.Root>
                  <Field.Root>
                    <Field.Label>Costo unitario</Field.Label>
                    <Input
                      inputMode="decimal"
                      value={costoUnitario}
                      onChange={(event) =>
                        setCostoUnitario(sanitizeDecimal(event.target.value))
                      }
                    />
                  </Field.Root>
                  <Button
                    onClick={handleAddLine}
                    disabled={!item || !cantidad || !costoUnitario}
                  >
                    Agregar
                  </Button>
                </HStack>

                {lineas.length > 0 && (
                  <Table.Root size="sm">
                    <Table.Header>
                      <Table.Row>
                        <Table.ColumnHeader>Ítem</Table.ColumnHeader>
                        <Table.ColumnHeader>Cantidad</Table.ColumnHeader>
                        <Table.ColumnHeader>Costo unitario</Table.ColumnHeader>
                        <Table.ColumnHeader>Total</Table.ColumnHeader>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {lineas.map((linea, index) => (
                        <Table.Row key={index}>
                          <Table.Cell>{linea.nombre}</Table.Cell>
                          <Table.Cell>
                            {linea.cantidad} {linea.unidad}
                          </Table.Cell>
                          <Table.Cell>
                            {formatCop(linea.costoUnitario)}
                          </Table.Cell>
                          <Table.Cell>
                            {formatCop(lineTotal(linea).toString())}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Root>
                )}

                <Text>Subtotal: {formatCop(subtotal.toString())}</Text>
                <Field.Root>
                  <Field.Label>Impuesto</Field.Label>
                  <Input
                    inputMode="decimal"
                    value={impuestosTotal}
                    onChange={(event) =>
                      setImpuestosTotal(sanitizeDecimal(event.target.value))
                    }
                  />
                </Field.Root>

                <Text fontWeight="bold">
                  Total: {formatCop(total.toString())}
                </Text>

                {errorMessage && <Text color="red.500">{errorMessage}</Text>}
              </Stack>
            </Dialog.Body>
            <Dialog.Footer>
              <HStack>
                <Button variant="outline" onClick={onClose}>
                  Cancelar
                </Button>
                <Button
                  onClick={handleConfirm}
                  loading={isSubmitting}
                  disabled={!terceroId || !condicion || lineas.length === 0}
                >
                  Registrar compra
                </Button>
              </HStack>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>

      {/* Hermano y no hijo del diálogo de la compra, como «Crear cliente» en el recibo. Desde una
        compra siempre se crea un proveedor, y el proveedor creado queda elegido. */}
      {creatingSupplier && (
        <CreateThirdPartyDialog
          title="Crear proveedor"
          tipo="proveedor"
          onCreated={(tercero) => setTerceroId(tercero.id.toString())}
          onClose={() => setCreatingSupplier(false)}
        />
      )}
    </>
  );
}
