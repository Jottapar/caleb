import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { beforeEach } from "vitest";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { ItemsPage } from "./ItemsPage";

// Pruebas de restaurar un producto soft eliminado (historia 3n). Van en un archivo aparte porque
// ItemsPage.test.tsx ya es muy largo.
const ITEMS_URL = "/api/v1/items";
const DELETED_URL = "/api/v1/items/deleted";
const TAXES_URL = "/api/v1/taxes";
const SHEETS_URL = "/api/v1/technical-sheets";
const SHEETS_DELETED_URL = "/api/v1/technical-sheets/deleted";

const SIN_IMPUESTO = { id: 1, nombre: "Sin impuesto", porcentaje: "0.00", activo: true };

const HARINA = {
  id: 1,
  codigo: "HAR-001",
  nombre: "Harina de trigo",
  unidad: "kg",
  contenido: "1.0000",
  presentacion: "",
  costo: "2000.00",
  costo_unidad: "2000.0000",
  unidad_venta: "kg",
  costo_unidad_venta: "2000.0000",
  precio_venta: "3500.00",
  impuesto_id: 1,
  se_vende: true,
  es_insumo: false,
  activo: true,
  imagen_ruta: "",
  existencias: "10.0000", existencias_compra: "10.0000", existencias_venta: "10.0000",
};

// Un producto soft eliminado, con existencias en kilos
const AZUCAR_ELIMINADO = {
  ...HARINA,
  id: 8,
  codigo: "AZU-001",
  nombre: "Azúcar",
  existencias: "2.5000", existencias_compra: "2.5000", existencias_venta: "2.5000",
};

beforeEach(() => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    http.get("/api/v1/technical-sheets", () => HttpResponse.json([])),
    // Las fichas eliminadas también salen en «Restaurar productos» (historia 7j)
    http.get(SHEETS_DELETED_URL, () => HttpResponse.json([])),
    http.get("/api/v1/services", () => HttpResponse.json([])),
  );
});

function renderPage() {
  renderWithProviders([{ path: "/", element: <ItemsPage /> }]);
}

it("«Restaurar productos» abre la lista de soft eliminados con código, nombre y existencias con su unidad", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    http.get(DELETED_URL, () => HttpResponse.json([AZUCAR_ELIMINADO])),
  );
  const user = userEvent.setup();

  renderPage();
  // El botón va junto a «Agregar existencias», con los demás botones de la pantalla
  const acciones = (await screen.findByRole("button", { name: "Agregar existencias" }))
    .parentElement as HTMLElement;
  await user.click(within(acciones).getByRole("button", { name: "Restaurar productos" }));

  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  expect(await within(dialog).findByRole("cell", { name: "AZU-001" })).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: "Azúcar" })).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: "2,5 kg" })).toBeInTheDocument();
  // Solo los soft eliminados: el producto activo no aparece en la lista
  expect(within(dialog).queryByText("Harina de trigo")).not.toBeInTheDocument();
});

it("restaurar un producto lo saca de la lista de soft eliminados y vuelve a la tabla", async () => {
  let activos = [HARINA];
  let eliminados = [AZUCAR_ELIMINADO];
  let restaurado: string | null = null;
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json(activos)),
    http.get(DELETED_URL, () => HttpResponse.json(eliminados)),
    http.post(`${ITEMS_URL}/:id/restore`, ({ params }) => {
      restaurado = String(params.id);
      activos = [...activos, AZUCAR_ELIMINADO];
      eliminados = [];
      return HttpResponse.json(AZUCAR_ELIMINADO);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));
  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  await user.click(await within(dialog).findByRole("button", { name: "Restaurar" }));

  // Sale de la lista de soft eliminados…
  expect(await within(dialog).findByText("No tienes productos soft eliminados.")).toBeInTheDocument();
  expect(restaurado).toBe("8");
  // …y vuelve a la tabla de Productos
  expect(await screen.findByText("Azúcar")).toBeInTheDocument();
});

it("sin productos soft eliminados, el diálogo dice que no hay ninguno", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    http.get(DELETED_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));

  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  expect(await within(dialog).findByText("No tienes productos soft eliminados.")).toBeInTheDocument();
  expect(within(dialog).queryByRole("button", { name: "Restaurar" })).not.toBeInTheDocument();
});

it("mientras carga la lista de soft eliminados, muestra el cargando", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    // Nunca responde: la lista se queda cargando
    http.get(DELETED_URL, async () => {
      await delay("infinite");
      return HttpResponse.json([]);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));

  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  expect(dialog.querySelector(".chakra-spinner")).toBeInTheDocument();
  expect(within(dialog).queryByText("No tienes productos soft eliminados.")).not.toBeInTheDocument();
});

it("si la lista de soft eliminados no carga, muestra el error", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    http.get(DELETED_URL, () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));

  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  expect(
    await within(dialog).findByText(
      "No pudimos cargar tus productos soft eliminados. Intenta de nuevo.",
    ),
  ).toBeInTheDocument();
});

it("si no queda ningún producto, «Restaurar productos» sigue disponible", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([])),
    http.get(DELETED_URL, () => HttpResponse.json([AZUCAR_ELIMINADO])),
  );
  const user = userEvent.setup();

  renderPage();
  expect(await screen.findByText(/no tienes productos registrados/i)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Restaurar productos" }));

  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  expect(await within(dialog).findByRole("cell", { name: "Azúcar" })).toBeInTheDocument();
});

// ── Insumos (historia 3r) ──────────────────────────────────────────────────────

function renderSupplies() {
  renderWithProviders([{ path: "/", element: <ItemsPage kind="supplies" /> }]);
}

// Eliminados de las dos clases: uno solo de venta, uno solo insumo y uno con las dos marcas
const PAN_ELIMINADO = { ...HARINA, id: 20, codigo: "PAN-1", nombre: "Pan", se_vende: true, es_insumo: false };
const LEVADURA_ELIMINADA = { ...HARINA, id: 21, codigo: "LEV-1", nombre: "Levadura", se_vende: false, es_insumo: true };
const AGUA_ELIMINADA = { ...HARINA, id: 22, codigo: "AGU-1", nombre: "Agua", se_vende: true, es_insumo: true };

it("«Restaurar insumos» abre la lista de insumos soft eliminados y al restaurar uno vuelve a la tabla de Insumos", async () => {
  let activos: (typeof HARINA)[] = [];
  let eliminados = [PAN_ELIMINADO, LEVADURA_ELIMINADA];
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json(activos)),
    http.get(DELETED_URL, () => HttpResponse.json(eliminados)),
    http.post(`${ITEMS_URL}/:id/restore`, () => {
      activos = [LEVADURA_ELIMINADA];
      eliminados = [PAN_ELIMINADO];
      return HttpResponse.json(LEVADURA_ELIMINADA);
    }),
  );
  const user = userEvent.setup();

  renderSupplies();
  await user.click(await screen.findByRole("button", { name: "Restaurar insumos" }));
  const dialog = await screen.findByRole("dialog", { name: "Insumos soft eliminados" });
  expect(await within(dialog).findByRole("cell", { name: "Levadura" })).toBeInTheDocument();
  expect(within(dialog).queryByRole("cell", { name: "Pan" })).not.toBeInTheDocument();

  await user.click(within(dialog).getByRole("button", { name: "Restaurar" }));

  await waitFor(() =>
    expect(within(dialog).queryByRole("cell", { name: "Levadura" })).not.toBeInTheDocument(),
  );
  await user.click(within(dialog).getByRole("button", { name: /cerrar/i }));
  expect(await screen.findByText("Levadura")).toBeInTheDocument();
});

it("«Restaurar productos» lista solo los eliminados que se venden, y un ítem con las dos marcas sale en las dos listas", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([])),
    http.get(DELETED_URL, () =>
      HttpResponse.json([PAN_ELIMINADO, LEVADURA_ELIMINADA, AGUA_ELIMINADA]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));
  let dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  expect(await within(dialog).findByRole("cell", { name: "Pan" })).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: "Agua" })).toBeInTheDocument();
  expect(within(dialog).queryByRole("cell", { name: "Levadura" })).not.toBeInTheDocument();
  cleanup();

  renderSupplies();
  await user.click(await screen.findByRole("button", { name: "Restaurar insumos" }));
  dialog = await screen.findByRole("dialog", { name: "Insumos soft eliminados" });
  expect(await within(dialog).findByRole("cell", { name: "Levadura" })).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: "Agua" })).toBeInTheDocument();
  expect(within(dialog).queryByRole("cell", { name: "Pan" })).not.toBeInTheDocument();
});

it("al eliminar desde Insumos, la confirmación dice que se restaura desde «Restaurar insumos»", async () => {
  const levadura = { ...LEVADURA_ELIMINADA };
  server.use(http.get(ITEMS_URL, () => HttpResponse.json([levadura])));
  const user = userEvent.setup();

  renderSupplies();
  const fila = (await screen.findByText("Levadura")).closest("tr")!;
  await user.click(within(fila).getByRole("button", { name: "Eliminar" }));
  const dialog = await screen.findByRole("alertdialog");

  expect(within(dialog).getByText(/podrás restaurarlo desde «restaurar insumos»/i)).toBeInTheDocument();
});

it("sin insumos soft eliminados, el diálogo dice que no hay ninguno", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([])),
    // Hay un eliminado, pero es solo de venta: en Insumos no cuenta
    http.get(DELETED_URL, () => HttpResponse.json([PAN_ELIMINADO])),
  );
  const user = userEvent.setup();

  renderSupplies();
  await user.click(await screen.findByRole("button", { name: "Restaurar insumos" }));

  const dialog = await screen.findByRole("dialog", { name: "Insumos soft eliminados" });
  expect(await within(dialog).findByText("No tienes insumos soft eliminados.")).toBeInTheDocument();
});

it("si no queda ningún insumo, «Restaurar insumos» sigue disponible", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([])),
    http.get(DELETED_URL, () => HttpResponse.json([LEVADURA_ELIMINADA])),
  );
  const user = userEvent.setup();

  renderSupplies();
  expect(await screen.findByText(/no tienes insumos registrados/i)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Restaurar insumos" }));

  const dialog = await screen.findByRole("dialog", { name: "Insumos soft eliminados" });
  expect(await within(dialog).findByRole("cell", { name: "Levadura" })).toBeInTheDocument();
});

it("si la lista de insumos soft eliminados no carga, el error habla de insumos", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([])),
    http.get(DELETED_URL, () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();

  renderSupplies();
  await user.click(await screen.findByRole("button", { name: "Restaurar insumos" }));

  const dialog = await screen.findByRole("dialog", { name: "Insumos soft eliminados" });
  expect(
    await within(dialog).findByText("No pudimos cargar tus insumos soft eliminados. Intenta de nuevo."),
  ).toBeInTheDocument();
});

// --- Restaurar una ficha tecnica soft eliminada (historia 7j) ---

const CORTE_ELIMINADO = {
  id: 3,
  codigo: "F-0003",
  nombre: "Corte de pelo",
  precio_venta: "25000.00",
  impuesto_id: 1,
  se_vende: true,
  activo: true,
  imagen_ruta: "",
  costo: "8000.00",
  insumos: [],
  servicios: [],
  fichas: [],
};

it("«Restaurar productos» también lista las fichas eliminadas, sin existencias, y restaurarla la devuelve a la tabla", async () => {
  let fichas: (typeof CORTE_ELIMINADO)[] = [];
  let eliminadas = [CORTE_ELIMINADO];
  let restaurada: string | null = null;
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    http.get(DELETED_URL, () => HttpResponse.json([AZUCAR_ELIMINADO])),
    http.get(SHEETS_URL, () => HttpResponse.json(fichas)),
    http.get(SHEETS_DELETED_URL, () => HttpResponse.json(eliminadas)),
    http.post(`${SHEETS_URL}/:id/restore`, ({ params }) => {
      restaurada = String(params.id);
      fichas = [CORTE_ELIMINADO];
      eliminadas = [];
      return HttpResponse.json(CORTE_ELIMINADO);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));
  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  const fila = (await within(dialog).findByText("Corte de pelo")).closest("tr") as HTMLElement;
  expect(within(fila).getByText("F-0003")).toBeInTheDocument();
  expect(within(fila).getByText("—")).toBeInTheDocument();
  // El producto eliminado sigue en la lista, junto a la ficha
  expect(within(dialog).getByText("Azúcar")).toBeInTheDocument();
  await user.click(within(fila).getByRole("button", { name: "Restaurar" }));

  await waitFor(() => expect(within(dialog).queryByText("Corte de pelo")).not.toBeInTheDocument());
  expect(restaurada).toBe("3");
  await user.click(within(dialog).getByRole("button", { name: "Cerrar" }));
  expect(await screen.findByText("Corte de pelo")).toBeInTheDocument();
});

it("si restaurar una ficha falla, el diálogo muestra el mensaje del backend", async () => {
  const mensaje =
    "No se puede restaurar Corte de pelo porque lleva cosas eliminadas: Gel. Restauralas primero";
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    http.get(DELETED_URL, () => HttpResponse.json([])),
    http.get(SHEETS_DELETED_URL, () => HttpResponse.json([CORTE_ELIMINADO])),
    http.post(`${SHEETS_URL}/:id/restore`, () =>
      HttpResponse.json({ error: "business_error", message: mensaje }, { status: 422 }),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));
  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  await user.click(await within(dialog).findByRole("button", { name: "Restaurar" }));

  expect(await within(dialog).findByText(mensaje)).toBeInTheDocument();
  expect(within(dialog).getByText("Corte de pelo")).toBeInTheDocument();
});

it("si las fichas eliminadas no cargan, los productos eliminados se siguen mostrando", async () => {
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    http.get(DELETED_URL, () => HttpResponse.json([AZUCAR_ELIMINADO])),
    http.get(SHEETS_DELETED_URL, () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));
  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });

  expect(await within(dialog).findByText("Azúcar")).toBeInTheDocument();
  expect(
    await within(dialog).findByText("No pudimos cargar tus fichas técnicas soft eliminadas. Intenta de nuevo."),
  ).toBeInTheDocument();
});

it("el error de restaurar una ficha se borra al restaurar otra cosa", async () => {
  const mensaje =
    "No se puede restaurar Corte de pelo porque lleva cosas eliminadas: Azúcar. Restauralas primero";
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    http.get(DELETED_URL, () => HttpResponse.json([AZUCAR_ELIMINADO])),
    http.get(SHEETS_DELETED_URL, () => HttpResponse.json([CORTE_ELIMINADO])),
    http.post(`${SHEETS_URL}/:id/restore`, () =>
      HttpResponse.json({ error: "business_error", message: mensaje }, { status: 422 }),
    ),
    http.post(`${ITEMS_URL}/:id/restore`, () => HttpResponse.json(AZUCAR_ELIMINADO)),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar productos" }));
  const dialog = await screen.findByRole("dialog", { name: "Productos soft eliminados" });
  const filaCorte = (await within(dialog).findByText("Corte de pelo")).closest("tr") as HTMLElement;
  await user.click(within(filaCorte).getByRole("button", { name: "Restaurar" }));
  await within(dialog).findByText(mensaje);
  const filaAzucar = within(dialog).getByText("Azúcar").closest("tr") as HTMLElement;
  await user.click(within(filaAzucar).getByRole("button", { name: "Restaurar" }));

  await waitFor(() => expect(within(dialog).queryByText(mensaje)).not.toBeInTheDocument());
});
