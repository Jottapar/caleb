import { screen, within } from "@testing-library/react";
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

const SIN_IMPUESTO = { id: 1, nombre: "Sin impuesto", porcentaje: "0.00", activo: true };

const HARINA = {
  id: 1,
  codigo: "HAR-001",
  nombre: "Harina de trigo",
  unidad: "kg",
  costo: "2000.00",
  precio_venta: "3500.00",
  impuesto_id: 1,
  se_vende: true,
  es_insumo: false,
  activo: true,
  imagen_ruta: "",
  existencias: "10.0000",
};

// Un producto soft eliminado, con existencias en kilos
const AZUCAR_ELIMINADO = {
  ...HARINA,
  id: 8,
  codigo: "AZU-001",
  nombre: "Azúcar",
  existencias: "2.5000",
};

beforeEach(() => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    http.get("/api/v1/technical-sheets", () => HttpResponse.json([])),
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
