import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import {
  chooseItem,
  clickItemOption,
  itemsHandler,
  typeInItem,
} from "../../../shared/test/itemHelpers";
import { sheetsHandler } from "../../../shared/test/sheetHelpers";
import { server } from "../../../shared/test/server";
import { ItemsPage } from "./ItemsPage";

const ITEMS_URL = "/api/v1/items";
const TAXES_URL = "/api/v1/taxes";
const SERVICES_URL = "/api/v1/services";
const SHEETS_URL = "/api/v1/technical-sheets";

// La pagina tambien pide las fichas tecnicas, y la ventana de crear ficha pide los servicios.
// Por defecto no hay ninguno; un test que los necesite declara su propio handler con
// server.use, que tiene prioridad sobre estos.
beforeEach(() => {
  server.use(
    sheetsHandler([]),
    http.get(SERVICES_URL, () => HttpResponse.json([])),
  );
});

const SIN_IMPUESTO = {
  id: 1,
  nombre: "Sin impuesto",
  porcentaje: "0.00",
  activo: true,
};

function renderPage() {
  renderWithProviders([{ path: "/", element: <ItemsPage /> }]);
}


// Desde la historia 3z las fichas técnicas se ven en su propia pestaña de Productos.
async function showSheetsTab() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Fichas técnicas" }));
}

it("muestra la lista de productos con sus existencias", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(
      [
        {
          id: 1,
          codigo: "HAR-001",
          nombre: "Harina de trigo",
          unidad: "und",
          contenido: "1.0000",
          presentacion: "",
          costo: "2000.00",
          costo_unidad: "2000.0000",
          unidad_venta: "und",
          costo_unidad_venta: "2000.0000",
          precio_venta: "3500.00",
          impuesto_id: 1,
          se_vende: true,
          es_insumo: false,
          activo: true,
          existencias: "10.0000", existencias_compra: "10.0000", existencias_venta: "10.0000",
        },
      ]),
  );

  renderPage();

  expect(await screen.findByText("Harina de trigo")).toBeInTheDocument();
  // Costo y precio en COP sin decimales; existencias sin decimal cuando es entero.
  // El costo va con su contenido, como se escribió (historia 3s).
  expect(screen.getByRole("cell", { name: /^2\.000\sCOP · 1 und$/ })).toBeInTheDocument();
  expect(screen.getByText(/^3\.500\sCOP$/)).toBeInTheDocument();
  // En compra y en venta: se compra y se vende por unidad (historia 3y)
  expect(screen.getAllByRole("cell", { name: "10 und" })).toHaveLength(2);
});

it("registra un producto y aparece en la lista", async () => {
  let items: unknown[] = [];
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(() => items),
    http.post(ITEMS_URL, async ({ request }) => {
      const data = (await request.json()) as Record<string, unknown>;
      const creado = {
        id: 1,
        codigo: "P-0001",
        unidad: "und",
        contenido: "1.0000",
        presentacion: "",
        costo: "0.00",
        costo_unidad: "0.0000",
        unidad_venta: "und",
        costo_unidad_venta: "0.0000",
        precio_venta: "0.00",
        se_vende: true,
        es_insumo: false,
        activo: true,
        existencias: "0.0000", existencias_compra: "0.0000", existencias_venta: "0.0000",
        ...data,
      };
      items = [creado];
      return HttpResponse.json(creado, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Crear producto" }),
  );
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/nombre/i), "Harina de trigo");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("Harina de trigo")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("el formulario de crear producto no tiene campo Código y no envía código", async () => {
  let enviado: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...HARINA, ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });

  // El código lo genera siempre Caleb (historia 3t): lo único con «código» es el campo del
  // fabricante (historia 3v) y su casilla (historia 3w), así que cualquier otro campo de código
  // hace fallar este test.
  expect(within(dialog).queryAllByLabelText(/código/i)).toEqual([
    within(dialog).getByLabelText("Código de barras del fabricante"),
    within(dialog).getByRole("checkbox", { name: "No trae código de barras" }),
  ]);

  await user.type(within(dialog).getByLabelText(/nombre/i), "Harina de trigo");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(enviado).not.toHaveProperty("codigo");
});

it("Crear producto ofrece solo También se usa como insumo y envía las marcas según esa casilla", async () => {
  const enviados: Record<string, unknown>[] = [];
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, async ({ request }) => {
      const enviado = (await request.json()) as Record<string, unknown>;
      enviados.push(enviado);
      return HttpResponse.json({ ...HARINA, ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  async function crear(nombre: string, comoInsumo: boolean) {
    await user.click(await screen.findByRole("button", { name: "Crear producto" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: "Sin impuesto" });
    expect(within(dialog).queryByRole("checkbox", { name: "Se vende" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("checkbox", { name: "Es insumo" })).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("checkbox", { name: "También se usa como insumo" }),
    ).not.toBeChecked();
    await user.type(within(dialog).getByLabelText(/nombre/i), nombre);
    if (comoInsumo) {
      await user.click(within(dialog).getByText("También se usa como insumo"));
    }
    await user.click(within(dialog).getByRole("button", { name: /guardar/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  }

  renderPage();
  await crear("Pan", false);
  await crear("Agua", true);

  expect(enviados[0]).toMatchObject({ se_vende: true, es_insumo: false });
  expect(enviados[1]).toMatchObject({ se_vende: true, es_insumo: true });
});

it("deja la ventana abierta y muestra el error si crear el producto falla", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "El producto debe venderse, ser insumo, o las dos cosas",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Crear producto" }),
  );
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/nombre/i), "Harina de trigo");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  expect(
    await within(dialog).findByText(
      "El producto debe venderse, ser insumo, o las dos cosas",
    ),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByDisplayValue("Harina de trigo"),
  ).toBeInTheDocument();
});

const HARINA = {
  id: 1,
  codigo: "HAR-001",
  codigo_fabricante: "",
  nombre: "Harina de trigo",
  unidad: "und",
  contenido: "1.0000",
  presentacion: "",
  costo: "2000.00",
  costo_unidad: "2000.0000",
  unidad_venta: "und",
  costo_unidad_venta: "2000.0000",
  precio_venta: "3500.00",
  impuesto_id: 1,
  se_vende: true,
  es_insumo: false,
  activo: true,
  existencias: "10.0000", existencias_compra: "10.0000", existencias_venta: "10.0000",
};

it("abre el drawer con los datos del producto al hacer click en Editar", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA]),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));

  expect(
    await screen.findByRole("heading", { name: /editar producto/i }),
  ).toBeInTheDocument();
  expect(screen.getAllByDisplayValue("Harina de trigo")).toHaveLength(1);
});

it("guarda la edición y la fila de la tabla queda actualizada", async () => {
  let producto = { ...HARINA };
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(() => [producto]),
    http.patch(`${ITEMS_URL}/:id`, async ({ request }) => {
      const data = (await request.json()) as Record<string, unknown>;
      producto = { ...producto, ...data };
      return HttpResponse.json(producto);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const nombreInput = await screen.findByDisplayValue("Harina de trigo");
  await user.clear(nombreInput);
  await user.type(nombreInput, "Harina Actualizada");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("Harina Actualizada")).toBeInTheDocument();
});

it("cierra el drawer sin guardar al hacer click en Cerrar", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA]),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  await screen.findByRole("heading", { name: /editar producto/i });
  await user.click(screen.getByRole("button", { name: /cerrar/i }));

  expect(
    screen.queryByRole("heading", { name: /editar producto/i }),
  ).not.toBeInTheDocument();
});

function mockItemsConPatch(inicial: Record<string, unknown>[]) {
  let items = inicial;
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(() => items),
    http.patch(`${ITEMS_URL}/:id`, async ({ request, params }) => {
      const data = (await request.json()) as Record<string, unknown>;
      items = items.map((item) =>
        item.id === Number(params.id) ? { ...item, ...data } : item,
      );
      return HttpResponse.json(items.find((i) => i.id === Number(params.id)));
    }),
  );
}

it("desactivar un producto pide confirmación mostrando sus existencias y lo pasa a Inactivos", async () => {
  mockItemsConPatch([HARINA]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Desactivar" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(
    within(dialog).getByRole("heading", { name: "Desactivar Harina de trigo" }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByText(/tiene 10 en existencias/i),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Desactivar" }));

  // Desaparece de Activos...
  await waitFor(() =>
    expect(screen.queryByText("Harina de trigo")).not.toBeInTheDocument(),
  );
  expect(screen.getByText("No tienes productos activos.")).toBeInTheDocument();
  // ...y aparece en Inactivos
  await user.click(screen.getByRole("button", { name: "Inactivos" }));
  expect(await screen.findByText("Harina de trigo")).toBeInTheDocument();
});

it("cancelar el diálogo de desactivar no cambia nada", async () => {
  mockItemsConPatch([HARINA]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Desactivar" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(screen.getByText("Harina de trigo")).toBeInTheDocument();
});

it("en Inactivos se activa un producto con un botón, sin confirmar, y vuelve a Activos", async () => {
  mockItemsConPatch([{ ...HARINA, activo: false }]);
  const user = userEvent.setup();

  renderPage();
  // Por defecto se ve Activos: el inactivo no está
  expect(
    await screen.findByText("No tienes productos activos."),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Inactivos" }));
  await user.click(await screen.findByRole("button", { name: "Activar" }));

  await waitFor(() =>
    expect(
      screen.getByText("No tienes productos inactivos."),
    ).toBeInTheDocument(),
  );
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Activos" }));
  expect(await screen.findByText("Harina de trigo")).toBeInTheDocument();
});

it("muestra el mensaje del backend y deja el diálogo abierto si un insumo lo usa una ficha activa", async () => {
  const mensaje =
    "No se puede desactivar Gel porque la ficha tecnica Corte de pelo para hombre lo esta utilizando";
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([GEL]),
    http.patch(`${ITEMS_URL}/:id`, () =>
      HttpResponse.json(
        { error: "business_error", message: mensaje },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Desactivar" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Desactivar" }));

  expect(await within(dialog).findByText(mensaje)).toBeInTheDocument();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
});

// Un producto inactivo, con existencias y movimientos: ahora también se elimina (historia 3h).
const INACTIVO = {
  ...HARINA,
  activo: false,
};

async function abrirInactivos(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Inactivos" }));
}

it("eliminar un producto con movimientos explica que el historial se conserva, dónde se restaura, y lo saca de la tabla", async () => {
  let items = [HARINA];
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(() => items),
    http.delete(`${ITEMS_URL}/:id`, () => {
      items = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");

  expect(
    within(dialog).getByText(
      "¿Seguro que quieres eliminar Harina de trigo? Dejará de aparecer en tus listas, pero los recibos y reportes viejos lo conservan. Podrás restaurarlo desde «Restaurar productos».",
    ),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(
    await screen.findByText("No tienes productos activos."),
  ).toBeInTheDocument();
});

it("ofrece Eliminar en un producto activo y en uno inactivo, con o sin movimientos", async () => {
  mockItems([HARINA, { ...INACTIVO, id: 5, codigo: "AZU-001", nombre: "Azúcar" }]);
  const user = userEvent.setup();

  renderPage();

  // Activos: Harina tiene movimientos y aun así se puede eliminar
  const filaHarina = (await screen.findByText("Harina de trigo")).closest("tr") as HTMLElement;
  expect(within(filaHarina).getByRole("button", { name: /eliminar/i })).toBeInTheDocument();
  // Inactivos: también
  await abrirInactivos(user);
  const filaAzucar = (await screen.findByText("Azúcar")).closest("tr") as HTMLElement;
  expect(within(filaAzucar).getByRole("button", { name: /eliminar/i })).toBeInTheDocument();
});

it("si una ficha usa el insumo, muestra el mensaje del backend y deja el diálogo abierto", async () => {
  const mensaje =
    "No se puede eliminar Harina de trigo porque la ficha técnica Pan lo está utilizando";
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA]),
    http.delete(`${ITEMS_URL}/:id`, () =>
      HttpResponse.json({ error: "business_error", message: mensaje }, { status: 422 }),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(await within(dialog).findByText(mensaje)).toBeInTheDocument();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
});

it("no elimina el producto si cancelo el diálogo", async () => {
  mockItems([INACTIVO]);
  const user = userEvent.setup();

  renderPage();
  await abrirInactivos(user);
  await user.click(await screen.findByRole("button", { name: /eliminar/i }));
  await screen.findByRole("heading", { name: /eliminar harina/i });
  await user.click(screen.getByRole("button", { name: /cancelar/i }));

  expect(
    screen.queryByRole("heading", { name: /eliminar harina/i }),
  ).not.toBeInTheDocument();
  expect(screen.getByText("Harina de trigo")).toBeInTheDocument();
});

const AZUCAR = {
  id: 2,
  codigo: "AZU-001",
  nombre: "Azúcar",
  unidad: "und",
  contenido: "1.0000",
  presentacion: "",
  costo: "1000.00",
  costo_unidad: "1000.0000",
  unidad_venta: "und",
  costo_unidad_venta: "1000.0000",
  precio_venta: "2000.00",
  impuesto_id: 1,
  se_vende: true,
  es_insumo: false,
  activo: true,
  existencias: "0", existencias_compra: "0", existencias_venta: "0",
};

it("agrega una línea al carrito al elegir un producto y una cantidad", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA, AZUCAR]),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Agregar existencias" }),
  );
  const dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Harina de trigo");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "5");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));

  expect(
    within(dialog).getByRole("cell", { name: "Harina de trigo" }),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: "5 und" })).toBeInTheDocument();
});

it("el carrito sigue abierto con sus líneas si cierro y vuelvo a abrir la ventana", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA, AZUCAR]),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Agregar existencias" }),
  );
  let dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Harina de trigo");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "5");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.click(within(dialog).getByRole("button", { name: /cerrar/i }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Agregar existencias" }));
  dialog = await screen.findByRole("dialog");

  expect(
    within(dialog).getByRole("cell", { name: "Harina de trigo" }),
  ).toBeInTheDocument();
});

it("quita una línea del carrito", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA, AZUCAR]),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Agregar existencias" }),
  );
  const dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Harina de trigo");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "5");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.click(within(dialog).getByRole("button", { name: /quitar/i }));

  expect(
    within(dialog).queryByRole("cell", { name: "Harina de trigo" }),
  ).not.toBeInTheDocument();
});

it("actualiza las existencias de todas las líneas al confirmar", async () => {
  let items = [HARINA, AZUCAR];
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(() => items),
    http.post(`${ITEMS_URL}/stock-movements/bulk`, async ({ request }) => {
      const data = (await request.json()) as {
        lineas: { item_id: number; cantidad: string }[];
      };
      items = items.map((item) => {
        const linea = data.lineas.find((l) => l.item_id === item.id);
        if (!linea) {
          return item;
        }
        // En und, las existencias de compra y de venta son las mismas (historia 3y)
        const existencias = (Number(item.existencias) + Number(linea.cantidad)).toFixed(4);
        return {
          ...item,
          existencias,
          existencias_compra: existencias,
          existencias_venta: existencias,
        };
      });
      return HttpResponse.json(items);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Agregar existencias" }),
  );
  const dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Harina de trigo");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "5");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.click(
    within(dialog).getByRole("button", { name: "Actualizar existencias" }),
  );

  // En compra y en venta (historia 3y)
  expect(await screen.findAllByText("15 und")).toHaveLength(2);
});

it("si falla la actualización, el carrito sigue con sus líneas y muestra el error", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA, AZUCAR]),
    http.post(`${ITEMS_URL}/stock-movements/bulk`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "La cantidad a agregar debe ser mayor a cero",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Agregar existencias" }),
  );
  const dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Harina de trigo");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "-1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.click(
    within(dialog).getByRole("button", { name: "Actualizar existencias" }),
  );

  expect(
    await within(dialog).findByText(
      "La cantidad a agregar debe ser mayor a cero",
    ),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("cell", { name: "Harina de trigo" }),
  ).toBeInTheDocument();
});

// 23 productos para probar la paginacion: "Producto 01" ... "Producto 23"
const VEINTITRES = Array.from({ length: 23 }, (_, index) => ({
  ...HARINA,
  id: index + 1,
  codigo: `P-${String(index + 1).padStart(4, "0")}`,
  nombre: `Producto ${String(index + 1).padStart(2, "0")}`,
}));

function mockItems(items: unknown[]) {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(() => items),
  );
}

it("muestra solo los primeros 10 productos al cargar", async () => {
  mockItems(VEINTITRES);

  renderPage();

  expect(await screen.findByText("Producto 01")).toBeInTheDocument();
  expect(screen.getByText("Producto 10")).toBeInTheDocument();
  expect(screen.queryByText("Producto 11")).not.toBeInTheDocument();
  expect(screen.getByText("Mostrando 1–10 de 23")).toBeInTheDocument();
});

it("avisa cuando ningún producto coincide con el filtro", async () => {
  mockItems([HARINA]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Harina de trigo");
  await user.type(screen.getByLabelText(/buscar producto/i), "zzz");

  expect(
    await screen.findByText(/ningún producto coincide con el filtro/i),
  ).toBeInTheDocument();
});

it("Productos muestra los ítems que se venden y las fichas, pero no los que solo son insumo", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(
      [
        { ...HARINA, id: 1, codigo: "P-1", nombre: "Pan", se_vende: true, es_insumo: false },
        { ...HARINA, id: 2, codigo: "P-2", nombre: "Harina", se_vende: false, es_insumo: true },
        { ...HARINA, id: 3, codigo: "P-3", nombre: "Agua", se_vende: true, es_insumo: true },
      ]),
    sheetsHandler([FICHA]),
  );

  renderPage();

  expect(await screen.findByText("Pan")).toBeInTheDocument();
  expect(screen.getByText("Agua")).toBeInTheDocument();
  expect(screen.queryByText("Harina")).not.toBeInTheDocument();
  // Las fichas se ven en su propia pestaña (historia 3z)
  await showSheetsTab();
  expect(await screen.findByText("Corte de pelo para hombre")).toBeInTheDocument();
});

it("el carrito de Agregar existencias en Productos solo ofrece los productos que se venden", async () => {
  mockItems([
    { ...HARINA, id: 1, nombre: "Pan", se_vende: true, es_insumo: false },
    { ...HARINA, id: 2, nombre: "Harina", se_vende: false, es_insumo: true },
    { ...HARINA, id: 3, nombre: "Agua", se_vende: true, es_insumo: true },
  ]);
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Agregar existencias" }),
  );
  const dialog = await screen.findByRole("dialog");
// La lista del selector se abre al hacer clic en el campo (historia 3aa)
  await user.click(within(dialog).getByRole("combobox", { name: "Producto" }));
  await within(screen.getByRole("listbox")).findByRole("option", { name: "Pan" });
  const opciones = within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((opcion) => opcion.textContent);

  expect(opciones).toEqual(["Pan", "Agua"]);
});

it("crear producto envía el código del fabricante escaneado, y el Enter del lector no envía el formulario", async () => {
  let enviado: Record<string, unknown> | null = null;
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...HARINA, ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  // Primero los obligatorios: con ellos vacíos el navegador ya bloquearía el envío por su cuenta
  await user.type(within(dialog).getByLabelText(/nombre/i), "Gaseosa");
  // El lector escribe el código y da Enter, como un teclado (historia 3v)
  await user.type(
    within(dialog).getByLabelText("Código de barras del fabricante"),
    "7702004003508{Enter}",
  );

  expect(enviado).toBeNull();
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(enviado).toMatchObject({ codigo_fabricante: "7702004003508" });
});

it("el código del fabricante no deja escribir más de 50 caracteres", async () => {
  mockItems([]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  const campo = within(dialog).getByLabelText("Código de barras del fabricante");
  await user.type(campo, "7".repeat(51));

  expect(campo).toHaveValue("7".repeat(50));
});

it("el drawer de editar muestra el código del fabricante y al guardar envía el cambio", async () => {
  let enviado: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(
      [{ ...HARINA, codigo_fabricante: "7702004003508" }]),
    http.patch(`${ITEMS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...HARINA, ...enviado });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog");
  const campo = within(drawer).getByLabelText("Código de barras del fabricante");
  expect(campo).toHaveValue("7702004003508");

  await user.clear(campo);
  await user.type(campo, "7702004003515");
  await user.click(within(drawer).getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(enviado).toMatchObject({ codigo_fabricante: "7702004003515" }));
});

it("el drawer de editar muestra el código sin poder cambiarlo, el impuesto y las marcas del producto, y no la cantidad inicial", async () => {
  mockItems([{ ...HARINA, se_vende: true, es_insumo: false }]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog");

  // El código lo genera Caleb (historia 3t): se ve para saber cuál es, pero no se cambia
  expect(within(drawer).getByLabelText("Código")).toHaveValue("HAR-001");
  expect(within(drawer).getByLabelText("Código")).toHaveAttribute("readonly");
  expect(
    within(drawer).getByRole("checkbox", { name: "Se vende" }),
  ).toBeChecked();
  expect(
    within(drawer).getByRole("checkbox", { name: "Es insumo" }),
  ).not.toBeChecked();
  expect(
    within(drawer).queryByLabelText(/cantidad inicial/i),
  ).not.toBeInTheDocument();
});

it("al guardar la edición envía el nombre y las marcas, sin código, y la tabla se actualiza", async () => {
  let producto = { ...HARINA };
  let enviado: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(() => [producto]),
    http.patch(`${ITEMS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      producto = { ...producto, ...enviado };
      return HttpResponse.json(producto);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog");
  const nombre = within(drawer).getByDisplayValue("Harina de trigo");
  await user.clear(nombre);
  await user.type(nombre, "Harina integral");
  await user.click(within(drawer).getByText("Es insumo"));
  await user.click(within(drawer).getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("Harina integral")).toBeInTheDocument();
  expect(enviado).toMatchObject({
    nombre: "Harina integral",
    se_vende: true,
    es_insumo: true,
  });
  expect(enviado).not.toHaveProperty("codigo");
});

it("muestra en el drawer el error del backend si el código ya existe", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA]),
    http.patch(`${ITEMS_URL}/:id`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "Ya existe un producto con el codigo AZU-001",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog");
  await user.click(within(drawer).getByRole("button", { name: /guardar/i }));

  expect(
    await within(drawer).findByText(
      "Ya existe un producto con el codigo AZU-001",
    ),
  ).toBeInTheDocument();
  expect(
    within(drawer).getByDisplayValue("Harina de trigo"),
  ).toBeInTheDocument();
});

it("la cantidad al agregar existencias no deja escribir letras ni un segundo punto", async () => {
  mockItems([HARINA]);
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Agregar existencias" }),
  );
  const dialog = await screen.findByRole("dialog");
  const cantidad = within(dialog).getByLabelText(/cantidad/i);
  await user.type(cantidad, "1a2b.5.3");

  expect(cantidad).toHaveValue("12.53");
});

it("costo, precio y lo que tienes hoy al crear no dejan escribir letras", async () => {
  mockItems([]);
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Crear producto" }),
  );
  const dialog = await screen.findByRole("dialog");
  const costo = within(dialog).getByLabelText(/cuánto te cuesta/i);
  const precio = within(dialog).getByLabelText(/precio de venta/i);
  const cantidad = within(dialog).getByLabelText(/cuánto tienes hoy/i);
  await user.type(costo, "2a000");
  await user.type(precio, "3,500");
  await user.type(cantidad, "x5");

  expect(costo).toHaveValue("2000");
  expect(precio).toHaveValue("3500");
  expect(cantidad).toHaveValue("5");
});

// Shampoo es insumo; Gel tambien se vende; Pan solo se vende (no puede ir en una ficha)
const SHAMPOO = {
  ...HARINA,
  id: 10,
  codigo: "P-0010",
  nombre: "Shampoo",
  costo: "1000.00",
  costo_unidad: "1000.0000",
  costo_unidad_venta: "1000.0000",
  se_vende: false,
  es_insumo: true,
};
const GEL = {
  ...HARINA,
  id: 11,
  codigo: "P-0011",
  nombre: "Gel",
  costo: "500.00",
  costo_unidad: "500.0000",
  costo_unidad_venta: "500.0000",
  se_vende: true,
  es_insumo: true,
};
const PAN = {
  ...HARINA,
  id: 12,
  codigo: "P-0012",
  nombre: "Pan",
  costo: "300.00",
  costo_unidad: "300.0000",
  costo_unidad_venta: "300.0000",
  se_vende: true,
  es_insumo: false,
};

const CORTE_SERVICIO = {
  id: 1,
  codigo: "S-0001",
  nombre: "Corte de pelo",
  costo: "8000.00",
  activo: true,
};

const FICHA = {
  id: 1,
  codigo: "F-0001",
  nombre: "Corte de pelo para hombre",
  precio_venta: "25000.00",
  impuesto_id: 1,
  activo: true,
  costo: "8100.00",
  se_vende: true,
  insumos: [],
  servicios: [],
  fichas: [],
};

async function openSheetDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Crear ficha técnica" }),
  );
  return screen.findByRole("dialog", { name: "Crear ficha técnica" });
}

it("muestra las fichas técnicas en la tabla de productos con su código F, costo y sin existencias", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA]),
    sheetsHandler([FICHA]),
  );

  renderPage();
  await showSheetsTab();

  const fila = (await screen.findByText("Corte de pelo para hombre")).closest(
    "tr",
  ) as HTMLElement;
  expect(within(fila).getByText("F-0001")).toBeInTheDocument();
  expect(within(fila).getByText(/^8\.100\sCOP$/)).toBeInTheDocument();
  expect(within(fila).getByText(/^25\.000\sCOP$/)).toBeInTheDocument();
  // Sin existencias de compra ni de venta (historia 3y)
  expect(within(fila).getAllByText("—")).toHaveLength(2);
});

it("la ficha técnica solo ofrece productos marcados como insumo", async () => {
  mockItems([SHAMPOO, GEL, PAN]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
// La lista del selector se abre al hacer clic en el campo (historia 3aa)
  await user.click(within(dialog).getByRole("combobox", { name: "Insumo" }));
  await within(screen.getByRole("listbox")).findByRole("option", { name: "Shampoo" });
  const opciones = within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.textContent);

  expect(opciones).toEqual(["Shampoo", "Gel"]);
});

it("crea un servicio desde la ficha, entra a ella y se guarda la ficha con insumos y servicios", async () => {
  let servicios: unknown[] = [];
  let fichas: unknown[] = [];
  let servicioEnviado: Record<string, unknown> = {};
  let fichaEnviada: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([SHAMPOO]),
    http.get(SERVICES_URL, () => HttpResponse.json(servicios)),
    sheetsHandler(() => fichas),
    http.post(SERVICES_URL, async ({ request }) => {
      servicioEnviado = (await request.json()) as Record<string, unknown>;
      servicios = [CORTE_SERVICIO];
      return HttpResponse.json(CORTE_SERVICIO, { status: 201 });
    }),
    http.post(SHEETS_URL, async ({ request }) => {
      fichaEnviada = (await request.json()) as Record<string, unknown>;
      const creada = { ...FICHA, nombre: fichaEnviada.nombre };
      fichas = [creada];
      return HttpResponse.json(creada, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const dialog = await openSheetDialog(user);
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(
    within(dialog).getByLabelText(/^nombre/i),
    "Corte de pelo para hombre",
  );
  await user.type(within(dialog).getByLabelText(/precio de venta/i), "25000");
  // Desde la historia 3aa no hay insumo elegido de entrada
  await chooseItem(user, dialog, "Insumo", "Shampoo");
  await user.type(within(dialog).getByLabelText("Cantidad de insumo"), "2");
  await user.click(
    within(dialog).getByRole("button", { name: "Agregar insumo" }),
  );

  // Sin servicios todavía: la ventana solo deja crear uno y, al crearlo, entra a la ficha
  await user.click(
    within(dialog).getByRole("button", { name: "Agregar servicio" }),
  );
  const serviceDialog = await screen.findByRole("dialog", {
    name: "Agregar servicio",
  });
  await user.type(
    within(serviceDialog).getByLabelText(/nombre del servicio/i),
    "Corte de pelo",
  );
  await user.type(within(serviceDialog).getByLabelText("Costo"), "8000");
  await user.click(
    within(serviceDialog).getByRole("button", { name: "Crear y agregar" }),
  );

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Agregar servicio" }),
    ).not.toBeInTheDocument(),
  );
  expect(servicioEnviado).toEqual({ nombre: "Corte de pelo", costo: "8000" });
  expect(
    await within(dialog).findByRole("cell", { name: "Corte de pelo" }),
  ).toBeInTheDocument();

  // 2 x 1.000 (insumo) + 1 x 8.000 (servicio)
  expect(
    within(dialog).getByText(/costo de la ficha: 10\.000\sCOP/i),
  ).toBeInTheDocument();

  await user.click(
    within(dialog).getByRole("button", { name: "Crear ficha técnica" }),
  );

  expect(
    await screen.findByText("Corte de pelo para hombre"),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(fichaEnviada).toEqual({
    nombre: "Corte de pelo para hombre",
    precio_venta: "25000",
    impuesto_id: 1,
    se_vende: true,
    insumos: [{ item_id: 10, cantidad: "2", unidad: "und" }],
    servicios: [{ servicio_id: 1, cantidad: "1" }],
    fichas: [],
  });
});

const FICHA_CON_LINEAS = {
  ...FICHA,
  insumos: [
    {
      item_id: 11,
      codigo: "P-0011",
      nombre: "Gel",
      cantidad: "2.0000",
      unidad: "und",
      unidad_insumo: "und",
      costo_unitario: "500.00",
    },
  ],
  servicios: [
    {
      servicio_id: 1,
      codigo: "S-0001",
      nombre: "Corte de pelo",
      cantidad: "1.0000",
      costo_unitario: "8000.00",
    },
  ],
};

it("el drawer de editar una ficha muestra sus datos y sus líneas, sin el código editable", async () => {
  mockItems([GEL]);
  server.use(sheetsHandler([FICHA_CON_LINEAS]));
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Corte de pelo para hombre")).closest(
    "tr",
  ) as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog", {
    name: /editar ficha técnica F-0001/i,
  });

  expect(
    within(drawer).getByDisplayValue("Corte de pelo para hombre"),
  ).toBeInTheDocument();
  expect(within(drawer).getByDisplayValue("25000.00")).toBeInTheDocument();
  expect(within(drawer).getByRole("cell", { name: "Gel" })).toBeInTheDocument();
  expect(
    within(drawer).getByRole("cell", { name: "Corte de pelo" }),
  ).toBeInTheDocument();
  expect(within(drawer).queryByLabelText(/código/i)).not.toBeInTheDocument();
});

it("al guardar la edición de una ficha envía la ficha completa y la tabla se actualiza", async () => {
  let ficha = { ...FICHA_CON_LINEAS };
  let enviado: Record<string, unknown> = {};
  mockItems([GEL]);
  server.use(
    sheetsHandler(() => [ficha]),
    http.put(`${SHEETS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      ficha = { ...ficha, nombre: enviado.nombre as string };
      return HttpResponse.json(ficha);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Corte de pelo para hombre")).closest(
    "tr",
  ) as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog", {
    name: /editar ficha técnica/i,
  });
  const nombre = within(drawer).getByDisplayValue("Corte de pelo para hombre");
  await user.clear(nombre);
  await user.type(nombre, "Corte clásico");
  await user.click(within(drawer).getByRole("button", { name: "Guardar" }));

  expect(await screen.findByText("Corte clásico")).toBeInTheDocument();
  expect(enviado).toEqual({
    nombre: "Corte clásico",
    precio_venta: "25000.00",
    impuesto_id: 1,
    se_vende: true,
    insumos: [{ item_id: 11, cantidad: "2.0000", unidad: "und" }],
    servicios: [{ servicio_id: 1, cantidad: "1.0000" }],
    fichas: [],
  });
});

it("muestra en el drawer de la ficha el error del backend y lo deja abierto", async () => {
  mockItems([GEL]);
  server.use(
    sheetsHandler([FICHA_CON_LINEAS]),
    http.put(`${SHEETS_URL}/:id`, () =>
      HttpResponse.json(
        { message: "El nombre de la ficha tecnica es obligatorio" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Corte de pelo para hombre")).closest(
    "tr",
  ) as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog", {
    name: /editar ficha técnica/i,
  });
  await user.click(within(drawer).getByRole("button", { name: "Guardar" }));

  expect(
    await within(drawer).findByText(
      /nombre de la ficha tecnica es obligatorio/i,
    ),
  ).toBeInTheDocument();
});

it("desactiva una ficha tras confirmar y pasa a Inactivos", async () => {
  let ficha = { ...FICHA };
  let enviado: Record<string, unknown> = {};
  mockItems([]);
  server.use(
    sheetsHandler(() => [ficha]),
    http.patch(`${SHEETS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      ficha = { ...ficha, ...enviado } as typeof FICHA;
      return HttpResponse.json(ficha);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  await user.click(await screen.findByRole("button", { name: "Desactivar" }));
  const dialog = await screen.findByRole("alertdialog");
  // Una ficha no tiene existencias: la confirmación no las menciona
  expect(within(dialog).queryByText(/existencias/i)).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Desactivar" }));

  await waitFor(() =>
    expect(
      screen.queryByText("Corte de pelo para hombre"),
    ).not.toBeInTheDocument(),
  );
  expect(enviado).toEqual({ activo: false });
  await user.click(screen.getByRole("button", { name: "Inactivos" }));
  expect(
    await screen.findByText("Corte de pelo para hombre"),
  ).toBeInTheDocument();
});

it("elimina una ficha tras confirmar y desaparece de la tabla", async () => {
  let fichas: unknown[] = [FICHA];
  mockItems([HARINA]);
  server.use(
    sheetsHandler(() => fichas),
    http.delete(`${SHEETS_URL}/:id`, () => {
      fichas = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Corte de pelo para hombre")).closest(
    "tr",
  ) as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");
  expect(
    within(dialog).getByRole("heading", {
      name: "Eliminar Corte de pelo para hombre",
    }),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  await waitFor(() =>
    expect(
      screen.queryByText("Corte de pelo para hombre"),
    ).not.toBeInTheDocument(),
  );
  // El producto sigue en su pestaña
  await userEvent.setup().click(screen.getByRole("button", { name: "Productos" }));
  expect(await screen.findByText("Harina de trigo")).toBeInTheDocument();
});

it("cancelar el diálogo de eliminar una ficha no la elimina", async () => {
  mockItems([]);
  server.use(sheetsHandler([FICHA]));
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Corte de pelo para hombre")).closest(
    "tr",
  ) as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: /cancelar/i }));

  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(screen.getByText("Corte de pelo para hombre")).toBeInTheDocument();
});

it("no deja crear la ficha sin insumos ni servicios", async () => {
  mockItems([SHAMPOO]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);

  expect(
    within(dialog).getByRole("button", { name: "Crear ficha técnica" }),
  ).toBeDisabled();
});

it("avisa cuando no hay productos marcados como insumo", async () => {
  mockItems([PAN]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);

  expect(
    within(dialog).getByText(/no tienes productos marcados como insumo/i),
  ).toBeInTheDocument();
});

it("deja la ventana de la ficha abierta y muestra el error si crearla falla", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([SHAMPOO]),
    http.get(SERVICES_URL, () => HttpResponse.json([CORTE_SERVICIO])),
    http.post(SHEETS_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "El nombre de la ficha tecnica es obligatorio",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/^nombre/i), " ");
  await user.click(
    await within(dialog).findByRole("button", { name: "Agregar servicio" }),
  );
  const serviceDialog = await screen.findByRole("dialog", {
    name: "Agregar servicio",
  });
  await user.click(
    await within(serviceDialog).findByRole("button", { name: "Agregar" }),
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Crear ficha técnica" }),
  );

  expect(
    await within(dialog).findByText(
      "El nombre de la ficha tecnica es obligatorio",
    ),
  ).toBeInTheDocument();
});

it("deja la ventana del servicio abierta y muestra el error si crearlo falla", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([SHAMPOO]),
    http.post(SERVICES_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "El nombre del servicio es obligatorio",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await user.click(
    within(dialog).getByRole("button", { name: "Agregar servicio" }),
  );
  const serviceDialog = await screen.findByRole("dialog", {
    name: "Agregar servicio",
  });
  await user.type(
    within(serviceDialog).getByLabelText(/nombre del servicio/i),
    "x",
  );
  await user.click(
    within(serviceDialog).getByRole("button", { name: "Crear y agregar" }),
  );

  expect(
    await within(serviceDialog).findByText(
      "El nombre del servicio es obligatorio",
    ),
  ).toBeInTheDocument();
});

it("la ventana de agregar servicio ofrece los existentes activos y los agrega con su cantidad", async () => {
  const INACTIVO = {
    ...CORTE_SERVICIO,
    id: 2,
    nombre: "Lavado viejo",
    activo: false,
  };
  let fichaEnviada: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([SHAMPOO]),
    http.get(SERVICES_URL, () => HttpResponse.json([CORTE_SERVICIO, INACTIVO])),
    http.post(SHEETS_URL, async ({ request }) => {
      fichaEnviada = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(
        { ...FICHA, nombre: fichaEnviada.nombre },
        { status: 201 },
      );
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/^nombre/i), "Corte");
  await user.click(
    within(dialog).getByRole("button", { name: "Agregar servicio" }),
  );
  const serviceDialog = await screen.findByRole("dialog", {
    name: "Agregar servicio",
  });

  // Solo el servicio activo se ofrece
  const opciones = within(
    await within(serviceDialog).findByLabelText("Servicio"),
  )
    .getAllByRole("option")
    .map((option) => option.textContent);
  expect(opciones).toEqual(["Corte de pelo"]);

  const cantidad = within(serviceDialog).getByLabelText("Cantidad");
  await user.clear(cantidad);
  await user.type(cantidad, "2");
  await user.click(
    within(serviceDialog).getByRole("button", { name: "Agregar" }),
  );

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Agregar servicio" }),
    ).not.toBeInTheDocument(),
  );
  // 2 x 8.000
  expect(
    within(dialog).getByText(/costo de la ficha: 16\.000\sCOP/i),
  ).toBeInTheDocument();
  await user.click(
    within(dialog).getByRole("button", { name: "Crear ficha técnica" }),
  );

  await waitFor(() =>
    expect(fichaEnviada).toMatchObject({
      servicios: [{ servicio_id: 1, cantidad: "2" }],
    }),
  );
});

it("agregar de nuevo un servicio que ya está en la ficha reemplaza su cantidad", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([SHAMPOO]),
    http.get(SERVICES_URL, () => HttpResponse.json([CORTE_SERVICIO])),
  );
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  for (const cantidadTexto of ["1", "3"]) {
    await user.click(
      await within(dialog).findByRole("button", { name: "Agregar servicio" }),
    );
    const serviceDialog = await screen.findByRole("dialog", {
      name: "Agregar servicio",
    });
    const cantidad = within(serviceDialog).getByLabelText("Cantidad");
    await user.clear(cantidad);
    await user.type(cantidad, cantidadTexto);
    await user.click(
      await within(serviceDialog).findByRole("button", { name: "Agregar" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Agregar servicio" }),
      ).not.toBeInTheDocument(),
    );
  }

  // Una sola fila de servicio, con 3 x 8.000
  expect(
    within(dialog).getAllByRole("cell", { name: "Corte de pelo" }),
  ).toHaveLength(1);
  expect(
    within(dialog).getByText(/costo de la ficha: 24\.000\sCOP/i),
  ).toBeInTheDocument();
});

// --- Unidad de medida (historia 3j) ---

// La ayuda de «¿Cómo lo compras?» (historia 8c): el tinte se crea por tubo, no por caja
const AYUDA_COMPRA =
  "Elige lo que cuentas al recibirlo (tubo, botella, huevo), no la caja en que llega";

it("al crear, «¿Cómo lo compras?» dice que se elige lo que se cuenta al recibirlo, y al editar no", async () => {
  mockItems([HARINA]);
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Crear producto" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(AYUDA_COMPRA)).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );

  await user.click(screen.getByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog");
  expect(within(drawer).queryByText(AYUDA_COMPRA)).not.toBeInTheDocument();
});

it("«¿Cómo lo compras?» ofrece el empaque y las medidas, sin miligramo, con la unidad suelta por defecto", async () => {
  mockItems([]);
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Crear producto" }),
  );
  const dialog = await screen.findByRole("dialog");
  const compra = within(dialog).getByLabelText("¿Cómo lo compras?");

  expect(compra).toHaveValue("und");
  const grupos = {
    "Por empaque": ["Empaque (botella, rollo, caja…)"],
    "Por medida": [
      "Kilogramo (kg)",
      "Libra (lb)",
      "Gramo (g)",
      "Litro (L)",
      "Mililitro (ml)",
      "Metro (m)",
      "Centímetro (cm)",
      "Unidad suelta (und)",
    ],
  };
  for (const [grupo, opciones] of Object.entries(grupos)) {
    const opcionesDelGrupo = within(
      within(compra).getByRole("group", { name: grupo }),
    ).getAllByRole("option");
    expect(opcionesDelGrupo.map((option) => option.textContent)).toEqual(opciones);
  }
});

it("por medida no pregunta cuánto trae y envía contenido 1, sin empaque y lo de hoy en la medida", async () => {
  let enviado: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...HARINA, ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Crear producto" }),
  );
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/nombre/i), "Tela antifluido");
  await user.selectOptions(
    within(dialog).getByLabelText("¿Cómo lo compras?"),
    "Metro (m)",
  );

  expect(within(dialog).queryByLabelText(/cuánto trae/i)).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText("Nombre del empaque")).not.toBeInTheDocument();
  await user.type(within(dialog).getByLabelText("¿Cuánto te cuesta cada metro?"), "9000");
  await user.type(within(dialog).getByLabelText("Precio de venta por metro"), "15000");
  await user.type(within(dialog).getByLabelText("¿Cuánto tienes hoy? (en metros)"), "30");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  await waitFor(() =>
    expect(enviado).toMatchObject({
      unidad: "m",
      contenido: "1",
      presentacion: "",
      costo: "9000",
      precio_venta: "15000",
      cantidad_inicial: "30",
      unidad_inicial: "m",
    }),
  );
});

it("al editar un producto por medida, cómo se compra se ve bloqueado y no se envía la unidad", async () => {
  let enviado: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([{ ...HARINA, unidad: "kg" }]),
    http.patch(`${ITEMS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...HARINA, unidad: "kg", ...enviado });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog");
  const compra = within(drawer).getByLabelText("¿Cómo lo compras?");

  expect(compra).toHaveValue("kg");
  expect(compra).toBeDisabled();
  await user.click(within(drawer).getByRole("button", { name: /guardar/i }));
  await waitFor(() => expect(enviado).toHaveProperty("nombre"));
  expect(enviado).not.toHaveProperty("unidad");
  expect(enviado).not.toHaveProperty("unidad_inicial");
});

it("la tabla muestra la unidad abreviada junto a las existencias", async () => {
  mockItems([{ ...HARINA, unidad: "kg", existencias: "12.5000", existencias_compra: "12.5000", existencias_venta: "12.5000" }]);

  renderPage();

  expect(await screen.findByRole("cell", { name: "12,5 kg" })).toBeInTheDocument();
});

it("agregar existencias muestra la unidad con su nombre junto a la cantidad y abreviada en el carrito", async () => {
  mockItems([{ ...HARINA, nombre: "Leche entera", unidad: "l" }]);
  const user = userEvent.setup();

  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Agregar existencias" }),
  );
  const dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Leche entera");

  expect(within(dialog).getByText("(L) Litros")).toBeInTheDocument();
  await user.type(within(dialog).getByLabelText(/cantidad/i), "500");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  expect(within(dialog).getByRole("cell", { name: "500 L" })).toBeInTheDocument();
});

it("la tabla muestra los litros con L mayúscula", async () => {
  mockItems([{ ...HARINA, nombre: "Leche entera", unidad: "l", existencias: "2.0000", existencias_compra: "2.0000", existencias_venta: "2.0000" }]);

  renderPage();

  expect(await screen.findByRole("cell", { name: "2 L" })).toBeInTheDocument();
});

// --- Unidad de los insumos de una ficha (historia 3l) ---

const HARINA_KG = {
  ...HARINA,
  id: 20,
  codigo: "P-0020",
  nombre: "Harina en kilos",
  unidad: "kg",
  costo: "4000.00",
  costo_unidad: "4000.0000",
  unidad_venta: "kg",
  costo_unidad_venta: "4000.0000",
  se_vende: false,
  es_insumo: true,
};

it("la unidad de un insumo en la ficha ofrece solo las de su familia, con la del insumo por defecto", async () => {
  mockItems([HARINA_KG]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await chooseItem(user, dialog, "Insumo", "Harina en kilos");
  const unidad = within(dialog).getByRole("combobox", { name: "Unidad de insumo" });

  expect(unidad).toHaveValue("kg");
  expect(
    within(unidad).getAllByRole("option").map((option) => option.textContent),
  ).toEqual(["Miligramo (mg)", "Gramo (g)", "Kilogramo (kg)", "Libra (lb)"]);
});

it("el costo de la línea de un insumo se calcula con la cantidad convertida", async () => {
  mockItems([HARINA_KG]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await chooseItem(user, dialog, "Insumo", "Harina en kilos");
  await user.type(within(dialog).getByLabelText("Cantidad de insumo"), "250");
  await user.selectOptions(
    within(dialog).getByRole("combobox", { name: "Unidad de insumo" }),
    "Gramo (g)",
  );
  await user.click(within(dialog).getByRole("button", { name: "Agregar insumo" }));

  // 250 g de una harina de 4.000 el kg = 1.000
  expect(within(dialog).getByRole("cell", { name: "250 g" })).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: /^1\.000\sCOP$/ })).toBeInTheDocument();
  expect(within(dialog).getByText(/costo de la ficha: 1\.000\sCOP/i)).toBeInTheDocument();
});

it("al guardar la ficha envía la unidad de cada insumo", async () => {
  let fichaEnviada: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA_KG]),
    http.post(SHEETS_URL, async ({ request }) => {
      fichaEnviada = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...FICHA, nombre: "Pan" }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/^nombre/i), "Pan");
  // Desde la historia 3aa no hay insumo elegido de entrada
  await chooseItem(user, dialog, "Insumo", "Harina en kilos");
  await user.type(within(dialog).getByLabelText("Cantidad de insumo"), "250");
  await user.selectOptions(
    within(dialog).getByRole("combobox", { name: "Unidad de insumo" }),
    "Gramo (g)",
  );
  await user.click(within(dialog).getByRole("button", { name: "Agregar insumo" }));
  await user.click(within(dialog).getByRole("button", { name: "Crear ficha técnica" }));

  await waitFor(() =>
    expect(fichaEnviada).toMatchObject({
      insumos: [{ item_id: 20, cantidad: "250", unidad: "g" }],
    }),
  );
});

it("el drawer de editar una ficha muestra cada insumo con su unidad y su costo convertido, aunque el insumo ya no esté en la lista", async () => {
  // La harina no viene en GET /items (por ejemplo, la desactivaron): el drawer usa lo que trae la ficha
  mockItems([]);
  server.use(
    sheetsHandler([
        {
          ...FICHA,
          nombre: "Pan",
          insumos: [
            {
              item_id: 20,
              codigo: "P-0020",
              nombre: "Harina en kilos",
              cantidad: "250.0000",
              unidad: "g",
              unidad_insumo: "kg",
              costo_unitario: "4000.00",
            },
          ],
        },
      ]),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Pan")).closest("tr") as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog", { name: /editar ficha técnica/i });

  expect(within(drawer).getByRole("cell", { name: "250 g" })).toBeInTheDocument();
  // 250 g de una harina de 4.000 el kg = 1.000
  expect(within(drawer).getByRole("cell", { name: /^1\.000\sCOP$/ })).toBeInTheDocument();
});

// --- Fichas dentro de fichas (historia 7f) ---

const SALSA = {
  ...FICHA,
  id: 5,
  codigo: "F-0005",
  nombre: "Salsa de la casa",
  precio_venta: "9000.00",
  costo: "2000.00",
};
const ADEREZO = { ...SALSA, id: 6, codigo: "F-0006", nombre: "Aderezo", costo: "1000.00" };
const SALSA_INACTIVA = { ...SALSA, id: 7, codigo: "F-0007", nombre: "Salsa vieja", activo: false };
const HAMBURGUESA = {
  ...FICHA,
  id: 8,
  codigo: "F-0008",
  nombre: "Hamburguesa",
  costo: "100.00",
  fichas: [
    {
      ficha_hija_id: 5,
      codigo: "F-0005",
      nombre: "Salsa de la casa",
      cantidad: "0.0500",
      costo_unitario: "2000.00",
    },
  ],
};

async function openSheetDrawer(user: ReturnType<typeof userEvent.setup>, nombre: string) {
  const fila = (await screen.findByText(nombre)).closest("tr") as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /editar/i }));
  return screen.findByRole("dialog", { name: /editar ficha técnica/i });
}

it("al agregar una hija, la ficha solo ofrece fichas activas que no llevan hijas, sin la que se está editando", async () => {
  mockItems([GEL]);
  server.use(
    sheetsHandler([SALSA, ADEREZO, SALSA_INACTIVA, HAMBURGUESA]),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const drawer = await openSheetDrawer(user, "Salsa de la casa");
  const opciones = within(within(drawer).getByLabelText("Ficha"))
    .getAllByRole("option")
    .map((option) => option.textContent);

  // Sin la salsa (es la que se edita), sin la vieja (inactiva) y sin la hamburguesa (lleva hijas)
  expect(opciones).toEqual(["Aderezo"]);
});

it("al agregar una hija, la ficha ofrece también las fichas que pasan de la primera página de 10", async () => {
  // Hasta la historia 7l el selector elige entre todas las fichas, aunque el backend las mande de a 10
  mockItems([GEL]);
  server.use(sheetsHandler(DOCE_FICHAS));
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const drawer = await openSheetDrawer(user, "Ficha 01");
  const opciones = within(within(drawer).getByLabelText("Ficha"))
    .getAllByRole("option")
    .map((option) => option.textContent);

  // Las 11 que no son la que se edita, la 12 incluida
  expect(opciones).toHaveLength(11);
  expect(opciones).toContain("Ficha 12");
});

it("al agregar una ficha hija muestra el costo de su línea y la envía al guardar", async () => {
  let fichaEnviada: Record<string, unknown> = {};
  mockItems([GEL]);
  server.use(
    sheetsHandler([SALSA]),
    http.post(SHEETS_URL, async ({ request }) => {
      fichaEnviada = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...FICHA, nombre: "Hamburguesa" }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await within(dialog).findByRole("option", { name: "Salsa de la casa" });
  await user.type(within(dialog).getByLabelText(/^nombre/i), "Hamburguesa");
  // Desde la historia 3aa no hay insumo elegido de entrada
  await chooseItem(user, dialog, "Insumo", "Gel");
  await user.type(within(dialog).getByLabelText("Cantidad de insumo"), "1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar insumo" }));
  await user.type(within(dialog).getByLabelText("Cantidad de ficha"), "0.05");
  await user.click(within(dialog).getByRole("button", { name: "Agregar ficha" }));

  const fila = within(dialog).getByRole("cell", { name: "Salsa de la casa" }).closest(
    "tr",
  ) as HTMLElement;
  expect(within(fila).getByRole("cell", { name: "Ficha" })).toBeInTheDocument();
  // 0,05 de una salsa que cuesta 2.000 = 100. Su precio de venta (9.000) no cuenta
  expect(within(fila).getByRole("cell", { name: /^100\sCOP$/ })).toBeInTheDocument();
  // 1 gel de 500 + 100 de la salsa
  expect(within(dialog).getByText(/costo de la ficha: 600\sCOP/i)).toBeInTheDocument();

  await user.click(within(dialog).getByRole("button", { name: "Crear ficha técnica" }));
  await waitFor(() =>
    expect(fichaEnviada).toMatchObject({
      fichas: [{ ficha_hija_id: 5, cantidad: "0.05" }],
    }),
  );
});

it("agregar de nuevo una hija que ya está en la ficha reemplaza su cantidad", async () => {
  mockItems([GEL]);
  server.use(sheetsHandler([SALSA]));
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await within(dialog).findByRole("option", { name: "Salsa de la casa" });
  await user.type(within(dialog).getByLabelText("Cantidad de ficha"), "0.05");
  await user.click(within(dialog).getByRole("button", { name: "Agregar ficha" }));
  await user.type(within(dialog).getByLabelText("Cantidad de ficha"), "0.1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar ficha" }));

  expect(within(dialog).getAllByRole("cell", { name: "Salsa de la casa" })).toHaveLength(1);
  expect(within(dialog).getByRole("cell", { name: "0,1" })).toBeInTheDocument();
});

it("deja crear una ficha que solo lleva fichas hijas", async () => {
  mockItems([GEL]);
  server.use(sheetsHandler([SALSA]));
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await within(dialog).findByRole("option", { name: "Salsa de la casa" });
  await user.type(within(dialog).getByLabelText("Cantidad de ficha"), "0.5");
  await user.click(within(dialog).getByRole("button", { name: "Agregar ficha" }));

  expect(
    within(dialog).getByRole("button", { name: "Crear ficha técnica" }),
  ).toBeEnabled();
});

it("el drawer de editar una ficha muestra sus fichas hijas precargadas", async () => {
  let enviado: Record<string, unknown> = {};
  mockItems([GEL]);
  server.use(
    sheetsHandler([SALSA, HAMBURGUESA]),
    http.put(`${SHEETS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(HAMBURGUESA);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const drawer = await openSheetDrawer(user, "Hamburguesa");

  const fila = within(drawer).getByRole("cell", { name: "Salsa de la casa" }).closest(
    "tr",
  ) as HTMLElement;
  expect(within(fila).getByRole("cell", { name: "0,05" })).toBeInTheDocument();
  // 0,05 de una salsa que cuesta 2.000 = 100
  expect(within(fila).getByRole("cell", { name: /^100\sCOP$/ })).toBeInTheDocument();

  // Guardar sin tocar nada vuelve a enviar la hija tal como estaba
  await user.click(within(drawer).getByRole("button", { name: "Guardar" }));
  await waitFor(() =>
    expect(enviado).toMatchObject({
      fichas: [{ ficha_hija_id: 5, cantidad: "0.0500" }],
    }),
  );
});

// --- Código de barras y etiquetas (historia 3f) ---

it("cada producto ofrece Etiquetas, sea insumo o de venta", async () => {
  // Shampoo es insumo y también se vende: así aparece en Productos
  mockItems([HARINA, { ...SHAMPOO, se_vende: true }]);

  renderPage();

  const filaHarina = (await screen.findByText("Harina de trigo")).closest("tr") as HTMLElement;
  const filaShampoo = screen.getByText("Shampoo").closest("tr") as HTMLElement;
  expect(within(filaHarina).getByRole("button", { name: "Etiquetas" })).toBeInTheDocument();
  expect(within(filaShampoo).getByRole("button", { name: "Etiquetas" })).toBeInTheDocument();
});

async function openLabelsDialog(user: ReturnType<typeof userEvent.setup>, nombre: string) {
  const fila = (await screen.findByText(nombre)).closest("tr") as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: "Etiquetas" }));
  return screen.findByRole("dialog", { name: `Etiquetas de ${nombre}` });
}

it("las etiquetas muestran nombre, código y precio con unidad, tantas como copias pida", async () => {
  mockItems([{ ...HARINA, unidad: "kg", unidad_venta: "kg" }]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openLabelsDialog(user, "Harina de trigo");
  const copias = within(dialog).getByLabelText("Copias");

  expect(copias).toHaveValue("1");
  await user.clear(copias);
  await user.type(copias, "3");

  const etiquetas = within(dialog).getAllByRole("listitem");
  expect(etiquetas).toHaveLength(3);
  for (const etiqueta of etiquetas) {
    expect(within(etiqueta).getByText("Harina de trigo")).toBeInTheDocument();
    expect(within(etiqueta).getByText("HAR-001")).toBeInTheDocument();
    expect(within(etiqueta).getByText(/^3\.500\sCOP \/ kg$/)).toBeInTheDocument();
  }
});

it("el código de barras de cada etiqueta lleva el código del producto", async () => {
  // HAR-001 es un código escrito a mano, con letras y guion: Code 128 lo admite tal cual
  mockItems([HARINA]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openLabelsDialog(user, "Harina de trigo");

  const etiqueta = within(dialog).getByRole("listitem");
  const codigoDeBarras = within(etiqueta).getByRole("img", { name: "Código de barras HAR-001" });
  expect(codigoDeBarras.getAttribute("src")).toMatch(/^data:image\/svg\+xml/);
});

it("Imprimir abre el diálogo de impresión del navegador", async () => {
  // jsdom no imprime: se reemplaza window.print (API del navegador) solo para ver que se llama
  const imprimir = vi.spyOn(window, "print").mockImplementation(() => {});
  mockItems([HARINA]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openLabelsDialog(user, "Harina de trigo");
  await user.click(within(dialog).getByRole("button", { name: "Imprimir" }));

  expect(imprimir).toHaveBeenCalledOnce();
  imprimir.mockRestore();
});

it("si el código tiene tildes o ñ, avisa que no cabe en un código de barras y no deja imprimir", async () => {
  mockItems([{ ...HARINA, codigo: "AZÚCAR-01", nombre: "Azúcar" }]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openLabelsDialog(user, "Azúcar");

  expect(
    within(dialog).getByText(
      "Este código tiene caracteres que no caben en un código de barras (tildes o ñ). Cámbialo para imprimir su etiqueta.",
    ),
  ).toBeInTheDocument();
  expect(within(dialog).queryByRole("img", { name: /código de barras/i })).not.toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Imprimir" })).toBeDisabled();
});

// --- Costo por contenido (historia 3s) ---

// Un shampoo de 250 ml que costó $19.000: el ml cuesta $76 (lo calcula el backend)
const SHAMPOO_250_ML = {
  ...HARINA,
  id: 30,
  codigo: "P-0030",
  nombre: "Shampoo de frasco",
  unidad: "ml",
  contenido: "250.0000",
  presentacion: "",
  costo: "19000.00",
  costo_unidad: "76.0000",
  unidad_venta: "ml",
  costo_unidad_venta: "76.0000",
  se_vende: false,
  es_insumo: true,
};

it("por empaque, las preguntas dicen el nombre del empaque y lo de hoy va en presentaciones", async () => {
  let enviado: Record<string, unknown> = {};
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...SHAMPOO_250_ML, ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText("Nombre"), "Jabón líquido");
  await user.selectOptions(
    within(dialog).getByLabelText("¿Cómo lo compras?"),
    "Empaque (botella, rollo, caja…)",
  );
  await user.type(within(dialog).getByLabelText("Nombre del empaque"), "botella");
  await user.selectOptions(within(dialog).getByLabelText("Unidad del empaque"), "ml");
  await user.type(within(dialog).getByLabelText("¿Cuánto trae cada botella?"), "120");
  await user.type(within(dialog).getByLabelText("¿Cuánto te cuesta cada botella?"), "6000");
  await user.type(within(dialog).getByLabelText("Precio de venta por botella"), "12000");
  await user.type(within(dialog).getByLabelText("¿Cuánto tienes hoy? (en botellas)"), "12");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  // 12 botellas viajan como 12 presentaciones: los 1.440 ml los calcula el backend
  expect(enviado).toMatchObject({
    presentacion: "botella",
    unidad: "ml",
    contenido: "120",
    costo: "6000",
    unidad_venta: "presentacion",
    precio_venta: "12000",
    cantidad_inicial: "12",
    unidad_inicial: "presentacion",
  });
});

it("las preguntas cambian con el nombre del empaque: rollo", async () => {
  mockItems([]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await user.selectOptions(
    within(dialog).getByLabelText("¿Cómo lo compras?"),
    "Empaque (botella, rollo, caja…)",
  );
  // Sin nombre todavía, se pregunta por «empaque»
  expect(within(dialog).getByLabelText("¿Cuánto trae cada empaque?")).toBeInTheDocument();
  await user.type(within(dialog).getByLabelText("Nombre del empaque"), "rollo");

  expect(within(dialog).getByLabelText("¿Cuánto trae cada rollo?")).toBeInTheDocument();
  expect(within(dialog).getByLabelText("¿Cuánto te cuesta cada rollo?")).toBeInTheDocument();
  expect(within(dialog).getByLabelText("¿Cuánto tienes hoy? (en rollos)")).toBeInTheDocument();
  expect(
    within(dialog).getByText("Lo que dice la etiqueta o la factura. Ej: 120 ml, 50 m, 25 kg"),
  ).toBeInTheDocument();
});

it("por empaque, el nombre y cuánto trae llegan vacíos y no deja guardar sin ellos", async () => {
  let creados = 0;
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, () => {
      creados += 1;
      return HttpResponse.json(SHAMPOO_250_ML, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.selectOptions(
    within(dialog).getByLabelText("¿Cómo lo compras?"),
    "Empaque (botella, rollo, caja…)",
  );
  const empaque = within(dialog).getByLabelText("Nombre del empaque");
  const contenido = within(dialog).getByLabelText(/cuánto trae/i);
  expect(empaque).toHaveValue("");
  expect(contenido).toHaveValue("");
  await user.type(within(dialog).getByLabelText("Nombre"), "Shampoo de frasco");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  expect(empaque).toBeRequired();
  expect(contenido).toBeRequired();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(creados).toBe(0);
});

it("la tabla muestra el costo como se escribió, con su contenido", async () => {
  mockItems([{ ...SHAMPOO_250_ML, se_vende: true }]);

  renderPage();

  expect(
    await screen.findByRole("cell", { name: /^19\.000\sCOP · 250 ml$/ }),
  ).toBeInTheDocument();
});

it("un producto de antes con contenido distinto de 1 se edita por empaque, con el nombre vacío para completarlo", async () => {
  let enviado: Record<string, unknown> = {};
  mockItems([{ ...SHAMPOO_250_ML, se_vende: true }]);
  server.use(
    http.patch(`${ITEMS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...SHAMPOO_250_ML, se_vende: true, ...enviado });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  await screen.findByRole("heading", { name: /editar producto/i });

  const compra = screen.getByLabelText("¿Cómo lo compras?");
  expect(compra).toHaveValue("empaque");
  expect(compra).toBeDisabled();
  expect(screen.getByLabelText("Unidad del empaque")).toHaveValue("ml");
  expect(screen.getByLabelText("Unidad del empaque")).toBeDisabled();
  expect(screen.getByLabelText("Nombre del empaque")).toHaveValue("");
  expect(screen.getByLabelText("¿Cuánto trae cada empaque?")).toHaveValue("250");
  expect(screen.getByLabelText(/cuánto te cuesta/i)).toHaveValue("19000.00");
  await user.type(screen.getByLabelText("Nombre del empaque"), "frasco");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(enviado).toHaveProperty("nombre"));
  expect(enviado).toMatchObject({ presentacion: "frasco", contenido: "250" });
  expect(enviado).not.toHaveProperty("unidad");
});

it("el costo de la línea de un insumo usa el costo de una unidad", async () => {
  mockItems([SHAMPOO_250_ML]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await chooseItem(user, dialog, "Insumo", "Shampoo de frasco");
  await user.type(within(dialog).getByLabelText("Cantidad de insumo"), "10");
  await user.click(within(dialog).getByRole("button", { name: "Agregar insumo" }));

  // 10 ml de un shampoo de $76 el ml = $760 (no $190.000)
  expect(within(dialog).getByRole("cell", { name: /^760\sCOP$/ })).toBeInTheDocument();
  expect(within(dialog).getByText(/costo de la ficha: 760\sCOP/i)).toBeInTheDocument();
});

// --- Proteger una ficha que esta dentro de otra (historia 7h) ---

it("desactivar una ficha que otra lleva muestra el mensaje del backend y deja el diálogo abierto", async () => {
  const mensaje =
    "No se puede desactivar Salsa de la casa porque la ficha tecnica Hamburguesa la esta utilizando";
  mockItems([]);
  server.use(
    sheetsHandler([SALSA]),
    http.patch(`${SHEETS_URL}/:id`, () =>
      HttpResponse.json({ error: "business_error", message: mensaje }, { status: 422 }),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  await user.click(await screen.findByRole("button", { name: "Desactivar" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Desactivar" }));

  expect(await within(dialog).findByText(mensaje)).toBeInTheDocument();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  expect(screen.getByText("Salsa de la casa")).toBeInTheDocument();
});

it("eliminar una ficha que otra lleva muestra el mensaje del backend y deja el diálogo abierto", async () => {
  const mensaje =
    "No se puede eliminar Salsa de la casa porque la ficha tecnica Hamburguesa la esta utilizando. Primero quitala de esa ficha";
  mockItems([]);
  server.use(
    sheetsHandler([SALSA]),
    http.delete(`${SHEETS_URL}/:id`, () =>
      HttpResponse.json({ error: "business_error", message: mensaje }, { status: 422 }),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Salsa de la casa")).closest("tr") as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(await within(dialog).findByText(mensaje)).toBeInTheDocument();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
});

// --- Activar una ficha solo si su receta esta activa (historia 7i) ---

const MENSAJE_RECETA_INACTIVA =
  "No se puede activar Hamburguesa porque lleva insumos o fichas inactivas: Salsa de la casa";

// La hamburguesa esta inactiva. El primer intento de activarla falla; los siguientes funcionan.
function mockHamburguesaInactiva() {
  let ficha = { ...HAMBURGUESA, activo: false };
  let intentos = 0;
  mockItems([]);
  server.use(
    sheetsHandler(() => [ficha]),
    http.patch(`${SHEETS_URL}/:id`, async ({ request }) => {
      intentos += 1;
      if (intentos === 1) {
        return HttpResponse.json(
          { error: "business_error", message: MENSAJE_RECETA_INACTIVA },
          { status: 422 },
        );
      }
      ficha = { ...ficha, ...((await request.json()) as Record<string, unknown>) };
      return HttpResponse.json(ficha);
    }),
  );
}

it("activar una ficha con la receta inactiva muestra el mensaje arriba de la tabla y la deja en Inactivos", async () => {
  mockHamburguesaInactiva();
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  await user.click(await screen.findByRole("button", { name: "Inactivos" }));
  await user.click(await screen.findByRole("button", { name: "Activar" }));

  expect(await screen.findByText(MENSAJE_RECETA_INACTIVA)).toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  expect(screen.getByText("Hamburguesa")).toBeInTheDocument();
});

it("el aviso de activar se reemplaza al volver a intentarlo", async () => {
  // Los dos intentos fallan, con mensajes distintos: el segundo reemplaza al primero
  const segundoMensaje =
    "No se puede activar Hamburguesa porque lleva insumos o fichas inactivas: Gel";
  let intentos = 0;
  mockItems([]);
  server.use(
    sheetsHandler([{ ...HAMBURGUESA, activo: false }]),
    http.patch(`${SHEETS_URL}/:id`, () => {
      intentos += 1;
      return HttpResponse.json(
        {
          error: "business_error",
          message: intentos === 1 ? MENSAJE_RECETA_INACTIVA : segundoMensaje,
        },
        { status: 422 },
      );
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  await user.click(await screen.findByRole("button", { name: "Inactivos" }));
  await user.click(await screen.findByRole("button", { name: "Activar" }));
  await screen.findByText(MENSAJE_RECETA_INACTIVA);
  await user.click(screen.getByRole("button", { name: "Activar" }));

  expect(await screen.findByText(segundoMensaje)).toBeInTheDocument();
  expect(screen.queryByText(MENSAJE_RECETA_INACTIVA)).not.toBeInTheDocument();
});

it("el aviso de activar se borra al cambiar a Activos", async () => {
  mockHamburguesaInactiva();
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  await user.click(await screen.findByRole("button", { name: "Inactivos" }));
  await user.click(await screen.findByRole("button", { name: "Activar" }));
  await screen.findByText(MENSAJE_RECETA_INACTIVA);
  await user.click(screen.getByRole("button", { name: "Activos" }));

  expect(screen.queryByText(MENSAJE_RECETA_INACTIVA)).not.toBeInTheDocument();
});

// --- Ficha tecnica que no se vende (historia 7g) ---

const SALSA_NO_SE_VENDE = { ...SALSA, se_vende: false };

it("la casilla Se vende viene marcada al crear una ficha y al desmarcarla envía se_vende falso", async () => {
  let fichaEnviada: Record<string, unknown> = {};
  mockItems([SHAMPOO]);
  server.use(
    http.post(SHEETS_URL, async ({ request }) => {
      fichaEnviada = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...FICHA, ...fichaEnviada }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await chooseItem(user, dialog, "Insumo", "Shampoo");
  await user.type(within(dialog).getByLabelText(/^nombre/i), "Salsa de la casa");
  await user.type(within(dialog).getByLabelText("Cantidad de insumo"), "1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar insumo" }));
  const seVende = within(dialog).getByRole("checkbox", { name: "Se vende" });
  expect(seVende).toBeChecked();
  await user.click(within(dialog).getByText("Se vende"));
  await user.click(within(dialog).getByRole("button", { name: "Crear ficha técnica" }));

  await waitFor(() => expect(fichaEnviada).toMatchObject({ se_vende: false }));
});

it("el drawer de editar una ficha precarga Se vende y lo envía al guardar", async () => {
  let enviado: Record<string, unknown> = {};
  mockItems([GEL]);
  server.use(
    sheetsHandler([{ ...FICHA_CON_LINEAS, se_vende: false }]),
    http.put(`${SHEETS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...FICHA_CON_LINEAS, ...enviado });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Corte de pelo para hombre")).closest(
    "tr",
  ) as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog", { name: /editar ficha técnica/i });
  expect(within(drawer).getByRole("checkbox", { name: "Se vende" })).not.toBeChecked();
  await user.click(within(drawer).getByText("Se vende"));
  await user.click(within(drawer).getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(enviado).toMatchObject({ se_vende: true }));
});

it("la fila de una ficha que no se vende la marca No se vende junto al nombre", async () => {
  mockItems([]);
  server.use(sheetsHandler([SALSA_NO_SE_VENDE, FICHA]));

  renderPage();
  await showSheetsTab();
  const salsa = (await screen.findByText("Salsa de la casa")).closest("tr") as HTMLElement;
  const corte = screen.getByText("Corte de pelo para hombre").closest("tr") as HTMLElement;

  expect(within(salsa).getByText("No se vende")).toBeInTheDocument();
  expect(within(corte).queryByText("No se vende")).not.toBeInTheDocument();
});

// --- Codigo de barras y etiqueta de una ficha tecnica (historia 7b) ---

it("una ficha que se vende ofrece Etiquetas con su nombre, el código de barras de F-0001 y su precio sin unidad, tantas como copias pida", async () => {
  mockItems([]);
  server.use(sheetsHandler([FICHA]));
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const dialog = await openLabelsDialog(user, "Corte de pelo para hombre");
  const copias = within(dialog).getByLabelText("Copias");
  await user.clear(copias);
  await user.type(copias, "3");

  const etiquetas = within(dialog).getAllByRole("listitem");
  expect(etiquetas).toHaveLength(3);
  for (const etiqueta of etiquetas) {
    expect(within(etiqueta).getByText("Corte de pelo para hombre")).toBeInTheDocument();
    expect(within(etiqueta).getByText("F-0001")).toBeInTheDocument();
    // Una ficha no tiene unidad: el precio va solo
    expect(within(etiqueta).getByText(/^25\.000\sCOP$/)).toBeInTheDocument();
    expect(
      within(etiqueta).getByRole("img", { name: "Código de barras F-0001" }).getAttribute("src"),
    ).toMatch(/^data:image\/svg\+xml/);
  }
});

it("una ficha que no se vende no ofrece Etiquetas", async () => {
  mockItems([]);
  server.use(
    sheetsHandler([{ ...FICHA, id: 2, codigo: "F-0002", nombre: "Salsa de la casa", se_vende: false }]),
  );

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Salsa de la casa")).closest("tr") as HTMLElement;

  expect(within(fila).queryByRole("button", { name: "Etiquetas" })).not.toBeInTheDocument();
});

// --- Eliminar una ficha con borrado logico (historia 7d) ---

it("el diálogo de eliminar una ficha dice que los recibos viejos la conservan", async () => {
  mockItems([]);
  server.use(sheetsHandler([FICHA]));
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const fila = (await screen.findByText("Corte de pelo para hombre")).closest("tr") as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");

  expect(
    within(dialog).getByText(
      "¿Seguro que quieres eliminar Corte de pelo para hombre? Dejará de aparecer en tus listas, pero los recibos viejos la conservan. Podrás restaurarla desde «Restaurar productos».",
    ),
  ).toBeInTheDocument();
  expect(within(dialog).queryByText(/no se puede deshacer/i)).not.toBeInTheDocument();
});

it("con fichas hijas, la casilla Se vende queda marcada y bloqueada, y se libera al quitarlas", async () => {
  mockItems([GEL]);
  server.use(sheetsHandler([SALSA]));
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await within(dialog).findByRole("option", { name: "Salsa de la casa" });
  const seVende = within(dialog).getByRole("checkbox", { name: "Se vende" });
  await user.click(within(dialog).getByText("Se vende"));
  expect(seVende).not.toBeChecked();
  await user.type(within(dialog).getByLabelText("Cantidad de ficha"), "0.05");
  await user.click(within(dialog).getByRole("button", { name: "Agregar ficha" }));

  // Una padre siempre se vende (historia 7g): el formulario no deja la combinación prohibida
  expect(seVende).toBeChecked();
  expect(seVende).toBeDisabled();
  expect(
    within(dialog).getByText("Una ficha que lleva otras fichas siempre se vende"),
  ).toBeInTheDocument();

  const fila = within(dialog).getByRole("cell", { name: "Salsa de la casa" }).closest(
    "tr",
  ) as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: "Quitar" }));

  expect(seVende).toBeEnabled();
});

// ---------- Código del fabricante obligatorio (historia 3w) ----------

it("al marcar «No trae código de barras», el campo del código se vacía y queda deshabilitado", async () => {
  mockItems([]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  const campo = within(dialog).getByLabelText("Código de barras del fabricante");
  await user.type(campo, "7702004003508");
  await user.click(within(dialog).getByRole("checkbox", { name: "No trae código de barras" }));

  expect(campo).toHaveValue("");
  expect(campo).toBeDisabled();
});

it("crear con la casilla marcada envía sin_codigo_fabricante true", async () => {
  let enviado: Record<string, unknown> | null = null;
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...HARINA, ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/nombre/i), "Harina a granel");
  await user.click(within(dialog).getByRole("checkbox", { name: "No trae código de barras" }));
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(enviado).toMatchObject({ codigo_fabricante: "", sin_codigo_fabricante: true });
});

it("editar un producto marcado abre con la casilla marcada y el campo deshabilitado", async () => {
  mockItems([{ ...HARINA, codigo_fabricante: "", sin_codigo_fabricante: true }]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog");

  expect(
    within(drawer).getByRole("checkbox", { name: "No trae código de barras" }),
  ).toBeChecked();
  expect(within(drawer).getByLabelText("Código de barras del fabricante")).toBeDisabled();
});

it("si el backend rechaza el producto por no tener ni código ni casilla, el formulario muestra el mensaje", async () => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message:
            "El codigo de barras del fabricante es obligatorio, o marca que no trae codigo de barras",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/nombre/i), "Gaseosa");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  expect(
    await within(dialog).findByText(
      "El codigo de barras del fabricante es obligatorio, o marca que no trae codigo de barras",
    ),
  ).toBeInTheDocument();
});

// ---------- Código del fabricante en la etiqueta (historia 3x) ----------

const GASEOSA = {
  ...HARINA,
  id: 5,
  codigo: "P0005",
  codigo_fabricante: "7702004003508",
  nombre: "Gaseosa",
};

// Los códigos de barras de las etiquetas, en el orden en que salen
function codigosDeEtiquetas(dialog: HTMLElement) {
  return within(dialog)
    .getAllByRole("listitem")
    .map((etiqueta) => within(etiqueta).getByRole("img").getAttribute("alt"));
}

it("un producto con código del fabricante pide las copias de cada etiqueta y salen separadas, con el mismo formato, primero las de Caleb", async () => {
  mockItems([GASEOSA]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openLabelsDialog(user, "Gaseosa");
  const caleb = within(dialog).getByLabelText("Copias con código de Caleb");
  const fabricante = within(dialog).getByLabelText("Copias con código del fabricante");
  // Las del fabricante abren en 0: solo sale lo que se pide (code review del módulo)
  expect(caleb).toHaveValue("1");
  expect(fabricante).toHaveValue("0");
  await user.clear(caleb);
  await user.type(caleb, "2");
  await user.clear(fabricante);
  await user.type(fabricante, "3");

  expect(codigosDeEtiquetas(dialog)).toEqual([
    "Código de barras P0005",
    "Código de barras P0005",
    "Código de barras 7702004003508",
    "Código de barras 7702004003508",
    "Código de barras 7702004003508",
  ]);
  const etiquetas = within(dialog).getAllByRole("listitem");
  // La del fabricante tiene el mismo formato: nombre, código escrito y precio
  expect(within(etiquetas[0]).getByText("P0005")).toBeInTheDocument();
  expect(within(etiquetas[4]).getByText("Gaseosa")).toBeInTheDocument();
  expect(within(etiquetas[4]).getByText("7702004003508")).toBeInTheDocument();
  expect(within(etiquetas[4]).getByText(/^3\.500\sCOP \/ und$/)).toBeInTheDocument();
});

it("se pueden pedir solo las etiquetas del fabricante, con 0 de Caleb", async () => {
  mockItems([GASEOSA]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openLabelsDialog(user, "Gaseosa");
  await user.clear(within(dialog).getByLabelText("Copias con código de Caleb"));
  await user.type(within(dialog).getByLabelText("Copias con código de Caleb"), "0");
  await user.clear(within(dialog).getByLabelText("Copias con código del fabricante"));
  await user.type(within(dialog).getByLabelText("Copias con código del fabricante"), "1");

  expect(codigosDeEtiquetas(dialog)).toEqual(["Código de barras 7702004003508"]);
  expect(within(dialog).getByRole("button", { name: "Imprimir" })).toBeEnabled();
});

it("un producto sin código del fabricante tiene un solo campo Copias, como antes", async () => {
  mockItems([HARINA]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openLabelsDialog(user, "Harina de trigo");

  expect(within(dialog).getByLabelText("Copias")).toHaveValue("1");
  expect(
    within(dialog).queryByLabelText("Copias con código del fabricante"),
  ).not.toBeInTheDocument();
  expect(codigosDeEtiquetas(dialog)).toEqual(["Código de barras HAR-001"]);
});

it("la etiqueta de una ficha técnica sigue con un solo campo Copias", async () => {
  mockItems([]);
  server.use(sheetsHandler([FICHA]));
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const dialog = await openLabelsDialog(user, "Corte de pelo para hombre");

  expect(within(dialog).getByLabelText("Copias")).toHaveValue("1");
  expect(
    within(dialog).queryByLabelText("Copias con código del fabricante"),
  ).not.toBeInTheDocument();
  expect(codigosDeEtiquetas(dialog)).toEqual(["Código de barras F-0001"]);
});

// --- Cómo se vende (historia 3y) ---

// Jabón por botella de 240 ml: cuesta $25.000 la botella y se vende a $50.000 la botella
const JABON = {
  ...HARINA,
  id: 40,
  codigo: "P0040",
  nombre: "Jabón líquido",
  unidad: "ml",
  contenido: "240.0000",
  presentacion: "botella",
  costo: "25000.00",
  costo_unidad: "104.1667",
  unidad_venta: "presentacion",
  costo_unidad_venta: "25000.0000",
  precio_venta: "50000.00",
};

async function openCreateWithPackage(
  user: ReturnType<typeof userEvent.setup>,
  empaque: string,
  unidad: string,
) {
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.selectOptions(within(dialog).getByLabelText("¿Cómo lo compras?"), "empaque");
  await user.type(within(dialog).getByLabelText("Nombre del empaque"), empaque);
  await user.selectOptions(within(dialog).getByLabelText("Unidad del empaque"), unidad);
  return dialog;
}

function capturePost() {
  const captured: { body: Record<string, unknown> } = { body: {} };
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([]),
    http.post(ITEMS_URL, async ({ request }) => {
      captured.body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...JABON, ...captured.body }, { status: 201 });
    }),
  );
  return captured;
}

it("«¿Cómo lo vendes?» arranca igual a como se compra", async () => {
  mockItems([]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openCreateWithPackage(user, "botella", "ml");
  const venta = within(dialog).getByLabelText("¿Cómo lo vendes?");
  expect(venta).toHaveValue("presentacion");
  expect(within(venta).getByRole("option", { selected: true })).toHaveTextContent("Por botella");

  await user.selectOptions(within(dialog).getByLabelText("¿Cómo lo compras?"), "Metro (m)");
  expect(within(dialog).getByLabelText("¿Cómo lo vendes?")).toHaveValue("m");
});

it("«¿Cómo lo vendes?» ofrece el empaque y las unidades de su familia", async () => {
  mockItems([]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openCreateWithPackage(user, "botella", "ml");

  const opciones = within(within(dialog).getByLabelText("¿Cómo lo vendes?"))
    .getAllByRole("option")
    .map((option) => option.textContent);
  expect(opciones).toEqual(["Por botella", "Por mililitro", "Por litro"]);
});

it("vendido por botella, el precio dice «por botella» y se envía la unidad de venta en presentaciones", async () => {
  const captured = capturePost();
  const user = userEvent.setup();

  renderPage();
  const dialog = await openCreateWithPackage(user, "botella", "ml");
  await user.type(within(dialog).getByLabelText("Nombre"), "Jabón líquido");
  await user.type(within(dialog).getByLabelText("¿Cuánto trae cada botella?"), "240");
  await user.type(within(dialog).getByLabelText("¿Cuánto te cuesta cada botella?"), "25000");
  await user.type(within(dialog).getByLabelText("Precio de venta por botella"), "50000");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  await waitFor(() =>
    expect(captured.body).toMatchObject({
      unidad: "ml",
      contenido: "240",
      unidad_venta: "presentacion",
      precio_venta: "50000",
    }),
  );
});

it("la tela comprada por rollo y vendida por metro envía la unidad de venta en metros", async () => {
  const captured = capturePost();
  const user = userEvent.setup();

  renderPage();
  const dialog = await openCreateWithPackage(user, "rollo", "m");
  await user.type(within(dialog).getByLabelText("Nombre"), "Tela antifluido");
  await user.type(within(dialog).getByLabelText("¿Cuánto trae cada rollo?"), "50");
  await user.selectOptions(within(dialog).getByLabelText("¿Cómo lo vendes?"), "Por metro");
  await user.type(within(dialog).getByLabelText("Precio de venta por metro"), "15000");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  await waitFor(() =>
    expect(captured.body).toMatchObject({
      unidad: "m",
      presentacion: "rollo",
      unidad_venta: "m",
      precio_venta: "15000",
    }),
  );
});

it("al editar un producto de antes, «¿Cómo lo vendes?» está en su unidad y se puede cambiar", async () => {
  let enviado: Record<string, unknown> = {};
  // Un producto de antes de la 3y: se vende por ml, a su precio por ml
  const VIEJO = { ...JABON, unidad_venta: "ml", precio_venta: "210.00" };
  mockItems([VIEJO]);
  server.use(
    http.patch(`${ITEMS_URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...VIEJO, ...enviado });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  await screen.findByRole("heading", { name: /editar producto/i });
  expect(screen.getByLabelText("¿Cómo lo vendes?")).toHaveValue("ml");
  expect(screen.getByLabelText("Precio de venta por mililitro")).toHaveValue("210.00");

  await user.selectOptions(screen.getByLabelText("¿Cómo lo vendes?"), "Por botella");
  await user.clear(screen.getByLabelText("Precio de venta por botella"));
  await user.type(screen.getByLabelText("Precio de venta por botella"), "50000");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(enviado).toHaveProperty("nombre"));
  expect(enviado).toMatchObject({ unidad_venta: "presentacion", precio_venta: "50000" });
});

it("la etiqueta muestra el precio por botella", async () => {
  mockItems([{ ...JABON, se_vende: true }]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openLabelsDialog(user, "Jabón líquido");

  expect(within(dialog).getByText(/^50\.000\sCOP \/ botella$/)).toBeInTheDocument();
});

// --- Existencias en compra y en venta (historia 3y) ---

it("la tabla de Productos muestra las existencias en lo que se compra y en lo que se vende", async () => {
  // Tela: se compra por rollo de 50 m y se vende por metro; hay 2 rollos = 100 m
  mockItems([
    {
      ...JABON,
      id: 41,
      codigo: "P0041",
      nombre: "Tela antifluido",
      unidad: "m",
      contenido: "50.0000",
      presentacion: "rollo",
      unidad_venta: "m",
      se_vende: true,
      existencias: "100.0000",
      existencias_compra: "2.00",
      existencias_venta: "100.00",
    },
  ]);

  renderPage();

  expect(await screen.findByRole("columnheader", { name: "Existencias (compra)" })).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Existencias (venta)" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "2 rollos" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "100 m" })).toBeInTheDocument();
});

it("las existencias que no dan exacto se ven con dos decimales", async () => {
  // 2.650 ml en botellas de 240 ml
  mockItems([
    {
      ...JABON,
      se_vende: true,
      existencias: "2650.0000",
      existencias_compra: "11.04",
      existencias_venta: "11.04",
    },
  ]);

  renderPage();

  expect(await screen.findAllByRole("cell", { name: "11,04 botellas" })).toHaveLength(2);
});

// Historia 8l: avisar de un producto parecido al crear uno
const HARINA_P0012 = { ...HARINA, id: 12, codigo: "P0012", nombre: "Harina" };
const AVISO_PARECIDO = "Ya tienes con un nombre parecido:";

it("al crear un producto, escribir «harina de trigo» avisa que ya tiene «Harina · P0012», y guardar igual lo crea", async () => {
  let enviado: Record<string, unknown> | null = null;
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([HARINA_P0012]),
    http.post(ITEMS_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ...HARINA, id: 13, codigo: "P0013", ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText("Nombre"), "harina de trigo");

  // El aviso sale cuando se deja de escribir (historia 3ac)
  expect(await within(dialog).findByText(AVISO_PARECIDO)).toBeInTheDocument();
  expect(within(dialog).getByText("Harina · P0012")).toBeInTheDocument();

  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));
  await waitFor(() => expect(enviado).toMatchObject({ nombre: "harina de trigo" }));
});

it("al crear un insumo en Insumos, escribir «harina de trigo» muestra el mismo aviso", async () => {
  mockItems([{ ...HARINA_P0012, se_vende: false, es_insumo: true }]);
  const user = userEvent.setup();

  renderWithProviders([{ path: "/", element: <ItemsPage kind="supplies" /> }]);
  await user.click(await screen.findByRole("button", { name: "Crear insumo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nombre"), "harina de trigo");

  expect(await within(dialog).findByText(AVISO_PARECIDO)).toBeInTheDocument();
  expect(within(dialog).getByText("Harina · P0012")).toBeInTheDocument();
});

it("con «Harina» inactiva y «Azúcar», escribir «harina» avisa «Harina · P0012 (inactivo)» y no muestra «Azúcar»", async () => {
  mockItems([
    { ...HARINA_P0012, activo: false },
    { ...HARINA, id: 20, codigo: "P0020", nombre: "Azúcar" },
  ]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nombre"), "harina");

  expect(await within(dialog).findByText("Harina · P0012 (inactivo)")).toBeInTheDocument();
  expect(within(dialog).queryByText(/Azúcar/)).not.toBeInTheDocument();
});

it("el aviso ignora las tildes: «azucar morena» encuentra «Azúcar»", async () => {
  mockItems([{ ...HARINA, id: 20, codigo: "P0020", nombre: "Azúcar" }]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nombre"), "azucar morena");

  expect(await within(dialog).findByText("Azúcar · P0020")).toBeInTheDocument();
});

it("una palabra de menos de 3 letras en común no avisa: con «Pan de queso», escribir «Té de limón» no muestra aviso", async () => {
  const peticiones = itemsConPeticiones([
    { ...HARINA, id: 30, codigo: "P0030", nombre: "Pan de queso" },
  ]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nombre"), "Té de limón");

  // Se le preguntó al backend (lleva «limón») y no encontró nada en común de 3 letras o más
  await waitFor(() =>
    expect(peticiones.some((params) => params.get("parecido") === "Té de limón")).toBe(true),
  );
  expect(within(dialog).queryByText(AVISO_PARECIDO)).not.toBeInTheDocument();
});

it("si lo escrito no tiene ninguna palabra de 3 letras o más, ni siquiera le pregunta al backend", async () => {
  const peticiones = itemsConPeticiones([{ ...HARINA, id: 30, codigo: "P0030", nombre: "Pan" }]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nombre"), "de x");
  await delay(500);

  expect(peticiones.some((params) => params.has("parecido"))).toBe(false);
  expect(within(dialog).queryByText(AVISO_PARECIDO)).not.toBeInTheDocument();
});

it("al editar un producto no hay aviso, aunque otro tenga un nombre parecido, ni se le pregunta al backend", async () => {
  const peticiones = itemsConPeticiones([HARINA_P0012, HARINA]);
  const user = userEvent.setup();

  renderPage();
  const fila = await screen.findByRole("row", { name: /Harina de trigo/ });
  await user.click(within(fila).getByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog");
  await delay(500);

  expect(within(drawer).getByDisplayValue("Harina de trigo")).toBeInTheDocument();
  expect(within(drawer).queryByText(AVISO_PARECIDO)).not.toBeInTheDocument();
  expect(peticiones.some((params) => params.has("parecido"))).toBe(false);
});

// ---------- paginación y búsqueda en el backend (historia 3z) ----------

function producto(id: number, nombre: string, extra: Partial<typeof HARINA> = {}) {
  return { ...HARINA, id, codigo: `P${String(id).padStart(4, "0")}`, nombre, ...extra };
}

const PAGINA_1 = Array.from({ length: 10 }, (_, index) =>
  producto(index + 1, `Producto ${String(index + 1).padStart(2, "0")}`),
);
const PAGINA_2 = [producto(11, "Producto 11"), producto(12, "Producto 12")];

// El backend simulado: responde la página que se le pide de 12 productos y guarda las
// peticiones de la tabla (las que traen `page`), para revisar qué parámetros mandó la pantalla.
function paginatedItems() {
  const peticiones: URLSearchParams[] = [];
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    http.get(ITEMS_URL, ({ request }) => {
      const params = new URL(request.url).searchParams;
      peticiones.push(params);
      const items = params.get("page") === "2" ? PAGINA_2 : PAGINA_1;
      return HttpResponse.json({ items, total: 12 });
    }),
  );
  return peticiones;
}

it("muestra la página de productos que manda el backend y el total", async () => {
  const peticiones = paginatedItems();

  renderPage();

  expect(await screen.findByText("Producto 01")).toBeInTheDocument();
  expect(screen.getByText("Producto 10")).toBeInTheDocument();
  expect(screen.getByText("Mostrando 1–10 de 12")).toBeInTheDocument();
  expect(peticiones[0].get("page")).toBe("1");
  expect(peticiones[0].get("pantalla")).toBe("productos");
  expect(peticiones[0].get("activo")).toBe("true");
});

it("al cambiar de página pide esa página y muestra sus productos", async () => {
  const peticiones = paginatedItems();
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Producto 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));

  expect(await screen.findByText("Producto 11")).toBeInTheDocument();
  expect(screen.queryByText("Producto 01")).not.toBeInTheDocument();
  expect(peticiones.at(-1)?.get("page")).toBe("2");
});

it("al buscar le pide la búsqueda al backend desde la página 1, al terminar de escribir", async () => {
  const peticiones = paginatedItems();
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Producto 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));
  await screen.findByText("Producto 11");
  await user.type(screen.getByLabelText("Buscar producto"), "harina");

  await waitFor(() => expect(peticiones.at(-1)?.get("search")).toBe("harina"));
  expect(peticiones.at(-1)?.get("page")).toBe("1");
  // Una sola petición con búsqueda: no una por letra
  expect(peticiones.filter((params) => params.has("search"))).toHaveLength(1);
});

it("al pasar a Inactivos pide los inactivos desde la página 1", async () => {
  const peticiones = paginatedItems();
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Producto 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));
  await screen.findByText("Producto 11");
  await user.click(screen.getByRole("button", { name: "Inactivos" }));

  await waitFor(() => expect(peticiones.at(-1)?.get("activo")).toBe("false"));
  expect(peticiones.at(-1)?.get("page")).toBe("1");
});

it("si la página de productos llega vacía, muestra la última que existe", async () => {
  // Pasa al eliminar el único producto de la última página: la página 2 ya no existe.
  let eliminado = false;
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    http.get(ITEMS_URL, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const page = params.get("page");
      if (eliminado) {
        return HttpResponse.json({ items: page === "1" ? PAGINA_1 : [], total: 10 });
      }
      return HttpResponse.json({ items: page === "2" ? [PAGINA_2[0]] : PAGINA_1, total: 11 });
    }),
    http.delete(`${ITEMS_URL}/:id`, () => {
      eliminado = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Producto 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));
  await screen.findByText("Producto 11");
  await user.click(screen.getByRole("button", { name: /^eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(await screen.findByText("Producto 01")).toBeInTheDocument();
  expect(screen.getByText("Mostrando 1–10 de 10")).toBeInTheDocument();
});

it("Insumos le pide al backend la pantalla de insumos", async () => {
  const peticiones = paginatedItems();

  renderWithProviders([{ path: "/", element: <ItemsPage kind="supplies" /> }]);

  await screen.findByText("Producto 01");
  expect(peticiones[0].get("pantalla")).toBe("insumos");
});

it("no ofrece elegir cuántos ver por página ni «Filtrar por uso»", async () => {
  paginatedItems();

  renderPage();
  await screen.findByText("Producto 01");

  expect(screen.queryByRole("combobox", { name: /por página/i })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Filtrar por uso")).not.toBeInTheDocument();
});

it("la pestaña «Fichas técnicas» muestra las fichas y la de productos no las muestra", async () => {
  paginatedItems();
  server.use(sheetsHandler([FICHA]));
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Producto 01");
  expect(screen.queryByText("Corte de pelo para hombre")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Fichas técnicas" }));

  expect(await screen.findByText("Corte de pelo para hombre")).toBeInTheDocument();
  expect(screen.queryByText("Producto 01")).not.toBeInTheDocument();
});

// ---------- la pestaña «Fichas técnicas» pagina y busca en el backend (historia 7k) ----------

// Doce fichas: "Ficha 01" ... "Ficha 12". El backend simulado las manda de a 10 y guarda las
// peticiones, para revisar qué parámetros mandó la pantalla.
const DOCE_FICHAS = Array.from({ length: 12 }, (_, index) => ({
  ...FICHA,
  id: index + 1,
  codigo: `F${String(index + 1).padStart(4, "0")}`,
  nombre: `Ficha ${String(index + 1).padStart(2, "0")}`,
}));

function paginatedSheets(fichas: unknown[] = DOCE_FICHAS) {
  const peticiones: URLSearchParams[] = [];
  mockItems([]);
  server.use(sheetsHandler(fichas, (params) => peticiones.push(params)));
  return peticiones;
}

it("la pestaña de fichas muestra la primera página de 10 que manda el backend y el total", async () => {
  const peticiones = paginatedSheets();

  renderPage();
  await showSheetsTab();

  expect(await screen.findByText("Ficha 01")).toBeInTheDocument();
  expect(screen.getByText("Ficha 10")).toBeInTheDocument();
  expect(screen.queryByText("Ficha 11")).not.toBeInTheDocument();
  expect(screen.getByText("Mostrando 1–10 de 12")).toBeInTheDocument();
  expect(peticiones.at(-1)?.get("page")).toBe("1");
  expect(peticiones.at(-1)?.get("activo")).toBe("true");
});

it("en la pestaña de fichas, al buscar le pide la búsqueda al backend desde la página 1", async () => {
  const peticiones = paginatedSheets();
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  await screen.findByText("Ficha 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));
  await screen.findByText("Ficha 11");
  await user.type(screen.getByLabelText("Buscar producto"), "ficha 1");

  await waitFor(() => expect(peticiones.at(-1)?.get("search")).toBe("ficha 1"));
  expect(peticiones.at(-1)?.get("page")).toBe("1");
  // Una sola petición con búsqueda: no una por letra
  expect(peticiones.filter((params) => params.has("search"))).toHaveLength(1);
});

it("en la pestaña de fichas, al pasar a Inactivos pide las inactivas desde la página 1", async () => {
  const peticiones = paginatedSheets();
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  await screen.findByText("Ficha 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));
  await screen.findByText("Ficha 11");
  await user.click(screen.getByRole("button", { name: "Inactivos" }));

  await waitFor(() => expect(peticiones.at(-1)?.get("activo")).toBe("false"));
  expect(peticiones.at(-1)?.get("page")).toBe("1");
});

// ---------- el producto o insumo se busca escribiendo (historia 3aa) ----------

// Guarda las peticiones a /items, para revisar qué le pidió el selector al backend.
function itemsConPeticiones(items: unknown[]) {
  const peticiones: URLSearchParams[] = [];
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler(items, (params) => peticiones.push(params)),
  );
  return peticiones;
}

it("«Agregar existencias» busca en el backend los de su pantalla, activos e inactivos", async () => {
  const peticiones = itemsConPeticiones([HARINA, AZUCAR]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Agregar existencias" }));
  const dialog = await screen.findByRole("dialog");
  await typeInItem(user, dialog, "Producto", "Harina de trigo");
  // Se elige cuando ya salió la búsqueda completa: sale al dejar de escribir
  await waitFor(() =>
    expect(peticiones.some((params) => params.get("search") === "Harina de trigo")).toBe(true),
  );
  await clickItemOption(user, "Harina de trigo");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "5");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));

  expect(within(dialog).getByRole("cell", { name: "Harina de trigo" })).toBeInTheDocument();
  const delSelector = peticiones.find((params) => params.get("search") === "Harina de trigo");
  expect(delSelector?.get("pantalla")).toBe("productos");
  // «Agregar existencias» ofrece también los inactivos: no filtra por activo
  expect(delSelector?.has("activo")).toBe(false);
});

it("«Insumo» de la ficha busca en el backend los insumos activos y la línea sale con su unidad y su costo", async () => {
  const peticiones = itemsConPeticiones([HARINA_KG]);
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await typeInItem(user, dialog, "Insumo", "Harina en kilos");
  await waitFor(() =>
    expect(peticiones.some((params) => params.get("search") === "Harina en kilos")).toBe(true),
  );
  await clickItemOption(user, "Harina en kilos");
  await user.type(within(dialog).getByLabelText("Cantidad de insumo"), "250");
  await user.selectOptions(
    within(dialog).getByRole("combobox", { name: "Unidad de insumo" }),
    "Gramo (g)",
  );
  await user.click(within(dialog).getByRole("button", { name: "Agregar insumo" }));

  // 250 g de una harina de 4.000 el kg = 1.000
  expect(within(dialog).getByRole("cell", { name: "250 g" })).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: /^1\.000\sCOP$/ })).toBeInTheDocument();
  const delSelector = peticiones.find((params) => params.get("search") === "Harina en kilos");
  expect(delSelector?.get("pantalla")).toBe("insumos");
  expect(delSelector?.get("activo")).toBe("true");
});

it("sin ningún insumo, el selector de la ficha avisa que hay que marcar «Es insumo»", async () => {
  itemsConPeticiones([HARINA]); // se vende, no es insumo
  const user = userEvent.setup();

  renderPage();
  const dialog = await openSheetDialog(user);
  await user.click(within(dialog).getByRole("combobox", { name: "Insumo" }));

  expect(
    await screen.findByText(/no tienes productos marcados como insumo/i),
  ).toBeInTheDocument();
});

// ---------- el aviso de parecidos lo busca el backend (historia 3ac) ----------

it("el aviso le pide al backend los parecidos de productos e insumos, activos e inactivos, al terminar de escribir", async () => {
  const peticiones = itemsConPeticiones([
    { ...HARINA_P0012, activo: false },
    { ...HARINA, id: 20, codigo: "P0020", nombre: "Azúcar" },
  ]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nombre"), "harina");

  expect(await within(dialog).findByText("Harina · P0012 (inactivo)")).toBeInTheDocument();
  expect(within(dialog).queryByText(/Azúcar/)).not.toBeInTheDocument();
  const delAviso = peticiones.filter((params) => params.has("parecido"));
  // Una sola, con lo escrito completo: no una por letra
  expect(delAviso).toHaveLength(1);
  expect(delAviso[0].get("parecido")).toBe("harina");
  expect(delAviso[0].get("pantalla")).toBe("todos");
  // Inactivos también: el aviso no filtra por activo
  expect(delAviso[0].has("activo")).toBe(false);
});

it("con más de 10 parecidos muestra los 10 primeros y cuántos más hay", async () => {
  const doce = Array.from({ length: 12 }, (_, index) =>
    producto(index + 1, `Harina ${String(index + 1).padStart(2, "0")}`),
  );
  itemsConPeticiones(doce);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nombre"), "harina");

  expect(await within(dialog).findByText("Harina 10 · P0010")).toBeInTheDocument();
  expect(within(dialog).queryByText("Harina 11 · P0011")).not.toBeInTheDocument();
  expect(within(dialog).getByText("y 2 más con un nombre parecido")).toBeInTheDocument();
});
