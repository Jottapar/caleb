import {
  Button,
  Checkbox,
  Field,
  Heading,
  HStack,
  Input,
  NativeSelect,
  Stack,
  Table,
  Text,
} from "@chakra-ui/react";
import { type ReactNode, useState } from "react";

import { ImageField, type PendingImage } from "../../../shared/components/ui/ImageField";
import {
  formatCop,
  formatQuantity,
  formatStock,
  sanitizeDecimal,
} from "../../../shared/lib/formatters";
import { convertQuantity, unitSymbol, unitsOfFamily } from "../../../shared/lib/units";
import { AddServiceDialog, useServices } from "../../services";
import { useTaxes } from "../../taxes";
import { useTechnicalSheets } from "../hooks/useTechnicalSheets";
import type { Supply, TechnicalSheet, TechnicalSheetCreate } from "../types";

// Una linea guarda solo el id y la cantidad: el nombre y el costo se buscan en la lista
// del momento, para no tener los mismos datos copiados en dos sitios.
type SheetLine = {
  id: number;
  cantidad: string;
};

// Un insumo ademas guarda la unidad en que se escribio su cantidad ("250" en "g").
type SupplyLine = SheetLine & { unidad: string };

type Props = {
  supplies: Supply[]; // solo productos activos marcados como insumo
  initialValues?: TechnicalSheet; // si viene, el formulario edita esa ficha; si no, crea una
  onSubmit: (data: TechnicalSheetCreate, imagen: PendingImage) => void;
  // La miniatura de la imagen actual, si la tiene. La arma quien abre el formulario, para que
  // technicalSheets no dependa de items.
  currentImage?: ReactNode;
  onCancel: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
  submitLabel: string;
};

export function TechnicalSheetForm({
  supplies,
  initialValues,
  onSubmit,
  currentImage = null,
  onCancel,
  isSubmitting,
  errorMessage,
  submitLabel,
}: Props) {
  const taxes = useTaxes();
  const services = useServices();
  const [nombre, setNombre] = useState(initialValues?.nombre ?? "");
  // La imagen elegida o quitada todavia no se sube: viaja al pulsar Guardar (historia 7c).
  const [pendingImage, setPendingImage] = useState<PendingImage>(null);
  // Al crear viene marcada: casi toda ficha se vende. Desmarcada, solo va dentro de otras.
  const [seVende, setSeVende] = useState(initialValues?.se_vende ?? true);
  const [precioVenta, setPrecioVenta] = useState(
    initialValues?.precio_venta ?? "",
  );
  const [impuestoId, setImpuestoId] = useState(
    initialValues?.impuesto_id.toString() ?? "",
  );

  const [supplyId, setSupplyId] = useState(supplies[0]?.id.toString() ?? "");
  const [supplyCantidad, setSupplyCantidad] = useState("");
  // La unidad en que se escribe la cantidad: arranca en la del insumo y solo ofrece su familia
  const [supplyUnidad, setSupplyUnidad] = useState(supplies[0]?.unidad ?? "");
  const selectedSupply = supplies.find((supply) => supply.id === Number(supplyId));
  const [supplyLines, setSupplyLines] = useState<SupplyLine[]>(
    (initialValues?.insumos ?? []).map((l) => ({
      id: l.item_id,
      cantidad: l.cantidad,
      unidad: l.unidad,
    })),
  );

  const [serviceLines, setServiceLines] = useState<SheetLine[]>(
    (initialValues?.servicios ?? []).map((l) => ({
      id: l.servicio_id,
      cantidad: l.cantidad,
    })),
  );
  const [addingService, setAddingService] = useState(false);

  // Fichas que pueden ir dentro de esta: activas, que no llevan hijas (un solo nivel) y que no
  // son la misma ficha que se edita. Que esta ficha no sea hija de otra lo valida el backend.
  const sheets = useTechnicalSheets();
  const childOptions = (sheets.data ?? []).filter(
    (sheet) =>
      sheet.activo && sheet.fichas.length === 0 && sheet.id !== initialValues?.id,
  );
  const [childId, setChildId] = useState("");
  const childSeleccionada = childId || childOptions[0]?.id.toString() || "";
  const [childCantidad, setChildCantidad] = useState("");
  const [childLines, setChildLines] = useState<SheetLine[]>(
    (initialValues?.fichas ?? []).map((l) => ({
      id: l.ficha_hija_id,
      cantidad: l.cantidad,
    })),
  );

  const impuestoSeleccionado =
    impuestoId || taxes.data?.[0]?.id.toString() || "";
  const serviceList = services.data ?? [];

  // Cada linea con los datos de su insumo o servicio, para pintar nombre y costo.
  const supplyRows = supplyLines.flatMap((linea) => {
    const supply =
      supplies.find((candidate) => candidate.id === linea.id) ??
      initialValues?.insumos
        .filter((previa) => previa.item_id === linea.id)
        .map((previa) => ({
          nombre: previa.nombre,
          costo_unidad: previa.costo_unitario,
          unidad: previa.unidad_insumo,
        }))[0];
    // El costo de una unidad del insumo (lo calcula el backend) esta en su unidad: 250 g de una
    // harina de 4.000 el kg = 0,25 x 4.000. Nunca `costo`, que es el de todo el contenido.
    return supply
      ? [
          {
            key: `item-${linea.id}`,
            tipo: "Insumo",
            id: linea.id,
            nombre: supply.nombre,
            cantidad: `${formatStock(linea.cantidad)} ${unitSymbol(linea.unidad)}`,
            costoLinea:
              Number(supply.costo_unidad) *
              convertQuantity(Number(linea.cantidad), linea.unidad, supply.unidad),
          },
        ]
      : [];
  });
  const serviceRows = serviceLines.flatMap((linea) => {
    const service =
      serviceList.find((candidate) => candidate.id === linea.id) ??
      initialValues?.servicios
        .filter((previa) => previa.servicio_id === linea.id)
        .map((previa) => ({
          nombre: previa.nombre,
          costo: previa.costo_unitario,
        }))[0];
    return service
      ? [
          {
            key: `service-${linea.id}`,
            tipo: "Servicio",
            id: linea.id,
            nombre: service.nombre,
            cantidad: linea.cantidad,
            costoLinea: Number(service.costo) * Number(linea.cantidad),
          },
        ]
      : [];
  });
  const childRows = childLines.flatMap((linea) => {
    const hija = (sheets.data ?? []).find((candidate) => candidate.id === linea.id);
    // El costo de la hija lo calcula el backend con sus propias lineas; su precio no cuenta
    return hija
      ? [
          {
            key: `sheet-${linea.id}`,
            tipo: "Ficha",
            id: linea.id,
            nombre: hija.nombre,
            cantidad: formatQuantity(linea.cantidad),
            costoLinea: Number(hija.costo) * Number(linea.cantidad),
          },
        ]
      : [];
  });
  const rows = [...supplyRows, ...serviceRows, ...childRows];
  // Con hijas, la ficha se vende siempre; lo elegido en la casilla vuelve a contar si se quitan.
  const llevaHijas = childLines.length > 0;
  const seVendeFinal = seVende || llevaHijas;
  // Solo una vista previa: el costo de verdad lo calcula el backend con los costos del momento.
  const costoTotal = rows.reduce((total, row) => total + row.costoLinea, 0);
  const hasLines = supplyLines.length + serviceLines.length + childLines.length > 0;

  function handleAddSupply() {
    if (!supplyId || !supplyCantidad || Number(supplyCantidad) <= 0) {
      return;
    }
    const id = Number(supplyId);
    // Si el insumo ya estaba, se reemplaza su cantidad: un insumo no se repite en la ficha.
    setSupplyLines((actuales) => [
      ...actuales.filter((linea) => linea.id !== id),
      { id, cantidad: supplyCantidad, unidad: supplyUnidad },
    ]);
    setSupplyCantidad("");
  }

  function handleAddChild() {
    if (!childSeleccionada || !childCantidad || Number(childCantidad) <= 0) {
      return;
    }
    const id = Number(childSeleccionada);
    // Si la hija ya estaba, se reemplaza su cantidad, como con insumos y servicios: no se repite.
    setChildLines((actuales) => [
      ...actuales.filter((linea) => linea.id !== id),
      { id, cantidad: childCantidad },
    ]);
    setChildCantidad("");
  }

  function handleRemove(row: { tipo: string; id: number }) {
    if (row.tipo === "Insumo") {
      setSupplyLines((actuales) => actuales.filter((linea) => linea.id !== row.id));
      return;
    }
    if (row.tipo === "Ficha") {
      setChildLines((actuales) => actuales.filter((linea) => linea.id !== row.id));
      return;
    }
    setServiceLines((actuales) => actuales.filter((linea) => linea.id !== row.id));
  }

  // Un servicio ya estaba en la ficha: se reemplaza su cantidad, como con los insumos (no se repite).
  function handleServiceAdded(service: { id: number }, cantidad: string) {
    setServiceLines((actuales) => [
      ...actuales.filter((linea) => linea.id !== service.id),
      { id: service.id, cantidad },
    ]);
    setAddingService(false);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    onSubmit({
      nombre,
      precio_venta: precioVenta || "0",
      se_vende: seVendeFinal,
      impuesto_id: Number(impuestoSeleccionado),
      insumos: supplyLines.map((linea) => ({
        item_id: linea.id,
        cantidad: linea.cantidad,
        unidad: linea.unidad,
      })),
      servicios: serviceLines.map((linea) => ({
        servicio_id: linea.id,
        cantidad: linea.cantidad,
      })),
      fichas: childLines.map((linea) => ({
        ficha_hija_id: linea.id,
        cantidad: linea.cantidad,
      })),
    }, pendingImage);
  }

  return (
    <>
      <Stack as="form" onSubmit={handleSubmit} gap="4">
        <Field.Root required>
          <Field.Label>Nombre</Field.Label>
          <Input
            value={nombre}
            onChange={(event) => setNombre(event.target.value)}
          />
        </Field.Root>

        <Field.Root>
          <Field.Label>Precio de venta</Field.Label>
          <Input
            inputMode="decimal"
            value={precioVenta}
            onChange={(event) =>
              setPrecioVenta(sanitizeDecimal(event.target.value))
            }
          />
        </Field.Root>

        {/* Una padre siempre se vende (historia 7g): con hijas la casilla queda marcada y bloqueada,
            para que el formulario no permita lo que el backend rechazaria al guardar. */}
        <Stack gap="1">
          <Checkbox.Root
            checked={seVendeFinal}
            disabled={llevaHijas}
            onCheckedChange={(e) => setSeVende(e.checked === true)}
          >
            <Checkbox.HiddenInput />
            <Checkbox.Control />
            <Checkbox.Label>Se vende</Checkbox.Label>
          </Checkbox.Root>
          {llevaHijas && (
            <Text fontSize="xs" color="fg.muted">
              Una ficha que lleva otras fichas siempre se vende
            </Text>
          )}
        </Stack>

        <Field.Root required>
          <Field.Label>Impuesto</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={impuestoSeleccionado}
              onChange={(event) => setImpuestoId(event.target.value)}
            >
              {taxes.data?.map((tax) => (
                <option key={tax.id} value={tax.id}>
                  {tax.nombre}
                </option>
              ))}
            </NativeSelect.Field>
          </NativeSelect.Root>
        </Field.Root>

        <Heading size="sm">Insumos que gasta una unidad</Heading>

        {supplies.length === 0 ? (
          <Text color="fg.muted">
            No tienes productos marcados como insumo. Marca "Es insumo" en un
            producto para poder usarlo aquí.
          </Text>
        ) : (
          <HStack align="end" wrap="wrap">
            <Field.Root flex="2" minW="40">
              <Field.Label>Insumo</Field.Label>
              <NativeSelect.Root>
                <NativeSelect.Field
                  value={supplyId}
                  onChange={(event) => {
                    setSupplyId(event.target.value);
                    const elegido = supplies.find(
                      (supply) => supply.id === Number(event.target.value),
                    );
                    setSupplyUnidad(elegido?.unidad ?? "");
                  }}
                >
                  {supplies.map((supply) => (
                    <option key={supply.id} value={supply.id}>
                      {supply.nombre}
                    </option>
                  ))}
                </NativeSelect.Field>
              </NativeSelect.Root>
            </Field.Root>
            <Field.Root flex="1" minW="28">
              <Field.Label>Cantidad de insumo</Field.Label>
              <Input
                inputMode="decimal"
                value={supplyCantidad}
                onChange={(event) =>
                  setSupplyCantidad(sanitizeDecimal(event.target.value))
                }
              />
            </Field.Root>
            <Field.Root flex="1" minW="28">
              <Field.Label>Unidad de insumo</Field.Label>
              <NativeSelect.Root>
                <NativeSelect.Field
                  value={supplyUnidad}
                  onChange={(event) => setSupplyUnidad(event.target.value)}
                >
                  {unitsOfFamily(selectedSupply?.unidad ?? "").map(
                    ({ abreviatura, simbolo, nombre }) => (
                      <option key={abreviatura} value={abreviatura}>
                        {nombre} ({simbolo})
                      </option>
                    ),
                  )}
                </NativeSelect.Field>
              </NativeSelect.Root>
            </Field.Root>
            <Button type="button" onClick={handleAddSupply}>
              Agregar insumo
            </Button>
          </HStack>
        )}

        {childOptions.length > 0 && (
          <>
            <Heading size="sm">Fichas que lleva una unidad</Heading>
            <HStack align="end" wrap="wrap">
              <Field.Root flex="2" minW="40">
                <Field.Label>Ficha</Field.Label>
                <NativeSelect.Root>
                  <NativeSelect.Field
                    value={childSeleccionada}
                    onChange={(event) => setChildId(event.target.value)}
                  >
                    {childOptions.map((sheet) => (
                      <option key={sheet.id} value={sheet.id}>
                        {sheet.nombre}
                      </option>
                    ))}
                  </NativeSelect.Field>
                </NativeSelect.Root>
              </Field.Root>
              <Field.Root flex="1" minW="28">
                <Field.Label>Cantidad de ficha</Field.Label>
                <Input
                  inputMode="decimal"
                  value={childCantidad}
                  onChange={(event) =>
                    setChildCantidad(sanitizeDecimal(event.target.value))
                  }
                />
              </Field.Root>
              <Button type="button" onClick={handleAddChild}>
                Agregar ficha
              </Button>
            </HStack>
          </>
        )}

        {/* La ventana deja elegir un servicio existente o crear uno nuevo; en ambos casos entra a la tabla. */}
        <HStack>
          <Button
            type="button"
            variant="outline"
            onClick={() => setAddingService(true)}
          >
            Agregar servicio
          </Button>
        </HStack>

        {rows.length > 0 && (
          <Table.Root size="sm">
            <Table.Header>
              <Table.Row>
                <Table.ColumnHeader>Tipo</Table.ColumnHeader>
                <Table.ColumnHeader>Nombre</Table.ColumnHeader>
                <Table.ColumnHeader>Cantidad</Table.ColumnHeader>
                <Table.ColumnHeader>Costo</Table.ColumnHeader>
                <Table.ColumnHeader></Table.ColumnHeader>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {rows.map((row) => (
                <Table.Row key={row.key}>
                  <Table.Cell>{row.tipo}</Table.Cell>
                  <Table.Cell>{row.nombre}</Table.Cell>
                  <Table.Cell>{row.cantidad}</Table.Cell>
                  <Table.Cell>{formatCop(String(row.costoLinea))}</Table.Cell>
                  <Table.Cell>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => handleRemove(row)}
                    >
                      Quitar
                    </Button>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        )}

        <ImageField
          texts={{
            label: "Imagen",
            typeError: "La imagen debe ser PNG, JPG o WebP",
            sizeError: "La imagen no puede pesar más de 5 MB",
            remove: "Quitar imagen",
            removedNote: "La imagen se quitará al guardar.",
            previewAlt: "Vista previa de la imagen",
            cropTitle: "Recortar imagen",
          }}
          current={currentImage}
          onChange={setPendingImage}
        />

        <Text fontWeight="medium">
          Costo de la ficha: {formatCop(String(costoTotal))}
        </Text>

        {errorMessage && <Text color="fg.error">{errorMessage}</Text>}

        <HStack>
          <Button
            type="submit"
            colorPalette="brand"
            loading={isSubmitting}
            disabled={!hasLines}
          >
            {submitLabel}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cerrar
          </Button>
        </HStack>
      </Stack>

      {/* Hermana y no hija del formulario: un <form> dentro de otro <form> no es HTML válido. */}
      {addingService && (
        <AddServiceDialog
          onAdd={handleServiceAdded}
          onClose={() => setAddingService(false)}
        />
      )}
    </>
  );
}
