import { Button, Checkbox, Field, HStack, Input, NativeSelect, Stack, Text } from "@chakra-ui/react";
import { useId, useState } from "react";

import { ImageField, type PendingImage } from "../../../shared/components/ui/ImageField";
import { useTaxes } from "../../taxes/hooks/useTaxes";
import { useSimilarItems } from "../hooks/useSimilarItems";
import { sanitizeDecimal } from "../../../shared/lib/formatters";
import { useDebouncedValue } from "../../../shared/lib/useDebouncedValue";
import type { Item, ItemCreate, ItemUpdate } from "../types";
import { ProductImage } from "./ProductImage";
import {
  PRESENTATION,
  UNIT_FAMILIES,
  unitSymbol,
  unitsOfFamily,
  unitWord,
} from "../../../shared/lib/units";
import { boughtByPackage, PACKAGE_SUGGESTIONS, pluralize } from "../packages";

// El valor de «¿Cómo lo compras?» cuando se compra por empaque. Si no, el valor es la medida ("m").
const BY_PACKAGE = "empaque";
// Las medidas que se ofrecen, en el orden en que se le preguntan al usuario. El miligramo no está:
// nadie compra por miligramo (decisión del 2026-12-17).
const MEASURES = ["kg", "lb", "g", "l", "ml", "m", "cm", "und"];

// "kg" → "Kilogramo (kg)"; la unidad suelta se dice así para que no se confunda con el empaque.
function measureLabel(abreviatura: string) {
  if (abreviatura === "und") {
    return "Unidad suelta (und)";
  }
  const nombre = unitWord(abreviatura);
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} (${unitSymbol(abreviatura)})`;
}

// Cómo se compra un producto que ya existe: por empaque, o por su medida
function initialPurchaseMode(item: Item) {
  return boughtByPackage(item) ? BY_PACKAGE : item.unidad;
}

type Props = (
  | { initialValues?: undefined; onSubmit: (data: ItemCreate, imagen: PendingImage) => void }
  | { initialValues: Item; onSubmit: (data: ItemUpdate, imagen: PendingImage) => void }
) & {
  onCancel?: () => void;
  // Al crear, la pantalla desde donde se crea: pone su marca y ofrece la otra como casilla.
  kind?: "products" | "supplies";
  // Al crear desde la compra (historia 8g): el código escaneado ya puesto, y sin imagen (se sube
  // aparte cuando el producto existe, y en la compra no existe hasta registrarla).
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
  // «¿Cómo lo compras?»: BY_PACKAGE o la medida. Al crear arranca en la unidad suelta, la más simple.
  const [compra, setCompra] = useState(
    initialValues ? initialPurchaseMode(initialValues) : "und",
  );
  const [presentacion, setPresentacion] = useState(initialValues?.presentacion ?? "");
  // «¿Cuánto trae cada…?», solo por empaque. Al crear llega vacío a propósito: dejar un 1 invita a
  // escribir el costo del frasco como si fuera el de una unidad. Al editar se muestra sin los ceros
  // de sobra ("250.0000" → "250").
  const [contenido, setContenido] = useState(
    initialValues ? String(Number(initialValues.contenido)) : "",
  );
  const [unidadEmpaque, setUnidadEmpaque] = useState(initialValues?.unidad ?? "und");
  const [costo, setCosto] = useState(initialValues?.costo ?? "");
  // «¿Cómo lo vendes?» (historia 3y). Vacío = igual a como se compra, y así sigue a «¿Cómo lo
  // compras?» mientras el usuario no elija otra cosa. Al editar, la que tiene el producto.
  const [ventaElegida, setVentaElegida] = useState(initialValues?.unidad_venta ?? "");
  const [precioVenta, setPrecioVenta] = useState(initialValues?.precio_venta ?? "");
  const [cantidadInicial, setCantidadInicial] = useState("");
  const [impuestoId, setImpuestoId] = useState(initialValues?.impuesto_id.toString() ?? "");
  // Al crear, el ítem lleva la marca de la pantalla: en Productos se vende, en Insumos es insumo.
  const creatingSupply = !initialValues && kind === "supplies";
  const [seVende, setSeVende] = useState(initialValues?.se_vende ?? !creatingSupply);
  const [esInsumo, setEsInsumo] = useState(initialValues?.es_insumo ?? creatingSupply);
  // La imagen elegida o quitada todavia no se sube: viaja al pulsar Guardar.
  const [pendingImage, setPendingImage] = useState<PendingImage>(null);

  // Solo al crear: al editar, el producto ya existe y saldría parecido a sí mismo. Se le pregunta
  // al backend cuando se deja de escribir, no con cada letra. Si lo escrito no tiene ninguna
  // palabra de 3 letras o más («de», «x»), no hay con qué comparar y no se pregunta.
  const nombreEsperado = useDebouncedValue(nombre);
  const hayPalabra = nombreEsperado.split(/\s+/).some((palabra) => palabra.length >= 3);
  const similares = useSimilarItems(nombreEsperado, !initialValues && hayPalabra);
  // Sin consulta (al editar, o sin palabras de 3 letras) no hay aviso, aunque quede una respuesta vieja
  const parecidos = !initialValues && hayPalabra ? (similares.data?.items ?? []) : [];
  const masParecidos = !initialValues && hayPalabra ? (similares.data?.total ?? 0) - parecidos.length : 0;
  const impuestoSeleccionado = impuestoId || taxes.data?.[0]?.id.toString() || "";
  // Para que el campo del nombre ofrezca sus sugerencias, aunque haya dos formularios abiertos
  const sugerenciasId = useId();

  const porEmpaque = compra === BY_PACKAGE;
  // La unidad del producto: la de «¿Cuánto trae…?» por empaque, la misma medida si no
  const unidadProducto = porEmpaque ? unidadEmpaque : compra;
  // Lo que se compra, para las preguntas: «cada botella», «en botellas», «cada metro», «en metros»
  const nombreEmpaque = presentacion.trim() || "empaque";
  const cadaUno = porEmpaque ? nombreEmpaque : unitWord(compra);
  const enPlural = porEmpaque ? pluralize(nombreEmpaque) : unitWord(compra, true);
  // Cómo se puede vender: por su empaque, o en cualquier unidad de su familia salvo el miligramo
  // (como al comprar). Arranca igual a como se compra; si la elegida ya no sirve (cambió la unidad
  // del empaque), vuelve a esa.
  const ventas = [
    ...(porEmpaque ? [PRESENTATION] : []),
    ...unitsOfFamily(unidadProducto)
      .map(({ abreviatura }) => abreviatura)
      .filter((abreviatura) => abreviatura !== "mg" || unidadProducto === "mg"),
  ];
  const unidadVenta = ventas.includes(ventaElegida)
    ? ventaElegida
    : porEmpaque
      ? PRESENTATION
      : compra;
  // «Por botella», «Por metro»: lo mismo en la opción y en el precio
  const nombreVenta = (venta: string) =>
    venta === PRESENTATION ? nombreEmpaque : unitWord(venta);
  // Un producto viejo en una medida que ya no se ofrece (mg) se sigue viendo al editarlo
  const medidas = MEASURES.includes(compra) || porEmpaque ? MEASURES : [...MEASURES, compra];

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    // Por medida no se pregunta cuánto trae: es 1 de esa medida, y no hay empaque. El front no
    // convierte nada: manda lo que se escribió y el backend hace las cuentas.
    const comun = {
      nombre,
      presentacion: porEmpaque ? presentacion : "",
      contenido: porEmpaque ? contenido : "1",
      costo,
      unidad_venta: unidadVenta,
      precio_venta: precioVenta,
      impuesto_id: Number(impuestoSeleccionado),
      se_vende: seVende,
      es_insumo: esInsumo,
      codigo_fabricante: codigoFabricante,
      sin_codigo_fabricante: sinCodigoFabricante,
    };
    if (initialValues) {
      onSubmit(comun, pendingImage);
      return;
    }
    onSubmit({
      ...comun,
      unidad: unidadProducto,
      // «¿Cuánto tienes hoy?» se escribe en empaques o en la medida (12 botellas, 30 metros)
      cantidad_inicial: cantidadInicial,
      unidad_inicial: porEmpaque ? PRESENTATION : compra,
    }, pendingImage);
  }

  return (
    <Stack as="form" onSubmit={handleSubmit} gap="4">
      <Field.Root required>
        <Field.Label>Nombre</Field.Label>
        <Input value={nombre} onChange={(event) => setNombre(event.target.value)} />
        {parecidos.length > 0 && (
          <Stack gap="0" fontSize="sm" color="fg.warning">
            <Text>Ya tienes con un nombre parecido:</Text>
            {parecidos.map((item) => (
              <Text key={item.id}>
                {`${item.nombre} · ${item.codigo}${item.activo ? "" : " (inactivo)"}`}
              </Text>
            ))}
            {masParecidos > 0 && <Text>{`y ${masParecidos} más con un nombre parecido`}</Text>}
          </Stack>
        )}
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

      {/* Se pregunta como compra el usuario, no «unidad» y «contenido» (decisión del 2026-12-17).
          No se edita: la unidad del producto cambiaría el significado de las existencias. */}
      <Field.Root disabled={!!initialValues}>
        <Field.Label>¿Cómo lo compras?</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field value={compra} onChange={(event) => setCompra(event.target.value)}>
            <optgroup label="Por empaque">
              <option value={BY_PACKAGE}>Empaque (botella, rollo, caja…)</option>
            </optgroup>
            <optgroup label="Por medida">
              {medidas.map((abreviatura) => (
                <option key={abreviatura} value={abreviatura}>
                  {measureLabel(abreviatura)}
                </option>
              ))}
            </optgroup>
          </NativeSelect.Field>
        </NativeSelect.Root>
        {/* Para que el tinte se cree por tubo y no por caja: así la caja de 12 y los tubos sueltos
            entran al mismo producto (historia 8c). Al editar no se puede cambiar, así que no va. */}
        {!initialValues && (
          <Field.HelperText>
            Elige lo que cuentas al recibirlo (tubo, botella, huevo), no la caja en que llega
          </Field.HelperText>
        )}
      </Field.Root>

      {porEmpaque && (
        <>
          {/* Texto libre: las sugerencias solo ahorran escribir */}
          <Field.Root required>
            <Field.Label>Nombre del empaque</Field.Label>
            <Input
              value={presentacion}
              // Lo que cabe en la columna; el backend también lo valida
              maxLength={30}
              list={sugerenciasId}
              onChange={(event) => setPresentacion(event.target.value)}
            />
            <datalist id={sugerenciasId}>
              {PACKAGE_SUGGESTIONS.map((sugerencia) => (
                <option key={sugerencia} value={sugerencia} />
              ))}
            </datalist>
          </Field.Root>

          {/* El número y su unidad van en campos aparte: la unidad es la del producto */}
          <HStack align="start">
            <Field.Root required flex="1">
              <Field.Label>¿Cuánto trae cada {nombreEmpaque}?</Field.Label>
              <Input
                inputMode="decimal"
                value={contenido}
                onChange={(event) => setContenido(sanitizeDecimal(event.target.value))}
              />
              <Field.HelperText>
                Lo que dice la etiqueta o la factura. Ej: 120 ml, 50 m, 25 kg
              </Field.HelperText>
            </Field.Root>
            <NativeSelect.Root width="32" mt="7" disabled={!!initialValues}>
              <NativeSelect.Field
                aria-label="Unidad del empaque"
                value={unidadEmpaque}
                onChange={(event) => setUnidadEmpaque(event.target.value)}
              >
                {UNIT_FAMILIES.map(({ familia, unidades }) => (
                  <optgroup key={familia} label={familia}>
                    {unidades.map(({ abreviatura, simbolo }) => (
                      <option key={abreviatura} value={abreviatura}>
                        {simbolo}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </NativeSelect.Field>
            </NativeSelect.Root>
          </HStack>
        </>
      )}

      <Field.Root>
        <Field.Label>¿Cuánto te cuesta cada {cadaUno}?</Field.Label>
        <Input
          inputMode="decimal"
          value={costo}
          onChange={(event) => setCosto(sanitizeDecimal(event.target.value))}
        />
      </Field.Root>

      {/* No siempre se vende como se compra: la tela se compra por rollo y se vende por metro.
          El precio va por lo que se elija aquí, y el recibo vende en eso (historia 3y). */}
      <Field.Root>
        <Field.Label>¿Cómo lo vendes?</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={unidadVenta}
            onChange={(event) => setVentaElegida(event.target.value)}
          >
            {ventas.map((venta) => (
              <option key={venta} value={venta}>
                Por {nombreVenta(venta)}
              </option>
            ))}
          </NativeSelect.Field>
        </NativeSelect.Root>
      </Field.Root>

      <Field.Root>
        <Field.Label>Precio de venta por {nombreVenta(unidadVenta)}</Field.Label>
        <Input
          inputMode="decimal"
          value={precioVenta}
          onChange={(event) => setPrecioVenta(sanitizeDecimal(event.target.value))}
        />
      </Field.Root>

      {/* Sin «cuántas» ni «cuántos»: el nombre del empaque es libre y no se sabe su género */}
      {!initialValues && (
        <Field.Root>
          <Field.Label>¿Cuánto tienes hoy? (en {enPlural})</Field.Label>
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
