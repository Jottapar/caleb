import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { clickItemOption, itemsHandler, typeInItem } from "../../../shared/test/itemHelpers";
import { chooseThirdParty, clickThirdPartyOption, thirdPartiesHandler, typeInThirdParty } from "../../../shared/test/thirdPartyHelpers";
import { PurchaseInvoicesPage } from "./PurchaseInvoicesPage";

const PURCHASE_INVOICES_URL = "/api/v1/purchase-invoices";
const THIRD_PARTIES_URL = "/api/v1/third-parties";
const ITEMS_URL = "/api/v1/items";
const BANKS_URL = "/api/v1/banks";

const PROVEEDOR = {
  id: 1,
  tipo: "proveedor",
  nombre: "Distribuidora Uno",
  documento: "900123456",
  email: "uno@correo.com",
  telefono: "3001234567",
  direccion: "Calle 1 # 2-3",
  activo: true,
};

const HARINA = {
  id: 1,
  codigo: "P0001",
  codigo_fabricante: "",
  nombre: "Harina",
  // Se compra por kilo (por medida): la línea de la compra va en kg (historia 8c)
  unidad: "kg",
  contenido: "1.0000",
  presentacion: "",
  costo: "3000.00",
  costo_unidad: "3000.0000",
  unidad_venta: "kg",
  costo_unidad_venta: "3000.0000",
  precio_venta: "0.00",
  impuesto_id: 1,
  se_vende: false,
  es_insumo: true,
  activo: true,
  imagen_ruta: "",
  existencias: "0.0000", existencias_compra: "0.0000", existencias_venta: "0.0000",
};

const COMPRA = {
  id: 1,
  tercero_id: 1,
  numero_documento: "FAC-100",
  fecha: "2026-12-14",
  condicion: "contado",
  fecha_vencimiento: "2026-12-14",
  estado: "emitido",
  subtotal: "150000.00",
  impuestos_total: "28500.00",
  total: "178500.00",
  notas: "",
  proveedor_nombre: "Distribuidora Uno",
  lineas: [],
};

function mockBase() {
  server.use(
    thirdPartiesHandler([PROVEEDOR]),
    itemsHandler([HARINA]),
    http.get(BANKS_URL, () => HttpResponse.json([])),
    // La página pide la lista de compras (historia 8b); por defecto no hay ninguna
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([])),
  );
}

function renderPage() {
  renderWithProviders([{ path: "/", element: <PurchaseInvoicesPage /> }]);
}

// Escribe en «Producto o insumo» una letra a la vez. Con un solo user.type, en jsdom el Combobox
// de Chakra toca el campo a mitad de la palabra y user-event pierde una letra («harin» → «harn»).
// Cada user.type vuelve a poner el cursor al final, así que escribir letra por letra no pierde ninguna.
async function typeInItemField(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  texto: string,
) {
  const campo = within(dialog).getByRole("combobox", { name: "Producto o insumo" });
  await user.clear(campo);
  for (const letra of texto) {
    await user.type(campo, letra);
  }
}

// Elige un producto en «Producto o insumo» de la línea, como lo haría el usuario
async function chooseItem(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  nombre: string,
) {
  await typeInItemField(dialog, user, nombre);
  await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: nombre }));
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Registrar compra" }),
  );
  return screen.findByRole("dialog", { name: "Registrar compra" });
}

// 10 segundos y no 5: es el primer test del archivo (paga el arranque de Chakra y del Combobox) y el
// que más escribe, letra por letra en «Producto o insumo». Con toda la suite corriendo a la vez,
// pasaba de los 5 segundos por lentitud, no por un error.
it("registra una compra eligiendo proveedor, agregando una línea y escribiendo el impuesto, y envía todo en una petición", { timeout: 10_000 }, async () => {
  let body: Record<string, unknown> = {};
  mockBase();
  server.use(
    http.post(PURCHASE_INVOICES_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(COMPRA, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await chooseThirdParty(user, dialog, "Proveedor", "Distribuidora Uno");
  await user.type(
    within(dialog).getByLabelText("Número de factura"),
    "FAC-100",
  );
  await user.selectOptions(
    within(dialog).getByLabelText("Condición"),
    "contado",
  );
  await user.type(within(dialog).getByLabelText("Notas"), "Llegó completa");
  await chooseItem(dialog, user, "Harina");
  await user.type(within(dialog).getByLabelText(/^Cantidad/), "50");
  await user.type(within(dialog).getByLabelText(/^Costo/), "3000");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.type(within(dialog).getByLabelText("Impuesto"), "28500");
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Registrar compra" }),
    ).not.toBeInTheDocument(),
  );
  expect(body).toEqual({
    tercero_id: 1,
    numero_documento: "FAC-100",
    condicion: "contado",
    notas: "Llegó completa",
    impuestos_total: "28500",
    lineas: [
      { item_id: 1, cantidad: "50", unidad: "kg", costo_unitario: "3000" },
    ],
  });
  expect(
    await screen.findByText("Compra FAC-100 registrada"),
  ).toBeInTheDocument();
});

it("muestra el total de cada línea y el subtotal, el impuesto y el total de la compra", async () => {
  mockBase();
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await chooseItem(dialog, user, "Harina");
  await user.type(within(dialog).getByLabelText(/^Cantidad/), "50");
  await user.type(within(dialog).getByLabelText(/^Costo/), "3000");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.type(within(dialog).getByLabelText("Impuesto"), "28500");

  // 50 kg × 3.000 = 150.000; + 28.500 de impuesto = 178.500
  expect(
    within(dialog).getByRole("cell", { name: "150.000 COP" }),
  ).toBeInTheDocument();
  expect(within(dialog).getByText("Subtotal: 150.000 COP")).toBeInTheDocument();
  expect(within(dialog).getByText("Total: 178.500 COP")).toBeInTheDocument();
});

it("el campo de vencimiento aparece solo cuando elijo crédito", async () => {
  mockBase();
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  expect(
    within(dialog).queryByLabelText("Vencimiento"),
  ).not.toBeInTheDocument();
  await user.selectOptions(
    within(dialog).getByLabelText("Condición"),
    "credito",
  );

  expect(within(dialog).getByLabelText("Vencimiento")).toBeInTheDocument();
});

it("el desplegable de proveedores ofrece solo los activos, y el de ítems solo productos e insumos activos", async () => {
  server.use(
    thirdPartiesHandler([
        PROVEEDOR,
        { ...PROVEEDOR, id: 2, nombre: "Proveedor Inactivo", activo: false },
        { ...PROVEEDOR, id: 3, tipo: "cliente", nombre: "Un Cliente" },
      ]),
    itemsHandler([
        HARINA,
        {
          ...HARINA,
          id: 2,
          nombre: "Pan",
          unidad: "und",
          se_vende: true,
          es_insumo: false,
        },
        { ...HARINA, id: 3, nombre: "Azúcar Inactiva", activo: false },
      ]),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  // El selector de proveedor le pide al backend solo los activos (historia 2r)
  await user.click(within(dialog).getByRole("combobox", { name: "Proveedor" }));
  await within(screen.getByRole("listbox")).findByRole("option", { name: "Distribuidora Uno" });
  const proveedores = listedItems();
  await user.keyboard("{Escape}");
  // La lista de «Producto o insumo» se abre al hacer clic en el campo (historia 8m)
  await user.click(within(dialog).getByRole("combobox", { name: "Producto o insumo" }));

  expect(proveedores).toEqual(["Distribuidora Uno"]);
  expect(listedItems()).toEqual(["Harina", "Pan"]);
});

// Un jabón que se compra por botella de 120 ml (historia 8c)
const JABON = {
  ...HARINA,
  id: 7,
  nombre: "Jabón",
  unidad: "ml",
  contenido: "120.0000",
  presentacion: "botella",
};

it("un producto por botella pide «Cantidad (botellas)» y «Costo por botella», no deja elegir unidad y la línea va en presentaciones", async () => {
  let body: Record<string, unknown> = {};
  mockBase();
  server.use(
    itemsHandler([JABON]),
    http.post(PURCHASE_INVOICES_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(COMPRA, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await chooseThirdParty(user, dialog, "Proveedor", "Distribuidora Uno");
  await user.selectOptions(within(dialog).getByLabelText("Condición"), "contado");
  await chooseItem(dialog, user, "Jabón");

  expect(within(dialog).queryByLabelText("Unidad")).not.toBeInTheDocument();
  await user.type(within(dialog).getByLabelText("Cantidad (botellas)"), "12");
  await user.type(within(dialog).getByLabelText("Costo por botella"), "6000");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  await waitFor(() =>
    expect(body.lineas).toEqual([
      { item_id: 7, cantidad: "12", unidad: "presentacion", costo_unitario: "6000" },
    ]),
  );
});

it("un producto por kilo pide «Cantidad (kg)» y «Costo por kg» y la línea va en kg", async () => {
  let body: Record<string, unknown> = {};
  mockBase();
  server.use(
    http.post(PURCHASE_INVOICES_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(COMPRA, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await chooseThirdParty(user, dialog, "Proveedor", "Distribuidora Uno");
  await user.selectOptions(within(dialog).getByLabelText("Condición"), "contado");
  await chooseItem(dialog, user, "Harina");

  expect(within(dialog).queryByLabelText("Unidad")).not.toBeInTheDocument();
  await user.type(within(dialog).getByLabelText("Cantidad (kg)"), "25");
  await user.type(within(dialog).getByLabelText("Costo por kg"), "3000");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  await waitFor(() =>
    expect(body.lineas).toEqual([
      { item_id: 1, cantidad: "25", unidad: "kg", costo_unitario: "3000" },
    ]),
  );
});

it("crea un proveedor desde la compra con el mismo formulario y queda elegido", async () => {
  let terceros: (typeof PROVEEDOR)[] = [PROVEEDOR];
  let enviado: Record<string, unknown> = {};
  const NUEVO = {
    ...PROVEEDOR,
    id: 2,
    nombre: "Proveedor Nuevo",
    documento: "800111222",
    cuenta_bancaria: null,
  };
  mockBase();
  server.use(
    thirdPartiesHandler(() => terceros),
    http.post(THIRD_PARTIES_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      terceros = [PROVEEDOR, NUEVO];
      return HttpResponse.json(NUEVO, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.click(
    within(dialog).getByRole("button", { name: "Crear proveedor" }),
  );
  const proveedorDialog = await screen.findByRole("dialog", {
    name: "Crear proveedor",
  });
  // El tipo no se pregunta: desde una compra siempre se crea un proveedor
  expect(
    within(proveedorDialog).queryByLabelText("Tipo"),
  ).not.toBeInTheDocument();
  await user.type(
    within(proveedorDialog).getByLabelText("Nombre"),
    "Proveedor Nuevo",
  );
  await user.type(
    within(proveedorDialog).getByLabelText("Documento"),
    "800111222",
  );
  await user.type(
    within(proveedorDialog).getByLabelText("Correo"),
    "nuevo@correo.com",
  );
  await user.type(
    within(proveedorDialog).getByLabelText("Teléfono"),
    "3109876543",
  );
  await user.type(
    within(proveedorDialog).getByLabelText("Dirección"),
    "Carrera 4 # 5-6",
  );
  await user.click(
    within(proveedorDialog).getByRole("button", { name: "Guardar" }),
  );

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Crear proveedor" }),
    ).not.toBeInTheDocument(),
  );
  expect(enviado).toMatchObject({
    tipo: "proveedor",
    nombre: "Proveedor Nuevo",
  });
  await waitFor(() =>
    expect(within(dialog).getByRole("combobox", { name: "Proveedor" })).toHaveValue(
      "Proveedor Nuevo",
    ),
  );
});

async function fillMinimalPurchase(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  await chooseThirdParty(user, dialog, "Proveedor", "Distribuidora Uno");
  await user.selectOptions(
    within(dialog).getByLabelText("Condición"),
    "contado",
  );
  await chooseItem(dialog, user, "Harina");
  await user.type(within(dialog).getByLabelText(/^Cantidad/), "1");
  await user.type(within(dialog).getByLabelText(/^Costo/), "3000");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
}

it("el número de factura puede quedar vacío y la compra se envía igual", async () => {
  let body: Record<string, unknown> = {};
  mockBase();
  server.use(
    http.post(PURCHASE_INVOICES_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(
        { ...COMPRA, numero_documento: "FCC0001" },
        { status: 201 },
      );
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await fillMinimalPurchase(dialog, user);
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  expect(
    await screen.findByText("Compra FCC0001 registrada"),
  ).toBeInTheDocument();
  expect(body.numero_documento).toBe("");
});

it("muestra el error del backend si el servidor rechaza la compra", async () => {
  mockBase();
  server.use(
    http.post(PURCHASE_INVOICES_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "Ya registraste la factura FAC-100 de este proveedor",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await fillMinimalPurchase(dialog, user);
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  expect(
    await within(dialog).findByText(
      "Ya registraste la factura FAC-100 de este proveedor",
    ),
  ).toBeInTheDocument();
});

// ---------- Listar las compras (historia 8b) ----------

it("muestra la lista con número de factura, fecha, proveedor, condición y total", async () => {
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () =>
      HttpResponse.json([
        {
          ...COMPRA,
          id: 2,
          numero_documento: "FAC-200",
          condicion: "credito",
          total: "50000.00",
        },
        COMPRA,
      ]),
    ),
  );

  renderPage();

  const filas = await screen.findAllByRole("row");
  // La primera fila es el encabezado; las compras llegan ya ordenadas desde el backend
  expect(
    within(filas[1])
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual([
    "FAC-200",
    "2026-12-14",
    "Distribuidora Uno",
    "Crédito",
    "50.000 COP",
    "Activa",
    "VerEditarCancelar",
  ]);
  expect(
    within(filas[2])
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual([
    "FAC-100",
    "2026-12-14",
    "Distribuidora Uno",
    "Contado",
    "178.500 COP",
    "Activa",
    "VerEditarCancelar",
  ]);
});

it("pagina de a 10 y deja ampliar a 50", async () => {
  mockBase();
  const doce = Array.from({ length: 12 }, (_, index) => ({
    ...COMPRA,
    id: index + 1,
    numero_documento: `FAC-${index + 1}`,
  }));
  server.use(http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json(doce)));
  const user = userEvent.setup();

  renderPage();

  // 10 compras más la fila del encabezado
  expect(await screen.findAllByRole("row")).toHaveLength(11);
  await user.selectOptions(screen.getByLabelText("Compras por página"), "50");
  expect(screen.getAllByRole("row")).toHaveLength(13);
});

it("dice «No tienes compras registradas» cuando no hay compras", async () => {
  mockBase();

  renderPage();

  expect(
    await screen.findByText("No tienes compras registradas"),
  ).toBeInTheDocument();
});

it("al registrar una compra, aparece en la lista sin recargar la página", async () => {
  let compras: unknown[] = [];
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json(compras)),
    http.post(PURCHASE_INVOICES_URL, () => {
      compras = [COMPRA];
      return HttpResponse.json(COMPRA, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  expect(screen.getByText("No tienes compras registradas")).toBeInTheDocument();
  await fillMinimalPurchase(dialog, user);
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  expect(
    await screen.findByRole("cell", { name: "FAC-100" }),
  ).toBeInTheDocument();
});

it("si la lista no carga, lo dice en vez de mostrarse vacía", async () => {
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () =>
      HttpResponse.json(
        { error: "internal_error", message: "Error interno del servidor" },
        { status: 500 },
      ),
    ),
  );

  renderPage();

  expect(
    await screen.findByText("No pudimos cargar tus compras. Intenta de nuevo."),
  ).toBeInTheDocument();
  expect(
    screen.queryByText("No tienes compras registradas"),
  ).not.toBeInTheDocument();
});

// ---------- Ver el detalle de una compra (historia 8i) ----------

const COMPRA_DETALLE = {
  ...COMPRA,
  notas: "Llegó una caja golpeada",
  subtotal: "150000.00",
  impuestos_total: "28500.00",
  total: "178500.00",
  lineas: [
    {
      id: 1,
      item_id: 1,
      descripcion: "Harina",
      cantidad: "50.0000",
      unidad: "kg",
      costo_unitario: "3000.00",
      total_linea: "150000.00",
    },
  ],
};

// La lista con una sola compra
function renderList(compra: object) {
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([compra])),
  );
  renderPage();
}

async function openDetail(
  compra: object,
  user: ReturnType<typeof userEvent.setup>,
) {
  renderList(compra);
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  return screen.findByRole("dialog", {
    name: `Compra ${(compra as { numero_documento: string }).numero_documento}`,
  });
}

it("al pulsar Ver muestra el número de factura, el proveedor, la fecha, la condición y las notas", async () => {
  const user = userEvent.setup();

  const dialog = await openDetail(COMPRA_DETALLE, user);

  expect(within(dialog).getByText("Compra FAC-100")).toBeInTheDocument();
  expect(
    within(dialog).getByText("Proveedor: Distribuidora Uno"),
  ).toBeInTheDocument();
  expect(within(dialog).getByText("Fecha: 2026-12-14")).toBeInTheDocument();
  expect(within(dialog).getByText("Condición: Contado")).toBeInTheDocument();
  expect(
    within(dialog).getByText("Notas: Llegó una caja golpeada"),
  ).toBeInTheDocument();
});

it("el vencimiento sale solo si la compra es a crédito", async () => {
  const user = userEvent.setup();

  const dialog = await openDetail(
    {
      ...COMPRA_DETALLE,
      condicion: "credito",
      fecha_vencimiento: "2027-01-13",
    },
    user,
  );

  expect(
    within(dialog).getByText("Vencimiento: 2027-01-13"),
  ).toBeInTheDocument();
});

it("una compra de contado no muestra vencimiento", async () => {
  const user = userEvent.setup();

  const dialog = await openDetail(COMPRA_DETALLE, user);

  expect(within(dialog).queryByText(/Vencimiento/)).not.toBeInTheDocument();
});

it("muestra cada ítem con nombre, cantidad y unidad, costo unitario y total, y el subtotal, el impuesto y el total", async () => {
  const user = userEvent.setup();

  const dialog = await openDetail(COMPRA_DETALLE, user);

  const filas = within(dialog).getAllByRole("row");
  // La primera fila es el encabezado de la tabla de ítems
  expect(
    within(filas[1])
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual(["Harina", "50 kg", "3.000 COP", "150.000 COP"]);
  expect(within(dialog).getByText("Subtotal: 150.000 COP")).toBeInTheDocument();
  expect(within(dialog).getByText("Impuesto: 28.500 COP")).toBeInTheDocument();
  expect(within(dialog).getByText("Total: 178.500 COP")).toBeInTheDocument();
});

it("una línea en presentaciones dice cuántas fueron: 12 presentaciones", async () => {
  const user = userEvent.setup();
  const linea = COMPRA_DETALLE.lineas[0];

  const dialog = await openDetail(
    {
      ...COMPRA_DETALLE,
      lineas: [
        {
          ...linea,
          id: 1,
          descripcion: "Shampoo 250 ml",
          cantidad: "12.0000",
          unidad: "presentacion",
        },
        {
          ...linea,
          id: 2,
          descripcion: "Acondicionador 250 ml",
          cantidad: "1.0000",
          unidad: "presentacion",
        },
      ],
    },
    user,
  );

  expect(
    within(dialog).getByRole("cell", { name: "12 presentaciones" }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("cell", { name: "1 presentación" }),
  ).toBeInTheDocument();
});

it("si la compra no tiene notas, el detalle no muestra la línea de notas", async () => {
  const user = userEvent.setup();

  const dialog = await openDetail({ ...COMPRA_DETALLE, notas: "" }, user);

  expect(within(dialog).queryByText(/Notas/)).not.toBeInTheDocument();
});

// ---------- Cancelar una compra (historia 8k) ----------

it("la lista muestra el estado de cada compra: Activa o Cancelada", async () => {
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () =>
      HttpResponse.json([
        COMPRA,
        { ...COMPRA, id: 2, numero_documento: "FAC-2", estado: "anulado" },
      ]),
    ),
  );

  renderPage();

  expect(
    await screen.findByRole("cell", { name: "Activa" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "Cancelada" })).toBeInTheDocument();
});

it("el detalle muestra el estado de la compra", async () => {
  const user = userEvent.setup();

  const dialog = await openDetail(
    { ...COMPRA_DETALLE, estado: "anulado" },
    user,
  );

  expect(within(dialog).getByText("Cancelada")).toBeInTheDocument();
});

it("cancela una compra desde su fila tras confirmar y queda Cancelada", async () => {
  let compra = { ...COMPRA_DETALLE };
  let canceladaId: string | readonly string[] | undefined;
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([compra])),
    http.post(`${PURCHASE_INVOICES_URL}/:id/cancel`, ({ params }) => {
      canceladaId = params.id;
      compra = { ...compra, estado: "anulado" };
      return HttpResponse.json(compra);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Cancelar" }));
  const confirmDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(confirmDialog).getByRole("button", { name: "Cancelar compra" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(canceladaId).toBe("1");
  expect(
    await screen.findByRole("cell", { name: "Cancelada" }),
  ).toBeInTheDocument();
});

it("no cancela la compra si cierro la confirmación sin confirmar", async () => {
  let cancelo = false;
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([COMPRA_DETALLE])),
    http.post(`${PURCHASE_INVOICES_URL}/:id/cancel`, () => {
      cancelo = true;
      return HttpResponse.json({ ...COMPRA_DETALLE, estado: "anulado" });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Cancelar" }));
  const confirmDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(confirmDialog).getByRole("button", { name: "Cancelar" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(cancelo).toBe(false);
  expect(screen.getByRole("cell", { name: "Activa" })).toBeInTheDocument();
});

it("cada fila muestra solo las acciones que aplican: una activa Ver, Editar y Cancelar; una cancelada Ver y Eliminar", async () => {
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () =>
      HttpResponse.json([
        COMPRA_DETALLE,
        { ...COMPRA_DETALLE, id: 2, numero_documento: "FAC-200", estado: "anulado" },
      ]),
    ),
  );

  renderPage();

  const filas = await screen.findAllByRole("row");
  const botones = (fila: HTMLElement) =>
    within(fila)
      .getAllByRole("button")
      .map((boton) => boton.textContent);
  expect(botones(filas[1])).toEqual(["Ver", "Editar", "Cancelar"]);
  // Una cancelada no se edita ni se cancela otra vez; una activa no se elimina sin cancelarla
  expect(botones(filas[2])).toEqual(["Ver", "Eliminar"]);
});

it.each([
  ["activa", "emitido"],
  ["cancelada", "anulado"],
])("el detalle de una compra %s solo muestra: no tiene botones de acción", async (_, estado) => {
  const user = userEvent.setup();

  const dialog = await openDetail({ ...COMPRA_DETALLE, estado }, user);

  expect(within(dialog).queryAllByRole("button")).toEqual([]);
});

it("muestra el error del backend en la confirmación si no se puede cancelar", async () => {
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([COMPRA_DETALLE])),
    http.post(`${PURCHASE_INVOICES_URL}/:id/cancel`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message:
            "No se puede cancelar la compra: ya se usaron existencias de Harina",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Cancelar" }));
  const confirmDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(confirmDialog).getByRole("button", { name: "Cancelar compra" }),
  );

  expect(
    await within(confirmDialog).findByText(
      "No se puede cancelar la compra: ya se usaron existencias de Harina",
    ),
  ).toBeInTheDocument();
});

// ---------- Filtrar las compras (historia 8j) ----------

const PROVEEDOR_INACTIVO = {
  ...PROVEEDOR,
  id: 2,
  nombre: "Distribuidora Dos",
  documento: "900654321",
  activo: false,
};

const CLIENTE = {
  ...PROVEEDOR,
  id: 3,
  tipo: "cliente",
  nombre: "Cliente Tres",
  documento: "1020304050",
};

type CompraOpciones = {
  terceroId?: number;
  fecha?: string;
  condicion?: "contado" | "credito";
  estado?: "emitido" | "anulado";
};

// Una compra de la lista; el número FAC-<id> es lo que se busca en la tabla
function compra(id: number, opciones: CompraOpciones = {}) {
  const {
    terceroId = 1,
    fecha = "2026-12-14",
    condicion = "contado",
    estado = "emitido",
  } = opciones;
  return {
    ...COMPRA,
    id,
    numero_documento: `FAC-${id}`,
    tercero_id: terceroId,
    proveedor_nombre:
      terceroId === 1 ? "Distribuidora Uno" : "Distribuidora Dos",
    fecha,
    condicion,
    estado,
  };
}

function mockLista(compras: unknown[]) {
  mockBase();
  server.use(
    thirdPartiesHandler([PROVEEDOR, PROVEEDOR_INACTIVO, CLIENTE]),
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json(compras)),
  );
}

it("filtra las compras por proveedor, y el filtro ofrece proveedores activos e inactivos", async () => {
  mockLista([compra(1), compra(2, { terceroId: 2 }), compra(3)]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("FAC-1");
  // El filtro le pide al backend los proveedores sin «solo activos» (historia 2s): los clientes
  // no salen, el inactivo sí
  await user.click(screen.getByRole("combobox", { name: "Filtrar por proveedor" }));
  await within(screen.getByRole("listbox")).findByRole("option", { name: "Distribuidora Dos" });
  expect(listedItems()).toEqual(["Distribuidora Uno", "Distribuidora Dos"]);
  await chooseThirdParty(user, document.body, "Filtrar por proveedor", "Distribuidora Dos");

  expect(screen.getByText("FAC-2")).toBeInTheDocument();
  expect(screen.queryByText("FAC-1")).not.toBeInTheDocument();
  expect(screen.queryByText("FAC-3")).not.toBeInTheDocument();
});

it("filtra por condición: solo contado o solo crédito", async () => {
  mockLista([
    compra(1, { condicion: "contado" }),
    compra(2, { condicion: "credito" }),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("FAC-1");
  const filtro = screen.getByLabelText("Filtrar por condición");
  await user.selectOptions(filtro, "Crédito");

  expect(screen.getByText("FAC-2")).toBeInTheDocument();
  expect(screen.queryByText("FAC-1")).not.toBeInTheDocument();

  await user.selectOptions(filtro, "Contado");

  expect(screen.getByText("FAC-1")).toBeInTheDocument();
  expect(screen.queryByText("FAC-2")).not.toBeInTheDocument();
});

it("filtra por estado: solo activas o solo canceladas", async () => {
  mockLista([
    compra(1, { estado: "emitido" }),
    compra(2, { estado: "anulado" }),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("FAC-1");
  const filtro = screen.getByLabelText("Filtrar por estado");
  expect(
    within(filtro)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["Todas", "Activas", "Canceladas"]);
  await user.selectOptions(filtro, "Canceladas");

  expect(screen.getByText("FAC-2")).toBeInTheDocument();
  expect(screen.queryByText("FAC-1")).not.toBeInTheDocument();

  await user.selectOptions(filtro, "Activas");

  expect(screen.getByText("FAC-1")).toBeInTheDocument();
  expect(screen.queryByText("FAC-2")).not.toBeInTheDocument();
});

it("combina proveedor, condición y estado", async () => {
  mockLista([
    compra(1, { terceroId: 1, condicion: "credito", estado: "emitido" }),
    compra(2, { terceroId: 2, condicion: "credito", estado: "emitido" }),
    compra(3, { terceroId: 1, condicion: "contado", estado: "emitido" }),
    compra(4, { terceroId: 1, condicion: "credito", estado: "anulado" }),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("FAC-1");
  await chooseThirdParty(user, document.body, "Filtrar por proveedor", "Distribuidora Uno");
  await user.selectOptions(
    screen.getByLabelText("Filtrar por condición"),
    "Crédito",
  );
  await user.selectOptions(
    screen.getByLabelText("Filtrar por estado"),
    "Activas",
  );

  // Solo la 1 cumple las tres cosas: la 2 es de otro proveedor, la 3 de contado, la 4 cancelada
  expect(screen.getByText("FAC-1")).toBeInTheDocument();
  expect(screen.queryByText("FAC-2")).not.toBeInTheDocument();
  expect(screen.queryByText("FAC-3")).not.toBeInTheDocument();
  expect(screen.queryByText("FAC-4")).not.toBeInTheDocument();
});

it("filtra por fecha con desde y hasta inclusivos", async () => {
  mockLista([
    compra(1, { fecha: "2026-11-01" }),
    compra(2, { fecha: "2026-11-05" }),
    compra(3, { fecha: "2026-11-10" }),
    compra(4, { fecha: "2026-11-15" }),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("FAC-1");
  await user.type(screen.getByLabelText("Fecha desde"), "2026-11-05");
  await user.type(screen.getByLabelText("Fecha hasta"), "2026-11-10");

  // Los extremos (05 y 10) entran; el 01 y el 15 no
  expect(screen.getByText("FAC-2")).toBeInTheDocument();
  expect(screen.getByText("FAC-3")).toBeInTheDocument();
  expect(screen.queryByText("FAC-1")).not.toBeInTheDocument();
  expect(screen.queryByText("FAC-4")).not.toBeInTheDocument();
});

it("con solo Fecha desde o solo Fecha hasta, el período queda abierto por el otro lado", async () => {
  mockLista([
    compra(1, { fecha: "2026-11-01" }),
    compra(2, { fecha: "2026-11-10" }),
    compra(3, { fecha: "2026-11-20" }),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("FAC-1");
  await user.type(screen.getByLabelText("Fecha desde"), "2026-11-10");

  expect(screen.getByText("FAC-2")).toBeInTheDocument();
  expect(screen.getByText("FAC-3")).toBeInTheDocument();
  expect(screen.queryByText("FAC-1")).not.toBeInTheDocument();

  await user.clear(screen.getByLabelText("Fecha desde"));
  await user.type(screen.getByLabelText("Fecha hasta"), "2026-11-10");

  expect(screen.getByText("FAC-1")).toBeInTheDocument();
  expect(screen.getByText("FAC-2")).toBeInTheDocument();
  expect(screen.queryByText("FAC-3")).not.toBeInTheDocument();
});

it("al cambiar un filtro vuelve a la primera página y pagina sobre el resultado filtrado", async () => {
  // 23 compras: las impares de Distribuidora Uno (12) y las pares de Distribuidora Dos (11)
  mockLista(
    Array.from({ length: 23 }, (_, index) =>
      compra(index + 1, { terceroId: index % 2 === 0 ? 1 : 2 }),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("FAC-1");
  await user.click(screen.getByRole("button", { name: /página siguiente/i }));
  await screen.findByText("Mostrando 11–20 de 23");
  await chooseThirdParty(user, document.body, "Filtrar por proveedor", "Distribuidora Dos");

  // Son 11 compras de Distribuidora Dos: de nuevo la página 1, con 10 de esas 11
  expect(await screen.findByText("Mostrando 1–10 de 11")).toBeInTheDocument();
  expect(screen.getByText("FAC-2")).toBeInTheDocument();
});

it("avisa «Ninguna compra coincide con el filtro» y Limpiar filtros restablece todos los filtros", async () => {
  mockLista([compra(1, { fecha: "2026-11-01", condicion: "credito" })]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("FAC-1");
  await chooseThirdParty(user, document.body, "Filtrar por proveedor", "Distribuidora Uno");
  await user.selectOptions(
    screen.getByLabelText("Filtrar por condición"),
    "Crédito",
  );
  await user.selectOptions(
    screen.getByLabelText("Filtrar por estado"),
    "Canceladas",
  );
  await user.type(screen.getByLabelText("Fecha desde"), "2026-10-01");
  await user.type(screen.getByLabelText("Fecha hasta"), "2026-10-31");

  expect(
    screen.getByText("Ninguna compra coincide con el filtro"),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));

  expect(screen.getByText("FAC-1")).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Filtrar por proveedor" })).toHaveValue("");
  expect(screen.getByLabelText("Filtrar por condición")).toHaveValue("todas");
  expect(screen.getByLabelText("Filtrar por estado")).toHaveValue("todas");
  expect(screen.getByLabelText("Fecha desde")).toHaveValue("");
  expect(screen.getByLabelText("Fecha hasta")).toHaveValue("");
  expect(
    screen.queryByRole("button", { name: "Limpiar filtros" }),
  ).not.toBeInTheDocument();
});

it("sin compras no se muestran los filtros, solo «No tienes compras registradas»", async () => {
  mockLista([]);

  renderPage();

  expect(
    await screen.findByText("No tienes compras registradas"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("combobox", { name: "Filtrar por proveedor" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Fecha desde")).not.toBeInTheDocument();
});

// ---------- Agregar a la compra por código de barras (historia 8f) ----------

const ACEITE = {
  ...HARINA,
  id: 2,
  codigo: "P0002",
  codigo_fabricante: "7702004003508",
  nombre: "Aceite",
  unidad: "ml",
  contenido: "1000.0000",
  presentacion: "",
};

const VINAGRE_INACTIVO = {
  ...HARINA,
  id: 3,
  codigo: "P0003",
  codigo_fabricante: "7700000000001",
  nombre: "Vinagre",
  activo: false,
};

async function openDialogWithBarcodes(
  user: ReturnType<typeof userEvent.setup>,
) {
  mockBase();
  server.use(
    itemsHandler([HARINA, ACEITE, VINAGRE_INACTIVO]),
  );
  return openDialog(user);
}

// El lector escribe el código y manda Enter, igual que esto
async function scan(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  codigo: string,
) {
  await user.type(
    within(dialog).getByLabelText("Código de barras"),
    `${codigo}{Enter}`,
  );
}

// Escanea, escribe la cantidad, Enter, el costo, Enter: agrega la línea sin tocar el mouse
async function scanAndAdd(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  codigo: string,
  cantidad: string,
  costo: string,
) {
  await scan(dialog, user, codigo);
  await user.keyboard(`${cantidad}{Enter}`);
  await user.keyboard(`${costo}{Enter}`);
}

it("al escanear un código del fabricante, el producto queda elegido en cómo se compra y el cursor en Cantidad, sin agregar nada ni enviar la compra", async () => {
  let posted = false;
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);
  server.use(
    http.post(PURCHASE_INVOICES_URL, () => {
      posted = true;
      return HttpResponse.json(COMPRA, { status: 201 });
    }),
  );

  await scan(dialog, user, "7702004003508");

  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue("Aceite");
  expect(within(dialog).getByLabelText("Cantidad (presentaciones)")).toHaveFocus();
  expect(within(dialog).queryByRole("table")).not.toBeInTheDocument();
  expect(posted).toBe(false);
});

it("el Enter de Cantidad pasa el cursor a Costo unitario", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scan(dialog, user, "7702004003508");
  await user.keyboard("2{Enter}");

  expect(within(dialog).getByLabelText(/^Costo/)).toHaveFocus();
  expect(within(dialog).queryByRole("table")).not.toBeInTheDocument();
});

it("el Enter de Costo unitario agrega la línea, la deja vacía y devuelve el cursor a Código de barras", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scanAndAdd(dialog, user, "7702004003508", "2", "5000");

  const filas = within(dialog).getAllByRole("row");
  // El encabezado y una línea: Aceite, 2 ml a $5.000 = $10.000
  expect(filas).toHaveLength(2);
  expect(within(filas[1]).getByText("Aceite")).toBeInTheDocument();
  expect(within(filas[1]).getByText("10.000 COP")).toBeInTheDocument();
  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveValue("");
  expect(within(dialog).getByLabelText(/^Cantidad/)).toHaveValue("");
  expect(within(dialog).getByLabelText(/^Costo/)).toHaveValue("");
  expect(within(dialog).getByLabelText("Código de barras")).toHaveFocus();
});

it("el Enter de Costo unitario no agrega si falta la cantidad o el costo", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  // Sin cantidad
  await scan(dialog, user, "7702004003508");
  await user.click(within(dialog).getByLabelText(/^Costo/));
  await user.keyboard("5000{Enter}");
  expect(within(dialog).queryByRole("table")).not.toBeInTheDocument();

  // Sin costo
  await user.clear(within(dialog).getByLabelText(/^Costo/));
  await user.type(within(dialog).getByLabelText(/^Cantidad/), "2");
  await user.click(within(dialog).getByLabelText(/^Costo/));
  await user.keyboard("{Enter}");
  expect(within(dialog).queryByRole("table")).not.toBeInTheDocument();
});

it("un código que no existe muestra el aviso, no elige nada y vacía el campo", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scan(dialog, user, "1234567890123");

  expect(
    within(dialog).getByText(
      "No hay ningún producto activo con el código de barras 1234567890123",
    ),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveValue("");
  expect(within(dialog).getByLabelText("Código de barras")).toHaveValue("");
});

it("un código de Caleb (P0002) no encuentra el producto", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scan(dialog, user, "P0002");

  expect(
    within(dialog).getByText(
      "No hay ningún producto activo con el código de barras P0002",
    ),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveValue("");
});

it("el código de un producto inactivo no lo encuentra", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scan(dialog, user, "7700000000001");

  expect(
    within(dialog).getByText(
      "No hay ningún producto activo con el código de barras 7700000000001",
    ),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveValue("");
});

it("escanear un producto que ya está en el carrito pregunta con las cantidades de todas sus líneas", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scanAndAdd(dialog, user, "7702004003508", "2", "5000");
  // Una segunda línea del mismo producto, elegida a mano
  await chooseItem(dialog, user, "Aceite");
  await user.type(within(dialog).getByLabelText(/^Cantidad/), "12");
  await user.type(within(dialog).getByLabelText(/^Costo/), "9000");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await scan(dialog, user, "7702004003508");

  expect(
    within(dialog).getByText(
      "Aceite ya está en el carrito con 2 presentaciones y 12 presentaciones. ¿Quieres agregarlo otra vez?",
    ),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("button", { name: "Sí" }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("button", { name: "No" }),
  ).toBeInTheDocument();
  // Mientras pregunta, no lo elige
  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveValue("");
});

it("con Sí queda elegido, el cursor en Cantidad y se agrega como línea nueva", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scanAndAdd(dialog, user, "7702004003508", "2", "5000");
  await scan(dialog, user, "7702004003508");
  await user.click(within(dialog).getByRole("button", { name: "Sí" }));

  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue("Aceite");
  expect(within(dialog).getByLabelText(/^Cantidad/)).toHaveFocus();
  expect(
    within(dialog).queryByText(/ya está en el carrito/),
  ).not.toBeInTheDocument();

  await user.keyboard("3{Enter}");
  await user.keyboard("4000{Enter}");

  // El encabezado y dos líneas de Aceite: no se sumó a la primera
  expect(within(dialog).getAllByRole("row")).toHaveLength(3);
  expect(within(dialog).getAllByRole("cell", { name: "Aceite" })).toHaveLength(
    2,
  );
});

it("con No no se elige nada y el cursor vuelve a Código de barras", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scanAndAdd(dialog, user, "7702004003508", "2", "5000");
  await scan(dialog, user, "7702004003508");
  await user.click(within(dialog).getByRole("button", { name: "No" }));

  expect(
    within(dialog).queryByText(/ya está en el carrito/),
  ).not.toBeInTheDocument();
  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveValue("");
  expect(within(dialog).getByLabelText("Código de barras")).toHaveFocus();
  expect(within(dialog).getAllByRole("row")).toHaveLength(2);
});

// ---------- Correcciones del code review (8f) ----------

it("escanear otro producto cierra la pregunta de repetido anterior", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scanAndAdd(dialog, user, "7702004003508", "2", "5000");
  await scan(dialog, user, "7702004003508");
  expect(within(dialog).getByText(/ya está en el carrito/)).toBeInTheDocument();
  // Un código que no existe también cierra la pregunta
  await scan(dialog, user, "1234567890123");

  expect(
    within(dialog).queryByText(/ya está en el carrito/),
  ).not.toBeInTheDocument();
  expect(
    within(dialog).queryByRole("button", { name: "Sí" }),
  ).not.toBeInTheDocument();
});

it("escanear deja la línea vacía: no arrastra la cantidad ni el costo de una línea a medio escribir", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await chooseItem(dialog, user, "Harina");
  await user.type(within(dialog).getByLabelText(/^Cantidad/), "5");
  await user.type(within(dialog).getByLabelText(/^Costo/), "78000");
  await scan(dialog, user, "7702004003508");

  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue("Aceite");
  expect(within(dialog).getByLabelText(/^Cantidad/)).toHaveValue("");
  expect(within(dialog).getByLabelText(/^Costo/)).toHaveValue("");
});

it("el aviso de código no encontrado se quita al elegir el producto en el desplegable", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  await scan(dialog, user, "1234567890123");
  await chooseItem(dialog, user, "Harina");

  expect(
    within(dialog).queryByText(/No hay ningún producto activo/),
  ).not.toBeInTheDocument();
});

it("la tabla del carrito muestra la cantidad con su unidad: 2 presentaciones y 25 kg", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);

  // Aceite se compra por empaque; Harina, por kilo
  await scanAndAdd(dialog, user, "7702004003508", "2", "5000");
  await chooseItem(dialog, user, "Harina");
  await user.type(within(dialog).getByLabelText(/^Cantidad/), "25");
  await user.type(within(dialog).getByLabelText(/^Costo/), "3000");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));

  expect(
    within(dialog).getByRole("cell", { name: "2 presentaciones" }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("cell", { name: "25 kg" }),
  ).toBeInTheDocument();
});

// ---------- Crear un producto o un insumo desde la compra (historia 8g) ----------

const TAXES_URL = "/api/v1/taxes";
const SIN_IMPUESTO = {
  id: 1,
  nombre: "Sin impuesto",
  porcentaje: "0.00",
  activo: true,
};
// Un código que ningún producto tiene
const CODIGO_NUEVO = "7709999999999";

async function openDialogForNewItems(user: ReturnType<typeof userEvent.setup>) {
  server.use(http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])));
  return openDialogWithBarcodes(user);
}

// Llena el formulario de Productos e Insumos y lo guarda. Con `empaque`, se compra por empaque
// y `contenido` es cuánto trae cada uno; sin él, por la medida `unidad`. Lo de hoy y el costo
// arman la línea de la compra (decisiones del 2026-12-17); sin ellos se dejan vacíos.
async function fillNewItemForm(
  user: ReturnType<typeof userEvent.setup>,
  form: HTMLElement,
  {
    nombre,
    empaque,
    unidad,
    contenido,
    cantidad,
    costo,
  }: {
    nombre: string;
    empaque?: string;
    unidad: string;
    contenido?: string;
    cantidad?: string;
    costo?: string;
  },
) {
  await user.type(within(form).getByLabelText("Nombre"), nombre);
  if (empaque) {
    await user.selectOptions(
      within(form).getByLabelText("¿Cómo lo compras?"),
      "empaque",
    );
    await user.type(within(form).getByLabelText("Nombre del empaque"), empaque);
    await user.selectOptions(within(form).getByLabelText("Unidad del empaque"), unidad);
    await user.type(within(form).getByLabelText(/cuánto trae/i), contenido ?? "");
  } else {
    await user.selectOptions(within(form).getByLabelText("¿Cómo lo compras?"), unidad);
  }
  if (costo) {
    await user.type(within(form).getByLabelText(/cuánto te cuesta/i), costo);
  }
  await user.type(within(form).getByLabelText(/precio de venta/i), "25000");
  if (cantidad) {
    await user.type(within(form).getByLabelText(/cuánto tienes hoy/i), cantidad);
  }
  await user.click(within(form).getByRole("button", { name: "Guardar" }));
}

// Escanea un código que no existe y abre «Crear nuevo producto» desde el aviso
async function scanUnknownAndOpenNewProduct(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  await scan(dialog, user, CODIGO_NUEVO);
  const aviso = within(dialog).getByRole("group", {
    name: "Código no encontrado",
  });
  await user.click(
    within(aviso).getByRole("button", { name: "Crear nuevo producto" }),
  );
  return screen.findByRole("dialog", { name: "Crear nuevo producto" });
}

// Shampoo en frascos de 250 ml: 12 frascos a $19.000 → «12 presentaciones a $19.000»
async function scanUnknownAndCreateProduct(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  const form = await scanUnknownAndOpenNewProduct(dialog, user);
  await fillNewItemForm(user, form, {
    nombre: "Shampoo",
    empaque: "frasco",
    unidad: "ml",
    contenido: "250",
    cantidad: "12",
    costo: "19000",
  });
}

async function chooseSupplierAndCondition(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  await chooseThirdParty(user, dialog, "Proveedor", "Distribuidora Uno");
  await user.selectOptions(
    within(dialog).getByLabelText("Condición"),
    "contado",
  );
}

function capturePurchase() {
  const captured: { body: Record<string, unknown> } = { body: {} };
  server.use(
    http.post(PURCHASE_INVOICES_URL, async ({ request }) => {
      captured.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(COMPRA, { status: 201 });
    }),
  );
  return captured;
}

it("en la compra, el formulario del producto nuevo tiene el código puesto, lo de hoy y el costo, y no la imagen", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogForNewItems(user);

  const form = await scanUnknownAndOpenNewProduct(dialog, user);

  expect(
    within(form).getByLabelText("Código de barras del fabricante"),
  ).toHaveValue(CODIGO_NUEVO);
  expect(within(form).getByLabelText(/cuánto tienes hoy/i)).toBeInTheDocument();
  expect(within(form).getByLabelText(/cuánto te cuesta/i)).toBeInTheDocument();
  expect(within(form).queryByText("Imagen")).not.toBeInTheDocument();
});

it("al guardar, el ítem entra al carrito como 12 presentaciones a su costo y el cursor vuelve a Código de barras", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogForNewItems(user);

  await scanUnknownAndCreateProduct(dialog, user);

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Crear nuevo producto" }),
    ).not.toBeInTheDocument(),
  );
  expect(
    within(dialog).getByRole("cell", { name: "Shampoo" }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("cell", { name: "12 presentaciones" }),
  ).toBeInTheDocument();
  expect(within(dialog).getByLabelText("Código de barras")).toHaveFocus();
  // La línea queda vacía para el siguiente escaneo
  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveValue("");
  expect(
    within(dialog).queryByText(/No hay ningún producto activo/),
  ).not.toBeInTheDocument();
});

it("Guardar no agrega la línea si falta lo de hoy o el costo", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogForNewItems(user);

  const form = await scanUnknownAndOpenNewProduct(dialog, user);
  await fillNewItemForm(user, form, {
    nombre: "Shampoo",
    empaque: "frasco",
    unidad: "ml",
    contenido: "250",
    cantidad: "12",
  });

  expect(
    await within(form).findByText(
      "En la compra, lo que tienes hoy y el costo deben ser mayores que 0",
    ),
  ).toBeInTheDocument();
  expect(within(dialog).queryByRole("table")).not.toBeInTheDocument();
});

it("un ítem nuevo por medida entra al carrito en su unidad, no en presentaciones", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogForNewItems(user);

  const form = await scanUnknownAndOpenNewProduct(dialog, user);
  await fillNewItemForm(user, form, {
    nombre: "Tela antifluido",
    unidad: "m",
    cantidad: "30",
    costo: "9000",
  });

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Crear nuevo producto" }),
    ).not.toBeInTheDocument(),
  );
  expect(within(dialog).getByRole("cell", { name: "30 m" })).toBeInTheDocument();
});

it("«Crear nuevo insumo», al lado de Producto o insumo, abre el formulario vacío y el insumo va marcado como insumo", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogForNewItems(user);
  const captured = capturePurchase();
  await chooseSupplierAndCondition(dialog, user);

  await user.click(
    within(dialog).getByRole("button", { name: "Crear nuevo insumo" }),
  );
  const form = await screen.findByRole("dialog", {
    name: "Crear nuevo insumo",
  });
  expect(
    within(form).getByLabelText("Código de barras del fabricante"),
  ).toHaveValue("");
  await user.click(within(form).getByText("No trae código de barras"));
  await fillNewItemForm(user, form, {
    nombre: "Azúcar",
    unidad: "kg",
    cantidad: "5",
    costo: "4000",
  });
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  await waitFor(() =>
    expect(captured.body.items_nuevos).toEqual([
      expect.objectContaining({
        nombre: "Azúcar",
        se_vende: false,
        es_insumo: true,
        codigo_fabricante: "",
        sin_codigo_fabricante: true,
        unidad: "kg",
        contenido: "1",
        presentacion: "",
      }),
    ]),
  );
  // Por medida, la línea va en su unidad
  expect(captured.body.lineas).toEqual([
    { item_nuevo: 0, cantidad: "5", unidad: "kg", costo_unitario: "4000" },
  ]);
});

it("registrar la compra envía el producto nuevo y la compra en la misma petición", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogForNewItems(user);
  const captured = capturePurchase();
  await chooseSupplierAndCondition(dialog, user);

  await scanUnknownAndCreateProduct(dialog, user);
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  await waitFor(() =>
    expect(captured.body).toEqual({
      tercero_id: 1,
      numero_documento: "",
      condicion: "contado",
      notas: "",
      impuestos_total: "0",
      items_nuevos: [
        {
          nombre: "Shampoo",
          impuesto_id: 1,
          unidad: "ml",
          presentacion: "frasco",
          contenido: "250",
          costo: "19000",
          // Se vende como se compra: por frasco (historia 3y)
          unidad_venta: "presentacion",
          precio_venta: "25000",
          se_vende: true,
          es_insumo: false,
          codigo_fabricante: CODIGO_NUEVO,
          sin_codigo_fabricante: false,
        },
      ],
      lineas: [
        {
          item_nuevo: 0,
          cantidad: "12",
          unidad: "presentacion",
          costo_unitario: "19000",
        },
      ],
    }),
  );
});

it("escanear el código de un ítem nuevo que ya está en el carrito pregunta; con Sí van dos líneas y un solo ítem nuevo", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogForNewItems(user);
  const captured = capturePurchase();
  await chooseSupplierAndCondition(dialog, user);

  await scanUnknownAndCreateProduct(dialog, user);
  await scan(dialog, user, CODIGO_NUEVO);
  expect(
    within(dialog).getByText(
      "Shampoo ya está en el carrito con 12 presentaciones. ¿Quieres agregarlo otra vez?",
    ),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Sí" }));
  await user.keyboard("3{Enter}");
  await user.keyboard("4000{Enter}");
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );

  await waitFor(() =>
    expect(captured.body.lineas).toEqual([
      {
        item_nuevo: 0,
        cantidad: "12",
        unidad: "presentacion",
        costo_unitario: "19000",
      },
      {
        item_nuevo: 0,
        cantidad: "3",
        unidad: "presentacion",
        costo_unitario: "4000",
      },
    ]),
  );
  expect(captured.body.items_nuevos).toHaveLength(1);
});

it("después de registrar la compra, el producto nuevo aparece en la lista de productos", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogForNewItems(user);
  capturePurchase();
  await chooseSupplierAndCondition(dialog, user);
  await scanUnknownAndCreateProduct(dialog, user);
  // Ya guardado, el backend lo devuelve en la lista de productos con su id y su código P
  server.use(
    itemsHandler([
        HARINA,
        ACEITE,
        {
          ...ACEITE,
          id: 4,
          codigo: "P0004",
          codigo_fabricante: CODIGO_NUEVO,
          nombre: "Shampoo",
        },
      ]),
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar compra" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Registrar compra" }),
    ).not.toBeInTheDocument(),
  );

  const otra = await openAgain(user);
  await scan(otra, user, CODIGO_NUEVO);

  expect(within(otra).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue("Shampoo");
});

async function openAgain(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Registrar compra" }),
  );
  return screen.findByRole("dialog", { name: "Registrar compra" });
}

// ---------- Asignar el código del fabricante desde la compra (historia 8h) ----------

// Con la casilla «No trae código de barras» marcada
const AZUCAR = {
  ...HARINA,
  id: 5,
  codigo: "P0005",
  nombre: "Azúcar",
  sin_codigo_fabricante: true,
};
// Sin código, pero inactiva: no se ofrece
const SAL_INACTIVA = {
  ...HARINA,
  id: 6,
  codigo: "P0006",
  nombre: "Sal",
  activo: false,
};

async function openDialogToAssign(user: ReturnType<typeof userEvent.setup>) {
  mockBase();
  server.use(
    itemsHandler([HARINA, ACEITE, AZUCAR, SAL_INACTIVA]),
  );
  return openDialog(user);
}

// Escanea un código que no existe y abre «Asignar a un producto que ya tengo»
async function scanUnknownAndOpenAssign(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  await scan(dialog, user, CODIGO_NUEVO);
  const aviso = within(dialog).getByRole("group", {
    name: "Código no encontrado",
  });
  await user.click(
    within(aviso).getByRole("button", {
      name: "Asignar a un producto que ya tengo",
    }),
  );
  return screen.findByRole("dialog", {
    name: `Asignar el código ${CODIGO_NUEVO}`,
  });
}

it("«Asignar a un producto que ya tengo» busca en el backend los activos sin código del fabricante, con su código de Caleb", async () => {
  const peticiones: URLSearchParams[] = [];
  const user = userEvent.setup();
  const dialog = await openDialogToAssign(user);
  server.use(
    itemsHandler([HARINA, ACEITE, AZUCAR, SAL_INACTIVA], (params) => peticiones.push(params)),
  );

  const asignar = await scanUnknownAndOpenAssign(dialog, user);
  await user.click(within(asignar).getByRole("combobox", { name: "Producto sin código" }));
  await within(screen.getByRole("listbox")).findByRole("option", { name: "Harina · P0001" });

  // Sin Aceite (ya tiene código) ni Sal (inactiva), y cada uno con su código de Caleb
  expect(listedItems()).toEqual(["Harina · P0001", "Azúcar · P0005"]);
  const delSelector = peticiones.find((params) => params.has("codigo_fabricante_vacio"));
  expect(delSelector?.get("codigo_fabricante_vacio")).toBe("true");
  expect(delSelector?.get("pantalla")).toBe("todos");
  expect(delSelector?.get("activo")).toBe("true");
});

it("al asignar, guarda el código y quita la casilla en su propia petición; el producto queda elegido en cómo se compra y el cursor en Cantidad", async () => {
  let body: Record<string, unknown> = {};
  let posted = false;
  const user = userEvent.setup();
  const dialog = await openDialogToAssign(user);
  server.use(
    http.patch(`${ITEMS_URL}/5`, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({
        ...AZUCAR,
        codigo_fabricante: CODIGO_NUEVO,
        sin_codigo_fabricante: false,
      });
    }),
    http.post(PURCHASE_INVOICES_URL, () => {
      posted = true;
      return HttpResponse.json(COMPRA, { status: 201 });
    }),
  );

  const asignar = await scanUnknownAndOpenAssign(dialog, user);
  await user.click(within(asignar).getByRole("combobox", { name: "Producto sin código" }));
  await clickItemOption(user, "Azúcar · P0005");
  await user.click(within(asignar).getByRole("button", { name: "Asignar" }));

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", {
        name: `Asignar el código ${CODIGO_NUEVO}`,
      }),
    ).not.toBeInTheDocument(),
  );
  expect(body).toEqual({
    codigo_fabricante: CODIGO_NUEVO,
    sin_codigo_fabricante: false,
  });
  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue("Azúcar");
  expect(within(dialog).getByLabelText("Cantidad (kg)")).toHaveFocus();
  expect(
    within(dialog).queryByText(/No hay ningún producto activo/),
  ).not.toBeInTheDocument();
  expect(posted).toBe(false);
});

it("después de asignar, escanear ese código encuentra el producto", async () => {
  let listaActualizada = false;
  const user = userEvent.setup();
  const dialog = await openDialogToAssign(user);
  const azucarConCodigo = {
    ...AZUCAR,
    codigo_fabricante: CODIGO_NUEVO,
    sin_codigo_fabricante: false,
  };
  server.use(
    http.patch(`${ITEMS_URL}/5`, () => {
      // Ya guardado, el backend devuelve el producto con su código en la lista
      server.use(
        itemsHandler([HARINA, ACEITE, azucarConCodigo], () => {
          listaActualizada = true;
        }),
      );
      return HttpResponse.json(azucarConCodigo);
    }),
  );

  const asignar = await scanUnknownAndOpenAssign(dialog, user);
  await user.click(within(asignar).getByRole("combobox", { name: "Producto sin código" }));
  await clickItemOption(user, "Azúcar · P0005");
  await user.click(within(asignar).getByRole("button", { name: "Asignar" }));
  await waitFor(() => expect(listaActualizada).toBe(true));
  // Elige otro a mano y vuelve a escanear el código asignado
  await chooseItem(dialog, user, "Harina");
  await scan(dialog, user, CODIGO_NUEVO);

  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue("Azúcar");
});

it("si el backend rechaza la asignación, muestra el mensaje, la lista sigue abierta y no elige nada", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogToAssign(user);
  server.use(
    http.patch(`${ITEMS_URL}/5`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: `Ya hay otro producto con el codigo de barras del fabricante ${CODIGO_NUEVO}`,
        },
        { status: 422 },
      ),
    ),
  );

  const asignar = await scanUnknownAndOpenAssign(dialog, user);
  await user.click(within(asignar).getByRole("combobox", { name: "Producto sin código" }));
  await clickItemOption(user, "Azúcar · P0005");
  await user.click(within(asignar).getByRole("button", { name: "Asignar" }));

  expect(
    await within(asignar).findByText(
      `Ya hay otro producto con el codigo de barras del fabricante ${CODIGO_NUEVO}`,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("dialog", { name: `Asignar el código ${CODIGO_NUEVO}` }),
  ).toBeInTheDocument();
  // `hidden`: con «Asignar» abierta encima, Chakra oculta la ventana de la compra a los lectores
  // de pantalla, y getByRole no busca en lo oculto
  expect(
    within(dialog).getByRole("combobox", { name: "Producto o insumo", hidden: true }),
  ).toHaveValue("");
});

// Historia 8l: avisar de un producto parecido al crear uno desde la compra
it("al crear un producto nuevo desde la compra, escribir «Harina de trigo» muestra el aviso con «Harina · P0012»", async () => {
  mockBase();
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([{ ...HARINA, codigo: "P0012" }]),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.click(within(dialog).getByRole("button", { name: "Crear nuevo producto" }));
  const form = await screen.findByRole("dialog", { name: "Crear nuevo producto" });
  await user.type(within(form).getByLabelText("Nombre"), "Harina de trigo");

  expect(await within(form).findByText("Ya tienes con un nombre parecido:")).toBeInTheDocument();
  expect(within(form).getByText("Harina · P0012")).toBeInTheDocument();
});

// Historia 8m: buscar escribiendo en «Producto o insumo»
const HARINA_MAIZ = { ...HARINA, id: 40, codigo: "P0040", nombre: "Harina de maíz" };
const AZUCAR_8M = { ...HARINA, id: 41, codigo: "P0041", nombre: "Azúcar" };

async function openDialogToSearch(user: ReturnType<typeof userEvent.setup>) {
  mockBase();
  server.use(
    itemsHandler([HARINA, HARINA_MAIZ, AZUCAR_8M]),
  );
  return openDialog(user);
}

// Los nombres que muestra la lista de «Producto o insumo» abierta
function listedItems() {
  return within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.textContent);
}

it("escribir «harin» en «Producto o insumo» muestra solo «Harina» y «Harina de maíz»", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogToSearch(user);

  await typeInItemField(dialog, user, "harin");

  // La búsqueda sale cuando se deja de escribir (historia 3z)
  await waitFor(() => expect(listedItems()).toEqual(["Harina", "Harina de maíz"]));
});

it("escribir «azucar» en «Producto o insumo» muestra «Azúcar»", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogToSearch(user);

  await typeInItemField(dialog, user, "azucar");

  await waitFor(() => expect(listedItems()).toEqual(["Azúcar"]));
});

it("elegir con el mouse deja el producto en la línea («Cantidad (kg)», «Costo por kg») y pasa el cursor a «Cantidad»", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogToSearch(user);

  await typeInItemField(dialog, user, "harin");
  await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: "Harina" }));

  expect(
    within(dialog).getByRole("combobox", { name: "Producto o insumo" }),
  ).toHaveDisplayValue("Harina");
  expect(within(dialog).getByLabelText("Cantidad (kg)")).toHaveFocus();
  expect(within(dialog).getByLabelText("Costo por kg")).toBeInTheDocument();
});

it("elegir con las flechas y Enter deja el producto en la línea y pasa el cursor a «Cantidad»", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogToSearch(user);

  await typeInItemField(dialog, user, "harin");
  await user.keyboard("{ArrowDown}{Enter}");

  expect(
    within(dialog).getByRole("combobox", { name: "Producto o insumo" }),
  ).toHaveDisplayValue("Harina");
  expect(within(dialog).getByLabelText("Cantidad (kg)")).toHaveFocus();
});

it("al agregar la línea, «Producto o insumo» queda vacío", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogToSearch(user);

  await chooseItem(dialog, user, "Harina");
  await user.type(within(dialog).getByLabelText(/^Cantidad/), "50");
  await user.type(within(dialog).getByLabelText(/^Costo/), "3000");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));

  expect(within(dialog).getByRole("cell", { name: "Harina" })).toBeInTheDocument();
  expect(
    within(dialog).getByRole("combobox", { name: "Producto o insumo" }),
  ).toHaveValue("");
});

it("escribir «xyz» dice «No hay coincidencias» y no elige ninguno", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogToSearch(user);

  await typeInItemField(dialog, user, "xyz");

  // El selector compartido (historia 3aa) lo dice igual que el de terceros
  expect(
    await within(screen.getByRole("listbox")).findByText("No hay coincidencias"),
  ).toBeInTheDocument();
  expect(within(dialog).getByLabelText("Cantidad")).toBeInTheDocument();
});

// Historia 8d: editar el encabezado de una compra
const PROVEEDOR_TRES = { ...PROVEEDOR, id: 3, nombre: "Distribuidora Tres", documento: "900333333" };

it("«Editar» en la fila de una compra activa muestra el número sin dejar cambiarlo y el proveedor y las notas llenos, y al guardar la lista muestra lo nuevo", async () => {
  let compra = { ...COMPRA_DETALLE };
  let enviado: Record<string, unknown> = {};
  mockBase();
  server.use(
    thirdPartiesHandler([PROVEEDOR, PROVEEDOR_TRES]),
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([compra])),
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      compra = {
        ...compra,
        tercero_id: 3,
        proveedor_nombre: "Distribuidora Tres",
        notas: "Corregida",
      };
      return HttpResponse.json(compra);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  const form = await screen.findByRole("dialog", { name: "Editar compra FAC-100" });

  // El número se ve, pero no se edita: identifica la compra (decisión 7 del 2026-12-18)
  const numero = within(form).getByLabelText("Número de factura");
  expect(numero).toHaveValue("FAC-100");
  expect(numero).toHaveAttribute("readonly");
  expect(within(form).getByRole("combobox", { name: "Proveedor" })).toHaveDisplayValue(
    "Distribuidora Uno",
  );
  expect(within(form).getByLabelText("Notas")).toHaveValue("Llegó una caja golpeada");

  await chooseThirdParty(user, form, "Proveedor", "Distribuidora Tres");
  const notas = within(form).getByLabelText("Notas");
  await user.clear(notas);
  await user.type(notas, "Corregida");
  await user.click(within(form).getByRole("button", { name: "Guardar" }));

  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Editar compra FAC-100" })).not.toBeInTheDocument(),
  );
  expect(enviado).toEqual({
    tercero_id: 3,
    notas: "Corregida",
    // Las líneas y el impuesto van siempre (historia 8n); iguales, el backend no rehace nada
    impuestos_total: "28500",
    lineas: [{ item_id: 1, cantidad: "50", unidad: "kg", costo_unitario: "3000" }],
    // La condición también va siempre (historia 8o); a contado, sin vencimiento
    condicion: "contado",
  });
  // No se reabre el detalle: la lista muestra el proveedor nuevo
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(await screen.findByRole("cell", { name: "Distribuidora Tres" })).toBeInTheDocument();
});

it("si el backend rechaza el proveedor nuevo porque ya tiene ese número, se ve su mensaje, el formulario sigue abierto y la compra no cambia", async () => {
  mockBase();
  server.use(
    thirdPartiesHandler([PROVEEDOR, PROVEEDOR_TRES]),
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([COMPRA_DETALLE])),
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, () =>
      HttpResponse.json(
        { error: "business_error", message: "Ya registraste la factura FAC-100 de este proveedor" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  const form = await screen.findByRole("dialog", { name: "Editar compra FAC-100" });
  await chooseThirdParty(user, form, "Proveedor", "Distribuidora Tres");
  await user.click(within(form).getByRole("button", { name: "Guardar" }));

  expect(
    await within(form).findByText("Ya registraste la factura FAC-100 de este proveedor"),
  ).toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "Editar compra FAC-100" })).toBeInTheDocument();
});

it("al corregir una compra con proveedor inactivo sigue elegido y se guarda sin cambiarlo", async () => {
  const compra = { ...COMPRA_DETALLE, tercero_id: 2, proveedor_nombre: "Distribuidora Dos" };
  let enviado: Record<string, unknown> = {};
  mockBase();
  server.use(
    thirdPartiesHandler([PROVEEDOR, PROVEEDOR_INACTIVO]),
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([compra])),
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(compra);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  const form = await screen.findByRole("dialog", { name: "Editar compra FAC-100" });

  expect(within(form).getByRole("combobox", { name: "Proveedor" })).toHaveDisplayValue(
    "Distribuidora Dos",
  );
  await user.click(within(form).getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(enviado).toMatchObject({ tercero_id: 2 }));
});

// Historia 8n: corregir las líneas y el impuesto de una compra
async function openEditForm(
  compra: object,
  user: ReturnType<typeof userEvent.setup>,
) {
  renderList(compra);
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  return screen.findByRole("dialog", { name: "Editar compra FAC-100" });
}

it("al editar, corrige la cantidad, el costo y el impuesto y los envía al guardar", async () => {
  let enviado: Record<string, unknown> = {};
  const user = userEvent.setup();
  server.use(
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(COMPRA_DETALLE);
    }),
  );

  // 50 kg de harina a $3.000 y $28.500 de impuesto
  const form = await openEditForm(COMPRA_DETALLE, user);
  const cantidad = within(form).getByLabelText("Cantidad de Harina");
  const costo = within(form).getByLabelText("Costo de Harina");
  const impuesto = within(form).getByLabelText("Impuesto");
  expect(cantidad).toHaveValue("50");
  expect(costo).toHaveValue("3000");
  expect(impuesto).toHaveValue("28500");

  await user.clear(cantidad);
  await user.type(cantidad, "40");
  await user.clear(costo);
  await user.type(costo, "3200");
  await user.clear(impuesto);
  await user.type(impuesto, "20000");
  // 40 kg a $3.200 = $128.000, más $20.000 de impuesto
  expect(within(form).getByText("Total: 148.000 COP")).toBeInTheDocument();
  await user.click(within(form).getByRole("button", { name: "Guardar" }));

  await waitFor(() =>
    expect(enviado).toEqual({
      tercero_id: 1,
      notas: "Llegó una caja golpeada",
      impuestos_total: "20000",
      lineas: [{ item_id: 1, cantidad: "40", unidad: "kg", costo_unitario: "3200" }],
      condicion: "contado",
    }),
  );
});

it("al editar, quita una línea y agrega otra con el buscador por nombre", async () => {
  let enviado: Record<string, unknown> = {};
  mockBase();
  server.use(
    itemsHandler([HARINA, AZUCAR]),
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([COMPRA_DETALLE])),
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(COMPRA_DETALLE);
    }),
  );
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  const form = await screen.findByRole("dialog", { name: "Editar compra FAC-100" });

  // La harina no venía en la factura; el azúcar sí: 10 kg a $4.000
  await user.click(within(form).getByRole("button", { name: "Quitar Harina" }));
  expect(within(form).queryByLabelText("Cantidad de Harina")).not.toBeInTheDocument();
  await chooseItem(form, user, "Azúcar");
  await user.type(within(form).getByLabelText("Cantidad (kg)"), "10");
  await user.type(within(form).getByLabelText("Costo por kg"), "4000");
  await user.click(within(form).getByRole("button", { name: "Agregar" }));
  expect(within(form).getByLabelText("Cantidad de Azúcar")).toHaveValue("10");
  await user.click(within(form).getByRole("button", { name: "Guardar" }));

  await waitFor(() =>
    expect(enviado.lineas).toEqual([
      { item_id: 5, cantidad: "10", unidad: "kg", costo_unitario: "4000" },
    ]),
  );
});

it("al editar, si el backend rechaza la corrección porque ya se usaron existencias, se ve su mensaje y el formulario sigue abierto", async () => {
  const user = userEvent.setup();
  server.use(
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "No se puede corregir la compra: ya se usaron existencias de Harina",
        },
        { status: 422 },
      ),
    ),
  );

  const form = await openEditForm(COMPRA_DETALLE, user);
  const cantidad = within(form).getByLabelText("Cantidad de Harina");
  await user.clear(cantidad);
  await user.type(cantidad, "10");
  await user.click(within(form).getByRole("button", { name: "Guardar" }));

  expect(
    await within(form).findByText(
      "No se puede corregir la compra: ya se usaron existencias de Harina",
    ),
  ).toBeInTheDocument();
  // Lo escrito sigue ahí, para corregirlo sin empezar de nuevo
  expect(within(form).getByLabelText("Cantidad de Harina")).toHaveValue("10");
});

it("al corregir una compra, vuelve a pedir los productos para ver sus existencias y su costo nuevos", async () => {
  let pedidosDeProductos = 0;
  mockBase();
  server.use(
    itemsHandler([HARINA], () => {
      pedidosDeProductos += 1;
    }),
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json([COMPRA_DETALLE])),
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, () => HttpResponse.json(COMPRA_DETALLE)),
  );
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Editar" }));
  const form = await screen.findByRole("dialog", { name: "Editar compra FAC-100" });
  const antes = pedidosDeProductos;

  await user.click(within(form).getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(pedidosDeProductos).toBeGreaterThan(antes));
});

// Historia 8o: cambiar la condición de una compra y su vencimiento
it("al editar, pasa la compra a crédito con su vencimiento y lo envía al guardar", async () => {
  let enviado: Record<string, unknown> = {};
  const user = userEvent.setup();
  server.use(
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(COMPRA_DETALLE);
    }),
  );

  // COMPRA_DETALLE es de contado: no se ve el vencimiento
  const form = await openEditForm(COMPRA_DETALLE, user);
  expect(within(form).getByLabelText("Condición")).toHaveDisplayValue("Contado");
  expect(within(form).queryByLabelText("Vencimiento")).not.toBeInTheDocument();

  await user.selectOptions(within(form).getByLabelText("Condición"), "Crédito");
  await user.type(within(form).getByLabelText("Vencimiento"), "2027-01-15");
  await user.click(within(form).getByRole("button", { name: "Guardar" }));

  await waitFor(() =>
    expect(enviado).toMatchObject({ condicion: "credito", fecha_vencimiento: "2027-01-15" }),
  );
});

it("al editar una compra a crédito, pasarla a contado esconde el vencimiento y la envía sin vencimiento", async () => {
  let enviado: Record<string, unknown> = {};
  const user = userEvent.setup();
  server.use(
    http.patch(`${PURCHASE_INVOICES_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(COMPRA_DETALLE);
    }),
  );
  const credito = { ...COMPRA_DETALLE, condicion: "credito", fecha_vencimiento: "2027-01-15" };

  const form = await openEditForm(credito, user);
  expect(within(form).getByLabelText("Condición")).toHaveDisplayValue("Crédito");
  expect(within(form).getByLabelText("Vencimiento")).toHaveValue("2027-01-15");

  await user.selectOptions(within(form).getByLabelText("Condición"), "Contado");
  expect(within(form).queryByLabelText("Vencimiento")).not.toBeInTheDocument();
  await user.click(within(form).getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(enviado).toMatchObject({ condicion: "contado" }));
  expect(enviado).not.toHaveProperty("fecha_vencimiento");
});

// Historia 8e: eliminar una compra cancelada
it("una compra cancelada se elimina desde su fila; la confirmación dice que se oculta y no se puede restaurar, y al confirmar se cierra y la compra deja de verse en la lista", async () => {
  let compras = [{ ...COMPRA_DETALLE, estado: "anulado" }];
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () => HttpResponse.json(compras)),
    http.delete(`${PURCHASE_INVOICES_URL}/:id`, () => {
      compras = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  await user.click(await screen.findByRole("button", { name: "Eliminar" }));
  const confirmacion = await screen.findByRole("alertdialog", { name: "Eliminar compra FAC-100" });
  expect(
    within(confirmacion).getByText(/Se oculta de la lista y no se puede restaurar/),
  ).toBeInTheDocument();
  await user.click(within(confirmacion).getByRole("button", { name: "Eliminar compra" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(await screen.findByText("No tienes compras registradas")).toBeInTheDocument();
});

it("si el backend rechaza la eliminación, se ve su mensaje y la confirmación sigue abierta", async () => {
  mockBase();
  server.use(
    http.get(PURCHASE_INVOICES_URL, () =>
      HttpResponse.json([{ ...COMPRA_DETALLE, estado: "anulado" }]),
    ),
    http.delete(`${PURCHASE_INVOICES_URL}/:id`, () =>
      HttpResponse.json(
        { error: "not_found", message: "Compra con id 1 no encontrado" },
        { status: 404 },
      ),
    ),
  );
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Eliminar" }));
  const confirmacion = await screen.findByRole("alertdialog", { name: "Eliminar compra FAC-100" });

  await user.click(within(confirmacion).getByRole("button", { name: "Eliminar compra" }));

  expect(
    await within(confirmacion).findByText("Compra con id 1 no encontrado"),
  ).toBeInTheDocument();
  expect(screen.getByRole("alertdialog", { name: "Eliminar compra FAC-100" })).toBeInTheDocument();
});

// ---------- el proveedor se busca escribiendo (historia 2r) ----------

it("el proveedor al registrar una compra busca en el backend solo activos", async () => {
  const peticiones: URLSearchParams[] = [];
  mockBase();
  server.use(
    http.get(THIRD_PARTIES_URL, ({ request }) => {
      const params = new URL(request.url).searchParams;
      peticiones.push(params);
      return HttpResponse.json({ items: [PROVEEDOR], total: 1 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await typeInThirdParty(user, dialog, "Proveedor", "Distribuidora Uno");
  // Se elige cuando ya salio la busqueda completa: sale al dejar de escribir
  await waitFor(() =>
    expect(peticiones.some((params) => params.get("search") === "Distribuidora Uno")).toBe(true),
  );
  await clickThirdPartyOption(user, "Distribuidora Uno");

  expect(within(dialog).getByRole("combobox", { name: "Proveedor" })).toHaveValue(
    "Distribuidora Uno",
  );
  // La peticion de lo que se escribio. No es la ultima: al elegir, el selector vuelve a buscar
  // sin texto, para que al reabrir la lista se vean los demas (code review de la 2r).
  const ultima = peticiones.find((params) => params.get("search") === "Distribuidora Uno");
  expect(ultima?.get("tipo")).toBe("proveedor");
  expect(ultima?.get("activo")).toBe("true");
  expect(ultima?.get("search")).toBe("Distribuidora Uno");
});

// ---------- el producto o insumo se busca escribiendo (historia 3aa) ----------

it("«Producto o insumo» le pide al backend productos e insumos activos", async () => {
  const peticiones: URLSearchParams[] = [];
  mockBase();
  server.use(itemsHandler([HARINA], (params) => peticiones.push(params)));
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await typeInItem(user, dialog, "Producto o insumo", "Harina");
  await waitFor(() =>
    expect(peticiones.some((params) => params.get("search") === "Harina")).toBe(true),
  );
  await clickItemOption(user, "Harina");

  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveValue("Harina");
  const delSelector = peticiones.find((params) => params.get("search") === "Harina");
  expect(delSelector?.get("pantalla")).toBe("todos");
  expect(delSelector?.get("activo")).toBe("true");
});

// ---------- el código se busca en el backend (historia 3ab) ----------

it("escanear le pide al backend productos e insumos activos con ese código del fabricante", async () => {
  const peticiones: URLSearchParams[] = [];
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);
  server.use(
    itemsHandler([HARINA, ACEITE, VINAGRE_INACTIVO], (params) => peticiones.push(params)),
  );

  await scan(dialog, user, "7702004003508");

  await waitFor(() =>
    expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue(
      "Aceite",
    ),
  );
  const delCodigo = peticiones.find((params) => params.has("codigo_fabricante"));
  expect(delCodigo?.get("codigo_fabricante")).toBe("7702004003508");
  expect(delCodigo?.get("pantalla")).toBe("todos");
  expect(delCodigo?.get("activo")).toBe("true");
});

it("dos escaneos seguidos, aunque el primero tarde más en responder, dejan elegido el último", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);
  const HARINA_CON_CODIGO = { ...HARINA, codigo_fabricante: "123" };
  // La respuesta del aceite llega después que la de la harina, aunque se escaneó primero. El
  // segundo código es corto y la respuesta del primero tarda, para que se escriba entero antes: al
  // elegir un producto el cursor pasa a «Cantidad» y se llevaría los dígitos que faltaran.
  server.use(
    http.get(ITEMS_URL, async ({ request }) => {
      const codigo = new URL(request.url).searchParams.get("codigo_fabricante");
      if (codigo === "7702004003508") {
        await delay(400);
        return HttpResponse.json({ items: [ACEITE], total: 1 });
      }
      if (codigo === "123") {
        return HttpResponse.json({ items: [HARINA_CON_CODIGO], total: 1 });
      }
      return HttpResponse.json({ items: [], total: 0 });
    }),
  );

  await scan(dialog, user, "7702004003508");
  await scan(dialog, user, "123");
  await waitFor(() =>
    expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue(
      "Harina",
    ),
  );
  // Ya llegó la del aceite y no cambia nada
  await delay(500);

  expect(within(dialog).getByRole("combobox", { name: "Producto o insumo" })).toHaveDisplayValue(
    "Harina",
  );
});

it("si falla la búsqueda del código, avisa que no se pudo buscar y no dice que el código no existe", async () => {
  const user = userEvent.setup();
  const dialog = await openDialogWithBarcodes(user);
  server.use(
    http.get(ITEMS_URL, ({ request }) =>
      new URL(request.url).searchParams.has("codigo_fabricante")
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json({ items: [], total: 0 }),
    ),
  );

  await scan(dialog, user, "7702004003508");

  expect(
    await within(dialog).findByText("No pudimos buscar el código. Intenta de nuevo."),
  ).toBeInTheDocument();
  expect(within(dialog).queryByRole("group", { name: "Código no encontrado" })).not.toBeInTheDocument();
});
