import {
  Button,
  Dialog,
  Field,
  HStack,
  Input,
  NativeSelect,
  Stack,
  Text,
  Textarea,
} from "@chakra-ui/react";
import { useState } from "react";

import { formatCop, sanitizeDecimal } from "../../../shared/lib/formatters";
import { purchaseUnitLabel, type Item } from "../../items";
import { lineTotal, purchaseUnit } from "../purchaseInvoiceLabels";
import type {
  PurchaseInvoice,
  PurchaseInvoiceCartLine,
  PurchaseInvoiceUpdate,
} from "../types";
import { ProductCombobox } from "./ProductCombobox";
import { PurchaseLinesTable } from "./PurchaseLinesTable";

type Props = {
  purchaseInvoice: PurchaseInvoice;
  suppliers: { id: number; nombre: string }[];
  items: Item[]; // solo productos e insumos activos, para agregar una línea
  onSave: (data: PurchaseInvoiceUpdate) => void;
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

// Corrige una compra: el proveedor y las notas (historia 8d), y las líneas y el impuesto (historia
// 8n). El número de factura se ve pero no se edita, porque identifica la compra.
export function EditPurchaseInvoiceDialog({
  purchaseInvoice,
  suppliers,
  items,
  onSave,
  onClose,
  isSubmitting,
  errorMessage,
}: Props) {
  const [terceroId, setTerceroId] = useState(purchaseInvoice.tercero_id.toString());
  const [notas, setNotas] = useState(purchaseInvoice.notas);
  // A contado el vencimiento es la fecha de la compra y no se escribe: el campo empieza vacío
  const [condicion, setCondicion] = useState(purchaseInvoice.condicion);
  const [fechaVencimiento, setFechaVencimiento] = useState(
    purchaseInvoice.condicion === "credito" ? purchaseInvoice.fecha_vencimiento : "",
  );
  // Las líneas como se escriben: "50.0000" se muestra "50" y "3000.00", "3000"
  const [lineas, setLineas] = useState<PurchaseInvoiceCartLine[]>(
    purchaseInvoice.lineas.map((linea) => ({
      itemId: linea.item_id,
      nombre: linea.descripcion,
      cantidad: Number(linea.cantidad).toString(),
      unidad: linea.unidad,
      costoUnitario: Number(linea.costo_unitario).toString(),
    })),
  );
  const [impuestosTotal, setImpuestosTotal] = useState(
    Number(purchaseInvoice.impuestos_total).toString(),
  );

  // La línea que se está escribiendo para agregarla, como en registrar (sin escanear: historia 8n)
  const [itemId, setItemId] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [cantidad, setCantidad] = useState("");
  const [costoUnitario, setCostoUnitario] = useState("");
  const item = items.find((candidate) => candidate.id.toString() === itemId);

  const subtotal = lineas.reduce((suma, linea) => suma + lineTotal(linea), 0);
  const total = subtotal + Number(impuestosTotal || 0);

  function handleLineChange(index: number, linea: PurchaseInvoiceCartLine) {
    setLineas(lineas.map((actual, i) => (i === index ? linea : actual)));
  }

  function handleRemoveLine(index: number) {
    setLineas(lineas.filter((_, i) => i !== index));
  }

  // La línea va fija en cómo se compra el producto (historia 8c), igual que al registrar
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
        unidad: purchaseUnit(item),
        costoUnitario,
      },
    ]);
    setItemId("");
    setBusqueda("");
    setCantidad("");
    setCostoUnitario("");
  }

  function handleSave() {
    onSave({
      tercero_id: Number(terceroId),
      notas,
      impuestos_total: impuestosTotal || "0",
      lineas: lineas.map((linea) => ({
        item_id: linea.itemId,
        cantidad: linea.cantidad,
        unidad: linea.unidad,
        costo_unitario: linea.costoUnitario,
      })),
      condicion,
      // Como al registrar: el vencimiento solo va a crédito
      ...(condicion === "credito" && { fecha_vencimiento: fechaVencimiento }),
    });
  }

  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Editar compra {purchaseInvoice.numero_documento}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack gap="4">
              <Field.Root readOnly>
                <Field.Label>Número de factura</Field.Label>
                <Input value={purchaseInvoice.numero_documento} readOnly />
              </Field.Root>
              <Field.Root>
                <Field.Label>Proveedor</Field.Label>
                <NativeSelect.Root>
                  <NativeSelect.Field
                    value={terceroId}
                    onChange={(event) => setTerceroId(event.target.value)}
                  >
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.nombre}
                      </option>
                    ))}
                  </NativeSelect.Field>
                </NativeSelect.Root>
              </Field.Root>
              <Field.Root>
                <Field.Label>Notas</Field.Label>
                <Textarea value={notas} onChange={(event) => setNotas(event.target.value)} />
              </Field.Root>
              <Field.Root>
                <Field.Label>Condición</Field.Label>
                <NativeSelect.Root>
                  <NativeSelect.Field
                    value={condicion}
                    onChange={(event) => setCondicion(event.target.value)}
                  >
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
                    onChange={(event) => setFechaVencimiento(event.target.value)}
                  />
                </Field.Root>
              )}
              <HStack align="end">
                <ProductCombobox
                  products={items}
                  itemId={itemId}
                  busqueda={busqueda}
                  onBusquedaChange={setBusqueda}
                  onSelect={(elegido) => {
                    setItemId(elegido ? elegido.id.toString() : "");
                    setBusqueda(elegido?.nombre ?? "");
                  }}
                />
                <Field.Root>
                  <Field.Label>
                    {item ? `Cantidad (${purchaseUnitLabel(item, true)})` : "Cantidad"}
                  </Field.Label>
                  <Input
                    inputMode="decimal"
                    value={cantidad}
                    onChange={(event) => setCantidad(sanitizeDecimal(event.target.value))}
                  />
                </Field.Root>
                <Field.Root>
                  <Field.Label>
                    {item ? `Costo por ${purchaseUnitLabel(item)}` : "Costo unitario"}
                  </Field.Label>
                  <Input
                    inputMode="decimal"
                    value={costoUnitario}
                    onChange={(event) => setCostoUnitario(sanitizeDecimal(event.target.value))}
                  />
                </Field.Root>
                <Button onClick={handleAddLine} disabled={!item || !cantidad || !costoUnitario}>
                  Agregar
                </Button>
              </HStack>
              <PurchaseLinesTable
                lineas={lineas}
                onChange={handleLineChange}
                onRemove={handleRemoveLine}
              />
              <Text>Subtotal: {formatCop(subtotal.toString())}</Text>
              <Field.Root>
                <Field.Label>Impuesto</Field.Label>
                <Input
                  inputMode="decimal"
                  value={impuestosTotal}
                  onChange={(event) => setImpuestosTotal(sanitizeDecimal(event.target.value))}
                />
              </Field.Root>
              <Text fontWeight="bold">Total: {formatCop(total.toString())}</Text>
              {errorMessage && <Text color="fg.error">{errorMessage}</Text>}
            </Stack>
          </Dialog.Body>
          <Dialog.Footer>
            <HStack>
              <Button variant="outline" onClick={onClose}>
                Cerrar
              </Button>
              <Button
                loading={isSubmitting}
                onClick={handleSave}
              >
                Guardar
              </Button>
            </HStack>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
