import {
  Box,
  Button,
  Dialog,
  Field,
  HStack,
  Input,
  InputGroup,
  NativeSelect,
  Stack,
  Table,
  Text,
} from "@chakra-ui/react";
import { useState } from "react";

import { formatQuantity } from "../../../shared/lib/formatters";
import type { Item } from "../../items/types";
import type { Tax } from "../../taxes";
import type { TechnicalSheet } from "../../technicalSheets";
import {
  CreateThirdPartyDialog,
  ThirdPartyCombobox,
  useFindThirdPartyByDocument,
  type ThirdParty,
} from "../../thirdParties";
import { formatMargin, margin, round2 } from "../margin";
import type { ReceiptCartLine } from "../types";
import { ItemCombobox, itemKey, saleUnitLabel, useFindItemByCode } from "../../items";

type Props = {
  sheets: TechnicalSheet[]; // solo fichas técnicas activas
  taxes: Tax[]; // para los impuestos del carrito
  cliente: ThirdParty | null; // el cliente elegido; null mientras no se elija
  onClienteChange: (cliente: ThirdParty) => void;
  condicion: string;
  onCondicionChange: (condicion: string) => void;
  fechaVencimiento: string;
  onFechaVencimientoChange: (fecha: string) => void;
  lineas: ReceiptCartLine[];
  onAddLine: (linea: ReceiptCartLine) => void;
  // Un escaneo: suma 1 a la línea o la crea con 1. La suma la hace el carrito (historia 3ab)
  onScanLine: (linea: Omit<ReceiptCartLine, "cantidad">) => void;
  onPriceChange: (linea: ReceiptCartLine, precio: string) => void;
  onRemoveLine: (linea: ReceiptCartLine) => void;
  onConfirm: () => void;
  onClose: () => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

// Un producto como opción del selector: lo que necesita la línea del recibo
function itemOption(item: Item) {
  return {
    key: itemKey(item),
    kind: "item" as const,
    id: item.id,
    nombre: item.nombre,
    unidad: item.unidad_venta,
    // Lo que se dice al lado de Cantidad: «botellas», «m»
    unidadLabel: saleUnitLabel(item, true),
    precio: item.precio_venta,
    label: item.nombre,
  };
}

export function CreateReceiptDialog({
  sheets,
  taxes,
  cliente,
  onClienteChange,
  condicion,
  onCondicionChange,
  fechaVencimiento,
  onFechaVencimientoChange,
  lineas,
  onAddLine,
  onScanLine,
  onPriceChange,
  onRemoveLine,
  onConfirm,
  onClose,
  isSubmitting,
  errorMessage,
}: Props) {
  // Productos y fichas van en un solo selector. La clave ("item-1", "sheet-1") distingue un
  // producto de una ficha con el mismo id. Los productos los busca el backend (historia 3aa); las
  // fichas se filtran aquí, con lo escrito, hasta la historia 7k.
  const sheetOptions = sheets.map((sheet) => ({
      key: `sheet-${sheet.id}`,
      kind: "sheet" as const,
      id: sheet.id,
      nombre: sheet.nombre,
      unidad: "",
      // Una ficha se vende por unidades: no hace falta decirlo
      unidadLabel: "",
      precio: sheet.precio_venta,
      label: `${sheet.nombre} (ficha ${sheet.codigo})`,
  }));
  type SaleOption = ReturnType<typeof itemOption> | (typeof sheetOptions)[number];
  // Lo elegido en el selector; null mientras no se elija (ya no se ofrece el primero de entrada)
  const [selected, setSelected] = useState<SaleOption | null>(null);
  // Los productos que se han ido eligiendo, para el costo y el margen de sus líneas: ya no hay
  // una lista completa de productos donde buscarlos
  const [knownItems, setKnownItems] = useState<Item[]>([]);

  function handleSelectItem(item: Item) {
    setSelected(itemOption(item));
    setKnownItems((conocidos) => [...conocidos.filter((i) => i.id !== item.id), item]);
  }
  const [cantidad, setCantidad] = useState("");
  const [creatingClient, setCreatingClient] = useState(false);
  // Lo que el usuario escribe en «Buscar por documento».
  const [documentoBuscado, setDocumentoBuscado] = useState("");
  // El documento de la última búsqueda sin resultado ("" = no hay aviso que mostrar).
  const [documentoNoEncontrado, setDocumentoNoEncontrado] = useState("");
  // La búsqueda por documento va al backend y puede fallar (red, sesión, servidor)
  const [errorBusqueda, setErrorBusqueda] = useState(false);

  const findByDocument = useFindThirdPartyByDocument("cliente");

  // Le pide al backend el cliente con ese documento exacto (sin los espacios de los extremos,
  // como se guarda): asi lo encuentra aunque no este entre los primeros 10 (historia 2r). Si lo
  // encuentra, lo elige igual que el selector.
  async function handleSearchByDocument() {
    // Sin nada escrito no se busca: un documento vacío no identifica a nadie.
    const documento = documentoBuscado.trim();
    if (!documento) {
      return;
    }
    setErrorBusqueda(false);
    let encontrado: ThirdParty | null;
    try {
      encontrado = await findByDocument(documento);
    } catch {
      setErrorBusqueda(true);
      return;
    }
    if (encontrado) {
      onClienteChange(encontrado);
      setDocumentoNoEncontrado("");
    } else {
      setDocumentoNoEncontrado(documento);
    }
  }

  // Lo que escribe el lector de código de barras (o el usuario a mano) en «Código».
  const [codigo, setCodigo] = useState("");
  // El código del último intento que no encontró nada ("" = no hay aviso que mostrar).
  const [codigoNoEncontrado, setCodigoNoEncontrado] = useState("");

  // La búsqueda de un código va al backend y puede fallar (red, sesión, servidor)
  const [errorCodigo, setErrorCodigo] = useState(false);
  const findByCode = useFindItemByCode("productos");

  // El lector escribe el código y da Enter: se agrega de una vez con cantidad 1, sin pulsar
  // Agregar, y el campo queda vacío para el siguiente escaneo.
  async function handleAddByCode() {
    // Exacto, sin los espacios de los extremos: al escribirlo a mano es fácil dejar alguno
    const buscado = codigo.trim();
    // El campo se vacía de una vez, sin esperar la respuesta: el lector ya está mandando el
    // siguiente código.
    setCodigo("");
    setErrorCodigo(false);
    // Un Enter con el campo vacío no pregunta nada: el backend lo tomaría como «sin filtro» y
    // devolvería cualquier producto. Tampoco deja un aviso.
    if (buscado === "") {
      setCodigoNoEncontrado("");
      return;
    }
    // Por su código de Caleb o por el del fabricante (historia 3v); nunca chocan, porque el del
    // fabricante es solo números. El backend devuelve solo productos activos que se venden.
    let item: Item | null;
    try {
      item = await findByCode("codigo", buscado);
    } catch {
      setErrorCodigo(true);
      return;
    }
    const sheet = sheets.find((ficha) => ficha.codigo === buscado);
    // Primero los productos: si un código escrito a mano coincidiera con el F- de una ficha,
    // gana el producto (pendiente en «08. Pendientes»).
    const encontrado = item
      ? {
          kind: "item" as const,
          id: item.id,
          nombre: item.nombre,
          unidad: item.unidad_venta,
          precio: item.precio_venta,
        }
      : sheet && {
          kind: "sheet" as const,
          id: sheet.id,
          nombre: sheet.nombre,
          unidad: "",
          precio: sheet.precio_venta,
        };
    if (item) {
      // Para el costo y el margen de su línea: ya no hay una lista completa donde buscarlo
      setKnownItems((conocidos) => [...conocidos.filter((i) => i.id !== item.id), item]);
    }
    if (encontrado) {
      onScanLine(encontrado);
    }
    // Cada intento reemplaza el aviso del anterior: solo queda si este tampoco encontró nada
    setCodigoNoEncontrado(encontrado ? "" : buscado);
  }

  function handleAddLine() {
    if (!selected || !cantidad) {
      return;
    }
    onAddLine({
      kind: selected.kind,
      id: selected.id,
      nombre: selected.nombre,
      cantidad,
      unidad: selected.unidad,
      precio: selected.precio,
    });
    setCantidad("");
  }

  // Costo, margen e impuesto de cada línea (historia 4j), con el costo ACTUAL del producto o la
  // ficha: el backend copia el suyo al crear el recibo. Se redondea cada línea, como el backend.
  const cartLines = lineas.map((linea) => {
    const item =
      linea.kind === "item"
        ? knownItems.find((i) => i.id === linea.id)
        : undefined;
    const sheet =
      linea.kind === "sheet"
        ? sheets.find((s) => s.id === linea.id)
        : undefined;
    // El costo de una unidad de venta (una botella) con 4 decimales, el mismo que copia el backend
    // al crear el recibo (historia 3y). En una ficha, su costo.
    const costoUnitario = item?.costo_unidad_venta ?? sheet?.costo_unidad ?? "0";
    const impuestoId = item?.impuesto_id ?? sheet?.impuesto_id;
    const porcentaje = Number(
      taxes.find((tax) => tax.id === impuestoId)?.porcentaje ?? 0,
    );
    const cantidad = Number(linea.cantidad);
    const precio = Number(linea.precio) || 0;
    const totalLinea = round2(cantidad * precio);
    return {
      linea,
      // «1 botella», «2 m»: la cantidad en su unidad de venta. Una ficha no tiene unidad.
      unidad: item ? saleUnitLabel(item, Number(linea.cantidad) !== 1) : "",
      costoUnitario,
      costoTotal: round2(cantidad * Number(costoUnitario)),
      margen: margin(precio, Number(costoUnitario)),
      // Solo con un precio escrito: un campo vacío no es vender a pérdida
      aPerdida: linea.precio.trim() !== "" && precio < Number(costoUnitario),
      totalLinea,
      impuesto: round2((totalLinea * porcentaje) / 100),
    };
  });
  const subtotal = cartLines.reduce((suma, l) => suma + l.totalLinea, 0);
  const impuestos = cartLines.reduce((suma, l) => suma + l.impuesto, 0);
  const costoTotal = cartLines.reduce((suma, l) => suma + l.costoTotal, 0);

  // Lo que todavía falta para poder crear el recibo, en palabras, para explicar el botón.
  const faltan = [
    !cliente && "elegir un cliente",
    !condicion && "elegir la condición",
    condicion === "credito" &&
      !fechaVencimiento &&
      "indicar la fecha de vencimiento",
    lineas.length === 0 && "agregar al menos un producto o ficha técnica",
    // El 0 vale (lo que se regala); vacío, negativo o algo que no es número, no
    ...lineas
      .filter(
        (linea) => !(linea.precio.trim() !== "" && Number(linea.precio) >= 0),
      )
      .map((linea) => `poner un precio válido a ${linea.nombre}`),
  ].filter(Boolean);

  return (
    <>
      {/* Ancha: el carrito lleva precio, costo y margen por línea (historia 4j) */}
      <Dialog.Root
        open
        size="xl"
        onOpenChange={(details) => !details.open && onClose()}
      >
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Crear Recibo</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Stack gap="4">
                <HStack align="end">
                  <ThirdPartyCombobox
                    label="Cliente"
                    placeholder="Selecciona un cliente"
                    tipo="cliente"
                    required
                    selected={cliente}
                    onSelect={onClienteChange}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCreatingClient(true)}
                  >
                    Crear cliente
                  </Button>
                </HStack>

                <HStack align="end">
                  <Field.Root>
                    <Field.Label>Buscar por documento</Field.Label>
                    <Input
                      value={documentoBuscado}
                      onChange={(event) => {
                        setDocumentoBuscado(event.target.value);
                        // Un aviso de otra búsqueda ya no aplica a lo que se está escribiendo
                        setDocumentoNoEncontrado("");
                        setErrorBusqueda(false);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          handleSearchByDocument();
                        }
                      }}
                    />
                  </Field.Root>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSearchByDocument}
                    disabled={!documentoBuscado.trim()}
                  >
                    Buscar
                  </Button>
                </HStack>

                {errorBusqueda && (
                  <Text color="fg.error">
                    No pudimos buscar el documento. Intenta de nuevo.
                  </Text>
                )}

                {documentoNoEncontrado && !cliente && (
                  <Text color="fg.muted">
                    No hay un cliente con el documento {documentoNoEncontrado}.
                  </Text>
                )}

                {/* Los datos del cliente elegido, para confirmar que es el correcto */}
                {cliente && (
                  <Box
                    borderWidth="1px"
                    borderRadius="md"
                    p="3"
                    aria-label="Datos del cliente"
                  >
                    <Stack gap="1">
                      <Text fontWeight="medium">{cliente.nombre}</Text>
                      <Text color="fg.muted">
                        Documento: {cliente.documento}
                      </Text>
                      <Text color="fg.muted">Correo: {cliente.email}</Text>
                      <Text color="fg.muted">Teléfono: {cliente.telefono}</Text>
                      <Text color="fg.muted">
                        Dirección: {cliente.direccion}
                      </Text>
                    </Stack>
                  </Box>
                )}

                <Field.Root>
                  <Field.Label>Código</Field.Label>
                  <Input
                    value={codigo}
                    onChange={(event) => {
                      setCodigo(event.target.value);
                      setErrorCodigo(false);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        handleAddByCode();
                      }
                    }}
                  />
                </Field.Root>

                {errorCodigo && (
                  <Text color="fg.error">
                    No pudimos buscar el código. Intenta de nuevo.
                  </Text>
                )}

                {codigoNoEncontrado && (
                  <Text color="fg.muted">
                    No hay un producto o ficha a la venta con el código{" "}
                    {codigoNoEncontrado}.
                  </Text>
                )}

                {/* Producto o ficha y cantidad en la misma fila, con el botón de agregar al lado */}
                <HStack align="end">
                  <Box flex="2">
                    <ItemCombobox
                      label="Producto"
                      placeholder="Elige un producto o una ficha"
                      pantalla="productos"
                      onlyActive
                      selected={selected ? { key: selected.key, nombre: selected.label } : null}
                      onSelectItem={handleSelectItem}
                      localOptions={sheetOptions}
                      onSelectLocal={setSelected}
                    />
                  </Box>
                  <Field.Root required flex="1">
                    <Field.Label>Cantidad</Field.Label>
                    {/* En qué se vende lo elegido, para saber qué número escribir: 2 m, 1 botella */}
                    <InputGroup endElement={selected?.unidadLabel || undefined}>
                      <Input
                        value={cantidad}
                        onChange={(event) => setCantidad(event.target.value)}
                      />
                    </InputGroup>
                  </Field.Root>
                  <Button type="button" onClick={handleAddLine}>
                    Agregar
                  </Button>
                </HStack>

                <Field.Root required>
                  <Field.Label>Condición</Field.Label>
                  <NativeSelect.Root>
                    <NativeSelect.Field
                      value={condicion}
                      onChange={(event) =>
                        onCondicionChange(event.target.value)
                      }
                    >
                      {/* Vacía a propósito: obliga a elegir, en vez de pasar con "contado" sin pensar */}
                      <option value="">Selecciona una condición</option>
                      <option value="contado">Contado</option>
                      <option value="credito">Crédito</option>
                    </NativeSelect.Field>
                  </NativeSelect.Root>
                </Field.Root>

                {condicion === "credito" && (
                  <Field.Root required>
                    <Field.Label>Fecha de vencimiento</Field.Label>
                    <Input
                      type="date"
                      value={fechaVencimiento}
                      onChange={(event) =>
                        onFechaVencimientoChange(event.target.value)
                      }
                    />
                  </Field.Root>
                )}

                {lineas.length > 0 && (
                  <Table.ScrollArea>
                    <Table.Root>
                      <Table.Header>
                        <Table.Row>
                          <Table.ColumnHeader>
                            Producto o ficha
                          </Table.ColumnHeader>
                          <Table.ColumnHeader>Cantidad</Table.ColumnHeader>
                          <Table.ColumnHeader>Precio</Table.ColumnHeader>
                          <Table.ColumnHeader>
                            Costo unitario
                          </Table.ColumnHeader>
                          <Table.ColumnHeader>Costo total</Table.ColumnHeader>
                          <Table.ColumnHeader>Margen</Table.ColumnHeader>
                          <Table.ColumnHeader></Table.ColumnHeader>
                        </Table.Row>
                      </Table.Header>
                      <Table.Body>
                        {cartLines.map(({ linea, ...calculo }) => (
                          <Table.Row key={`${linea.kind}-${linea.id}`}>
                            <Table.Cell>{linea.nombre}</Table.Cell>
                            <Table.Cell>
                              {`${formatQuantity(linea.cantidad)} ${calculo.unidad}`.trim()}
                            </Table.Cell>
                            <Table.Cell>
                              {/* Solo Colombia, solo COP: se dice al lado para que no quede duda */}
                              <InputGroup endElement="COP" minW="36">
                                <Input
                                  aria-label={`Precio de ${linea.nombre}`}
                                  value={linea.precio}
                                  onChange={(event) =>
                                    onPriceChange(linea, event.target.value)
                                  }
                                />
                              </InputGroup>
                            </Table.Cell>
                            <Table.Cell
                              aria-label={`Costo unitario de ${linea.nombre}`}
                            >
                              {calculo.costoUnitario}
                            </Table.Cell>
                            <Table.Cell
                              aria-label={`Costo total de ${linea.nombre}`}
                            >
                              {calculo.costoTotal.toFixed(2)}
                            </Table.Cell>
                            <Table.Cell>
                              <Text aria-label={`Margen de ${linea.nombre}`}>
                                {formatMargin(calculo.margen)}
                              </Text>
                              {/* Solo avisa: vender a pérdida a veces es a propósito. Va debajo del
                                margen, en la misma celda, para no descuadrar las columnas. */}
                              {calculo.aPerdida && (
                                <Text color="fg.error" fontSize="sm">
                                  Vendes a pérdida
                                </Text>
                              )}
                            </Table.Cell>
                            <Table.Cell>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onRemoveLine(linea)}
                              >
                                Quitar
                              </Button>
                            </Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                    </Table.Root>
                  </Table.ScrollArea>
                )}

                {lineas.length > 0 && (
                  <Stack gap="1">
                    <Text>Subtotal: {subtotal.toFixed(2)}</Text>
                    <Text>Impuestos: {impuestos.toFixed(2)}</Text>
                    <Text fontWeight="bold">
                      Total: {(subtotal + impuestos).toFixed(2)}
                    </Text>
                    <Text>Costo total: {costoTotal.toFixed(2)}</Text>
                    <Text>
                      Margen total: {formatMargin(margin(subtotal, costoTotal))}
                    </Text>
                  </Stack>
                )}

                {/* Mientras falte algo, el botón de crear está deshabilitado: aquí se dice qué */}
                {faltan.length > 0 && (
                  <Text color="fg.muted">Falta: {faltan.join(", ")}.</Text>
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
                  disabled={faltan.length > 0}
                  onClick={onConfirm}
                >
                  Crear Recibo
                </Button>
              </HStack>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>

      {/* Hermano y no hijo del diálogo del recibo. Desde un recibo siempre se crea un cliente:
          un proveedor no podría elegirse aquí. El cliente creado queda elegido. */}
      {creatingClient && (
        <CreateThirdPartyDialog
          title="Crear cliente"
          tipo="cliente"
          documento={documentoNoEncontrado}
          onCreated={onClienteChange}
          onClose={() => setCreatingClient(false)}
        />
      )}
    </>
  );
}
