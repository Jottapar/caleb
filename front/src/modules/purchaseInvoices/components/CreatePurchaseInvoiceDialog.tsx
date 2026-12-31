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
import { useRef, useState } from "react";

import { formatCop, sanitizeDecimal } from "../../../shared/lib/formatters";
import {
  ItemCombobox,
  itemKey,
  purchaseUnitLabel,
  useFindItemByCode,
  type Item,
} from "../../items";
import {
  CreateThirdPartyDialog,
  ThirdPartyCombobox,
  type ThirdPartyOption,
} from "../../thirdParties";
import { lineTotal, purchaseUnit, quantityLabel } from "../purchaseInvoiceLabels";
import type {
  PurchaseInvoiceCartLine,
  PurchaseInvoiceCreate,
  PurchaseInvoiceNewItem,
} from "../types";
import { AssignManufacturerCodeDialog } from "./AssignManufacturerCodeDialog";
import { NewItemDialog, type NewItemLine } from "./NewItemDialog";
import { PurchaseLinesTable } from "./PurchaseLinesTable";

// Une una lista como en español, con el formateador del navegador:
// ["2 ml", "12 presentaciones", "1 kg"] → "2 ml, 12 presentaciones y 1 kg"
const listFormat = new Intl.ListFormat("es", { type: "conjunction" });

// Lo que la línea necesita de un producto. Un ítem nuevo de la compra (historia 8g) todavía no
// es un Item del backend, pero tiene esto: así el escaneo, el desplegable y el aviso de repetido
// lo tratan igual que a cualquier otro.
type LineProduct = Pick<
  Item,
  "id" | "nombre" | "unidad" | "codigo_fabricante" | "contenido" | "presentacion"
>;

// La clave de un ítem nuevo en el selector: su id provisional negativo ("new--1")
function newKey(id: number) {
  return `new-${id}`;
}

type Props = {
  onConfirm: (data: PurchaseInvoiceCreate) => void;
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

export function CreatePurchaseInvoiceDialog({
  onConfirm,
  onClose,
  isSubmitting,
  errorMessage,
}: Props) {
  // El proveedor elegido; null mientras no se elija
  const [supplier, setSupplier] = useState<ThirdPartyOption | null>(null);
  const [numeroDocumento, setNumeroDocumento] = useState("");
  const [condicion, setCondicion] = useState("");
  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [notas, setNotas] = useState("");
  const [impuestosTotal, setImpuestosTotal] = useState("");
  const [lineas, setLineas] = useState<PurchaseInvoiceCartLine[]>([]);
  const [creatingSupplier, setCreatingSupplier] = useState(false);
  // El código escaneado que se le está asignando a un producto sin código (historia 8h)
  const [assigningCode, setAssigningCode] = useState("");
  // Los productos e insumos creados en esta compra, que se guardan con ella (historia 8g)
  const [nuevos, setNuevos] = useState<PurchaseInvoiceNewItem[]>([]);
  // El formulario abierto para crear uno: de qué clase y con qué código (o "" sin escanear)
  const [creatingItem, setCreatingItem] = useState<{
    kind: "products" | "supplies";
    codigoFabricante: string;
  } | null>(null);

  // Lo que se está escribiendo para agregar una línea al carrito
  // El producto elegido en la línea, completo: ya no hay una lista completa donde buscarlo
  const [item, setItem] = useState<LineProduct | null>(null);
  // Lo que se ve escrito en «Producto o insumo» (historia 8m): lo que el usuario va buscando o el
  // nombre del producto elegido
  const [cantidad, setCantidad] = useState("");
  const [costoUnitario, setCostoUnitario] = useState("");
  // Lo que escribe el lector (historia 8f) y el aviso del último código que no encontró nada
  const [codigo, setCodigo] = useState("");
  const [codigoNoEncontrado, setCodigoNoEncontrado] = useState("");
  // El producto escaneado que ya estaba en el carrito, mientras se pregunta si va otra vez
  const [repetido, setRepetido] = useState<LineProduct | null>(null);
  // Para mover el cursor sin el mouse: código → cantidad → costo → código
  const codigoRef = useRef<HTMLInputElement>(null);
  const cantidadRef = useRef<HTMLInputElement>(null);
  const costoRef = useRef<HTMLInputElement>(null);
  // Los ítems nuevos llevan un id provisional negativo: -1 es el primero de `nuevos`
  const productos: LineProduct[] = nuevos.map((nuevo, index) => ({
    id: -(index + 1),
    nombre: nuevo.nombre,
    unidad: nuevo.unidad ?? "und",
    codigo_fabricante: nuevo.codigo_fabricante ?? "",
    contenido: nuevo.contenido,
    presentacion: nuevo.presentacion ?? "",
  }));
  // Los ítems nuevos como opciones del selector: no están en el backend hasta registrar la compra
  const newOptions = productos.map((producto) => ({
    key: newKey(producto.id),
    nombre: producto.nombre,
  }));
  const subtotal = lineas.reduce((suma, linea) => suma + lineTotal(linea), 0);
  const total = subtotal + Number(impuestosTotal || 0);

  // Elige el producto de la línea y deja su nombre en el campo; con null, la línea queda sin producto
  function handleItemChange(elegido: LineProduct | null) {
    setItem(elegido);
    // Ya se eligió un producto: el aviso de un código que no existía no aplica
    setCodigoNoEncontrado("");
  }

  // Deja el producto elegido en la línea, como si se hubiera elegido en el desplegable, y pasa el
  // cursor a la cantidad.
  function selectScanned(scanned: LineProduct) {
    handleItemChange(scanned);
    cantidadRef.current?.focus();
  }

  // La búsqueda de un código va al backend y puede fallar (red, sesión, servidor)
  const [errorCodigo, setErrorCodigo] = useState(false);
  const findByCode = useFindItemByCode("todos");
  // Cuál es el último escaneo: si la respuesta de uno anterior llega tarde, se ignora (historia 3ab)
  const ultimoEscaneo = useRef(0);

  // El lector escribe el código y da Enter. Solo busca por el código del fabricante: en la compra
  // no se busca por el de Caleb (decisión del 2026-12-15). Un código vacío no pregunta nada: los
  // productos sin código del fabricante lo tienen en "", y un Enter con el campo vacío no debe
  // encontrar ninguno.
  async function handleScan() {
    const buscado = codigo.trim();
    const escaneo = ++ultimoEscaneo.current;
    // Cada escaneo empieza de cero: la línea queda vacía (sin la cantidad ni el costo de otro
    // producto, que no se llenan solos) y se cierra la pregunta de un repetido anterior.
    setCodigo("");
    setItem(null);
    setCantidad("");
    setCostoUnitario("");
    setRepetido(null);
    setErrorCodigo(false);
    if (buscado === "") {
      setCodigoNoEncontrado("");
      return;
    }
    // Los productos del backend (activos, productos e insumos) y, si no, los ítems nuevos de esta
    // compra, que todavía no existen allá.
    let scanned: LineProduct | null | undefined;
    try {
      scanned = await findByCode("codigo_fabricante", buscado);
    } catch {
      if (escaneo === ultimoEscaneo.current) {
        setErrorCodigo(true);
      }
      return;
    }
    scanned ??= productos.find((candidate) => candidate.codigo_fabricante === buscado);
    // Si mientras tanto se escaneó otro código, este ya no cuenta: gana el último
    if (escaneo !== ultimoEscaneo.current) {
      return;
    }
    setCodigoNoEncontrado(scanned ? "" : buscado);
    if (!scanned) {
      return;
    }
    // Si ya está en el carrito, primero se pregunta: escanearlo dos veces suele ser un error
    if (lineas.some((linea) => linea.itemId === scanned.id)) {
      setRepetido(scanned);
      return;
    }
    selectScanned(scanned);
  }

  // El formulario ya trae la línea (decisiones del 2026-12-17): el ítem nuevo entra directo al
  // carrito, en presentaciones si es por empaque o en su medida si no, y la línea queda vacía
  // para el siguiente escaneo. El cursor lo pone en «Código de barras» el diálogo al cerrarse.
  function handleNewItemSaved(nuevo: PurchaseInvoiceNewItem, linea: NewItemLine) {
    setNuevos([...nuevos, nuevo]);
    setLineas([
      ...lineas,
      {
        itemId: -(nuevos.length + 1),
        nombre: nuevo.nombre,
        cantidad: linea.cantidad,
        unidad: linea.unidad,
        costoUnitario: linea.costoUnitario,
      },
    ]);
    setCodigoNoEncontrado("");
    setItem(null);
    setCantidad("");
    setCostoUnitario("");
    setCreatingItem(null);
  }

  // Ya guardado con su código, queda elegido en la línea como uno escaneado; el cursor lo pone
  // en «Cantidad» el diálogo al cerrarse.
  function handleCodeAssigned(assigned: Item) {
    handleItemChange(assigned);
    setAssigningCode("");
  }

  function handleRepeatedYes() {
    if (repetido) {
      selectScanned(repetido);
    }
    setRepetido(null);
  }

  function handleRepeatedNo() {
    setRepetido(null);
    codigoRef.current?.focus();
  }

  // El Enter del costo agrega con las mismas condiciones del botón y vuelve al código, listo
  // para el siguiente escaneo.
  function handleCostoEnter() {
    if (!item || !cantidad || !costoUnitario) {
      return;
    }
    handleAddLine();
    codigoRef.current?.focus();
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
        unidad: purchaseUnit(item),
        costoUnitario,
      },
    ]);
    // La línea queda vacía para la siguiente, sin avisos de un escaneo anterior
    setCodigoNoEncontrado("");
    setItem(null);
    setCantidad("");
    setCostoUnitario("");
  }

  function handleConfirm() {
    // El boton de registrar solo se habilita con un proveedor elegido
    if (!supplier) {
      return;
    }
    onConfirm({
      terceroId: supplier.id,
      numeroDocumento,
      condicion,
      fechaVencimiento,
      notas,
      impuestosTotal: impuestosTotal || "0",
      lineas,
      itemsNuevos: nuevos,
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
                {/* Solo activos: a un proveedor inactivo no se le registra una compra nueva */}
                <ThirdPartyCombobox
                  label="Proveedor"
                  placeholder="Elige un proveedor"
                  tipo="proveedor"
                  onlyActive
                  selected={supplier}
                  onSelect={setSupplier}
                />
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
                  {/* Al lado del producto: escanear es otra forma de elegirlo (historia 8f) */}
                  <Field.Root>
                    <Field.Label>Código de barras</Field.Label>
                    <Input
                      ref={codigoRef}
                      value={codigo}
                      onChange={(event) => {
                        setCodigo(event.target.value);
                        setErrorCodigo(false);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          handleScan();
                        }
                      }}
                    />
                  </Field.Root>
                  <ItemCombobox
                    label="Producto o insumo"
                    placeholder="Elige un ítem"
                    pantalla="todos"
                    onlyActive
                    selected={
                      item
                        ? { key: item.id < 0 ? newKey(item.id) : itemKey(item), nombre: item.nombre }
                        : null
                    }
                    localOptions={newOptions}
                    onSelectItem={(elegido) => {
                      handleItemChange(elegido);
                      // Como al escanear: elegido, el cursor pasa a la cantidad (decisión del 2026-12-18)
                      cantidadRef.current?.focus();
                    }}
                    onSelectLocal={(opcion) => {
                      const nuevo = productos.find((producto) => newKey(producto.id) === opcion.key);
                      if (nuevo) {
                        handleItemChange(nuevo);
                        cantidadRef.current?.focus();
                      }
                    }}
                  />
                  <Field.Root>
                    {/* «Cantidad (botellas)», «Cantidad (kg)»; sin producto, «Cantidad» */}
                    <Field.Label>
                      {item
                        ? `Cantidad (${purchaseUnitLabel(item, true)})`
                        : "Cantidad"}
                    </Field.Label>
                    <Input
                      ref={cantidadRef}
                      inputMode="decimal"
                      value={cantidad}
                      onChange={(event) =>
                        setCantidad(sanitizeDecimal(event.target.value))
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          costoRef.current?.focus();
                        }
                      }}
                    />
                  </Field.Root>
                  <Field.Root>
                    {/* «Costo por botella», «Costo por kg»; sin producto, «Costo unitario» */}
                    <Field.Label>
                      {item
                        ? `Costo por ${purchaseUnitLabel(item)}`
                        : "Costo unitario"}
                    </Field.Label>
                    <Input
                      ref={costoRef}
                      inputMode="decimal"
                      value={costoUnitario}
                      onChange={(event) =>
                        setCostoUnitario(sanitizeDecimal(event.target.value))
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          handleCostoEnter();
                        }
                      }}
                    />
                  </Field.Root>
                  <Button
                    onClick={handleAddLine}
                    disabled={!item || !cantidad || !costoUnitario}
                  >
                    Agregar
                  </Button>
                </HStack>

                {/* Al lado de «Producto o insumo», como «Crear proveedor» (historia 8g) */}
                <HStack>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setCreatingItem({
                        kind: "products",
                        codigoFabricante: "",
                      })
                    }
                  >
                    Crear nuevo producto
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setCreatingItem({
                        kind: "supplies",
                        codigoFabricante: "",
                      })
                    }
                  >
                    Crear nuevo insumo
                  </Button>
                </HStack>

                {errorCodigo && (
                  <Text color="fg.error">
                    No pudimos buscar el código. Intenta de nuevo.
                  </Text>
                )}

                {codigoNoEncontrado && (
                  <Stack role="group" aria-label="Código no encontrado" gap="2">
                    <Text color="fg.error">
                      No hay ningún producto activo con el código de barras{" "}
                      {codigoNoEncontrado}
                    </Text>
                    {/* Crear el producto con el código ya puesto (historia 8g) */}
                    <HStack>
                      <Button
                        size="sm"
                        onClick={() =>
                          setCreatingItem({
                            kind: "products",
                            codigoFabricante: codigoNoEncontrado,
                          })
                        }
                      >
                        Crear nuevo producto
                      </Button>
                      <Button
                        size="sm"
                        onClick={() =>
                          setCreatingItem({
                            kind: "supplies",
                            codigoFabricante: codigoNoEncontrado,
                          })
                        }
                      >
                        Crear nuevo insumo
                      </Button>
                      {/* Darle el código a un producto que no tiene (historia 8h) */}
                      <Button
                        size="sm"
                        onClick={() => setAssigningCode(codigoNoEncontrado)}
                      >
                        Asignar a un producto que ya tengo
                      </Button>
                    </HStack>
                  </Stack>
                )}
                {repetido && (
                  <HStack>
                    <Text>
                      {repetido.nombre} ya está en el carrito con{" "}
                      {listFormat.format(
                        lineas
                          .filter((linea) => linea.itemId === repetido.id)
                          .map((linea) =>
                            quantityLabel(linea.cantidad, linea.unidad),
                          ),
                      )}
                      . ¿Quieres agregarlo otra vez?
                    </Text>
                    <Button size="sm" onClick={handleRepeatedYes}>
                      Sí
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleRepeatedNo}
                    >
                      No
                    </Button>
                  </HStack>
                )}

                {lineas.length > 0 && (
                  <PurchaseLinesTable lineas={lineas} />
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
                  disabled={!supplier || !condicion || lineas.length === 0}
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
      {creatingItem && (
        <NewItemDialog
          kind={creatingItem.kind}
          codigoFabricante={creatingItem.codigoFabricante}
          onSave={handleNewItemSaved}
          onClose={() => setCreatingItem(null)}
          finalFocusEl={() => codigoRef.current}
        />
      )}

      {assigningCode && (
        <AssignManufacturerCodeDialog
          codigoFabricante={assigningCode}
          onAssigned={handleCodeAssigned}
          onClose={() => setAssigningCode("")}
          finalFocusEl={() => cantidadRef.current}
        />
      )}

      {creatingSupplier && (
        <CreateThirdPartyDialog
          title="Crear proveedor"
          tipo="proveedor"
          onCreated={setSupplier}
          onClose={() => setCreatingSupplier(false)}
        />
      )}
    </>
  );
}
