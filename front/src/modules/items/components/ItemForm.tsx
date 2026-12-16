import { Button, Checkbox, Field, HStack, Input, NativeSelect, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { ImageField, type PendingImage } from "../../../shared/components/ui/ImageField";
import { useTaxes } from "../../taxes/hooks/useTaxes";
import { sanitizeDecimal } from "../../../shared/lib/formatters";
import type { Item, ItemCreate, ItemUpdate } from "../types";
import { ProductImage } from "./ProductImage";
import { UNIT_FAMILIES, unitSymbol } from "../../../shared/lib/units";

type Props = (
  | { initialValues?: undefined; onSubmit: (data: ItemCreate, imagen: PendingImage) => void }
  | { initialValues: Item; onSubmit: (data: ItemUpdate, imagen: PendingImage) => void }
) & {
  onCancel?: () => void;
  // Al crear, la pantalla desde donde se crea: pone su marca y ofrece la otra como casilla.
  kind?: "products" | "supplies";
  // Al crear desde la compra (historia 8g): el código escaneado ya puesto, y sin «Cantidad
  // inicial» (entra la cantidad de la línea) ni imagen (la compra va en una sola petición).
  initialCodigoFabricante?: string;
  forPurchase?: boolean;
  isSubmitting: boolean;
  errorMessage: string | null;
};

export function ItemForm({
  initialValues,
  onSubmit,
  onCancel,
  kind = "products",
  initialCodigoFabricante = "",
  forPurchase = false,
  isSubmitting,
  errorMessage,
}: Props) {
  const taxes = useTaxes();
  const [nombre, setNombre] = useState(initialValues?.nombre ?? "");
  const [codigoFabricante, setCodigoFabricante] = useState(
    initialValues?.codigo_fabricante ?? initialCodigoFabricante,
  );
  // Un producto de antes de la 3w no tiene ni código ni casilla: abre sin marcar, y se completa aquí
  const [sinCodigoFabricante, setSinCodigoFabricante] = useState(
    initialValues?.sin_codigo_fabricante ?? false,
  );
  // Al crear llega vacio a proposito: dejar un 1 invita a escribir el costo del frasco como si
  // fuera el de una unidad. Al editar se muestra sin los ceros de sobra ("250.0000" → "250").
  const [contenido, setContenido] = useState(
    initialValues ? String(Number(initialValues.contenido)) : "",
  );
  const [costo, setCosto] = useState(initialValues?.costo ?? "");
  const [precioVenta, setPrecioVenta] = useState(initialValues?.precio_venta ?? "");
  const [cantidadInicial, setCantidadInicial] = useState("");
  const [unidad, setUnidad] = useState(initialValues?.unidad ?? "und");
  const [impuestoId, setImpuestoId] = useState(initialValues?.impuesto_id.toString() ?? "");
  // Al crear, el ítem lleva la marca de la pantalla: en Productos se vende, en Insumos es insumo.
  const creatingSupply = !initialValues && kind === "supplies";
  const [seVende, setSeVende] = useState(initialValues?.se_vende ?? !creatingSupply);
  const [esInsumo, setEsInsumo] = useState(initialValues?.es_insumo ?? creatingSupply);
  // La imagen elegida o quitada todavia no se sube: viaja al pulsar Guardar.
  const [pendingImage, setPendingImage] = useState<PendingImage>(null);

  const impuestoSeleccionado = impuestoId || taxes.data?.[0]?.id.toString() || "";

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (initialValues) {
      onSubmit({
        nombre,
        contenido,
        costo,
        precio_venta: precioVenta,
        impuesto_id: Number(impuestoSeleccionado),
        se_vende: seVende,
        es_insumo: esInsumo,
        codigo_fabricante: codigoFabricante,
        sin_codigo_fabricante: sinCodigoFabricante,
      }, pendingImage);
      return;
    }
    onSubmit({
      nombre,
      unidad,
      contenido,
      costo,
      precio_venta: precioVenta,
      cantidad_inicial: forPurchase ? undefined : cantidadInicial,
      impuesto_id: Number(impuestoSeleccionado),
      se_vende: seVende,
      es_insumo: esInsumo,
      codigo_fabricante: codigoFabricante,
      sin_codigo_fabricante: sinCodigoFabricante,
    }, pendingImage);
  }

  return (
    <Stack as="form" onSubmit={handleSubmit} gap="4">
      <Field.Root required>
        <Field.Label>Nombre</Field.Label>
        <Input value={nombre} onChange={(event) => setNombre(event.target.value)} />
      </Field.Root>

      {/* El código lo genera Caleb (historia 3t): al crear todavía no existe, y al editar se
          muestra para saber cuál es, pero no se cambia ni se envía. */}
      {initialValues && (
        <Field.Root readOnly>
          <Field.Label>Código</Field.Label>
          <Input value={initialValues.codigo} readOnly />
        </Field.Root>
      )}

      {/* El código de barras que trae el producto (historia 3v), opcional. El lector escribe el
          código y da Enter: aquí ese Enter no envía el formulario, que todavía está a medio llenar. */}
      <Field.Root disabled={sinCodigoFabricante}>
        <Field.Label>Código de barras del fabricante</Field.Label>
        <Input
          value={codigoFabricante}
          // Lo que cabe en la columna; el backend también lo valida
          maxLength={50}
          onChange={(event) => setCodigoFabricante(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      </Field.Root>

      {/* El código es obligatorio salvo que el producto no lo traiga (historia 3w). Marcarla vacía
          el código: el backend rechaza un producto con las dos cosas. */}
      <Checkbox.Root
        checked={sinCodigoFabricante}
        onCheckedChange={(e) => {
          setSinCodigoFabricante(e.checked === true);
          if (e.checked === true) setCodigoFabricante("");
        }}
      >
        <Checkbox.HiddenInput />
        <Checkbox.Control />
        <Checkbox.Label>No trae código de barras</Checkbox.Label>
      </Checkbox.Root>

      {/* La unidad no se edita nunca: cambiaría el significado de las existencias y del historial. */}
      <Field.Root disabled={!!initialValues}>
        <Field.Label>Unidad</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field value={unidad} onChange={(event) => setUnidad(event.target.value)}>
            {UNIT_FAMILIES.map(({ familia, unidades }) => (
              <optgroup key={familia} label={familia}>
                {unidades.map(({ abreviatura, simbolo, nombre }) => (
                  <option key={abreviatura} value={abreviatura}>
                    {nombre} ({simbolo})
                  </option>
                ))}
              </optgroup>
            ))}
          </NativeSelect.Field>
        </NativeSelect.Root>
      </Field.Root>

      {/* El costo se escribe como se compra: cuanto trae (250 ml) y lo que costo ($19.000) */}
      <Field.Root required>
        <Field.Label>Contenido ({unitSymbol(unidad)})</Field.Label>
        <Input
          inputMode="decimal"
          value={contenido}
          onChange={(event) => setContenido(sanitizeDecimal(event.target.value))}
        />
      </Field.Root>

      <Field.Root>
        <Field.Label>Costo</Field.Label>
        <Input
          inputMode="decimal"
          value={costo}
          onChange={(event) => setCosto(sanitizeDecimal(event.target.value))}
        />
      </Field.Root>

      <Field.Root>
        <Field.Label>Precio de venta</Field.Label>
        <Input
          inputMode="decimal"
          value={precioVenta}
          onChange={(event) => setPrecioVenta(sanitizeDecimal(event.target.value))}
        />
      </Field.Root>

      {!initialValues && !forPurchase && (
        <Field.Root>
          <Field.Label>Cantidad inicial</Field.Label>
          <Input
            inputMode="decimal"
            value={cantidadInicial}
            onChange={(event) => setCantidadInicial(sanitizeDecimal(event.target.value))}
          />
        </Field.Root>
      )}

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

      <Stack gap="2">
        {creatingSupply ? (
          // Ya es insumo por crearse en Insumos: solo se pregunta si además se vende.
          <Checkbox.Root checked={seVende} onCheckedChange={(e) => setSeVende(e.checked === true)}>
            <Checkbox.HiddenInput />
            <Checkbox.Control />
            <Checkbox.Label>También se vende</Checkbox.Label>
          </Checkbox.Root>
        ) : !initialValues ? (
          // Ya se vende por crearse en Productos: solo se pregunta si además es insumo.
          <Checkbox.Root checked={esInsumo} onCheckedChange={(e) => setEsInsumo(e.checked === true)}>
            <Checkbox.HiddenInput />
            <Checkbox.Control />
            <Checkbox.Label>También se usa como insumo</Checkbox.Label>
          </Checkbox.Root>
        ) : (
          // Al editar se pueden cambiar las dos marcas.
          <>
            <Checkbox.Root checked={seVende} onCheckedChange={(e) => setSeVende(e.checked === true)}>
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label>Se vende</Checkbox.Label>
            </Checkbox.Root>
            <Checkbox.Root checked={esInsumo} onCheckedChange={(e) => setEsInsumo(e.checked === true)}>
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label>Es insumo</Checkbox.Label>
            </Checkbox.Root>
          </>
        )}
      </Stack>

      {!forPurchase && (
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
          current={
            initialValues?.imagen_ruta ? (
              <ProductImage
                path={`/items/${initialValues.id}/image`}
                version={initialValues.imagen_ruta}
                nombre={initialValues.nombre}
                maxH="32"
              />
            ) : null
          }
          onChange={setPendingImage}
        />
      )}

      {errorMessage && <Text color="fg.error">{errorMessage}</Text>}

      <HStack>
        <Button type="submit" colorPalette="brand" loading={isSubmitting}>
          Guardar
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cerrar
          </Button>
        )}
      </HStack>
    </Stack>
  );
}
