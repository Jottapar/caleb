import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach } from "vitest";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { ItemsPage } from "./ItemsPage";

// Pruebas de la pantalla de Insumos (historia 3k). Es la misma página que Productos, con
// kind="supplies". Van en un archivo aparte porque ItemsPage.test.tsx ya es muy largo.
const ITEMS_URL = "/api/v1/items";
const SHEETS_URL = "/api/v1/technical-sheets";
const TAXES_URL = "/api/v1/taxes";

const SIN_IMPUESTO = { id: 1, nombre: "Sin impuesto", porcentaje: "0.00", activo: true };

const BASE = {
  unidad: "und",
  contenido: "1.0000",
  presentacion: "",
  costo: "1000.00",
  costo_unidad: "1000.0000",
  unidad_venta: "und",
  costo_unidad_venta: "1000.0000",
  precio_venta: "2000.00",
  impuesto_id: 1,
  activo: true,
  imagen_ruta: "",
};
const PAN = { ...BASE, id: 1, codigo: "P-1", nombre: "Pan", se_vende: true, es_insumo: false, existencias: "3.0000", existencias_compra: "3.0000", existencias_venta: "3.0000" };
const HARINA = { ...BASE, id: 2, codigo: "P-2", nombre: "Harina", se_vende: false, es_insumo: true, existencias: "5.0000", existencias_compra: "5.0000", existencias_venta: "5.0000" };
const AGUA = { ...BASE, id: 3, codigo: "P-3", nombre: "Agua", se_vende: true, es_insumo: true, existencias: "7.0000", existencias_compra: "7.0000", existencias_venta: "7.0000" };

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
};

beforeEach(() => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    http.get(SHEETS_URL, () => HttpResponse.json([FICHA])),
    http.get("/api/v1/services", () => HttpResponse.json([])),
  );
});

function mockItems(items: unknown[]) {
  server.use(http.get(ITEMS_URL, () => HttpResponse.json(items)));
}

function renderPage() {
  renderWithProviders([{ path: "/", element: <ItemsPage kind="supplies" /> }]);
}

it("Insumos muestra los ítems marcados como insumo con sus existencias, sin fichas ni ítems que solo se venden", async () => {
  mockItems([PAN, HARINA, AGUA]);

  renderPage();

  expect(await screen.findByRole("heading", { name: "Insumos" })).toBeInTheDocument();
  const filaHarina = (await screen.findByText("Harina")).closest("tr")!;
  const filaAgua = screen.getByText("Agua").closest("tr")!;
  expect(filaHarina).toHaveTextContent("5 und");
  expect(filaAgua).toHaveTextContent("7 und");
  expect(screen.queryByText("Pan")).not.toBeInTheDocument();
  expect(screen.queryByText("Corte de pelo para hombre")).not.toBeInTheDocument();
});

it("Insumos no muestra Crear producto, Crear ficha técnica ni Restaurar productos", async () => {
  mockItems([HARINA]);

  renderPage();
  await screen.findByText("Harina");

  expect(screen.queryByRole("button", { name: "Crear producto" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Crear ficha técnica" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Restaurar productos" })).not.toBeInTheDocument();
});

it("cada insumo tiene Editar, Etiquetas, Desactivar y Eliminar, y en Inactivos se puede activar", async () => {
  mockItems([HARINA, { ...AGUA, activo: false }]);
  const user = userEvent.setup();

  renderPage();
  const fila = (await screen.findByText("Harina")).closest("tr")!;
  for (const nombre of ["Editar", "Etiquetas", "Desactivar", "Eliminar"]) {
    expect(within(fila).getByRole("button", { name: nombre })).toBeInTheDocument();
  }

  await user.click(screen.getByRole("button", { name: "Inactivos" }));
  const filaAgua = screen.getByText("Agua").closest("tr")!;
  expect(within(filaAgua).getByRole("button", { name: "Activar" })).toBeInTheDocument();
});

it("Insumos separa Activos e Inactivos", async () => {
  mockItems([HARINA, { ...AGUA, activo: false }]);
  const user = userEvent.setup();

  renderPage();
  expect(await screen.findByText("Harina")).toBeInTheDocument();
  expect(screen.queryByText("Agua")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Inactivos" }));

  expect(screen.getByText("Agua")).toBeInTheDocument();
  expect(screen.queryByText("Harina")).not.toBeInTheDocument();
});

it("Insumos busca por nombre y no tiene filtro de uso", async () => {
  mockItems([HARINA, AGUA]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Harina");
  expect(screen.queryByLabelText(/filtrar por uso/i)).not.toBeInTheDocument();

  await user.type(screen.getByRole("searchbox"), "agu");

  expect(screen.getByText("Agua")).toBeInTheDocument();
  expect(screen.queryByText("Harina")).not.toBeInTheDocument();
});

it("los textos de Insumos hablan de insumos, no de productos", async () => {
  mockItems([HARINA]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Harina");
  await user.type(screen.getByLabelText("Buscar insumo"), "zzz");
  expect(screen.getByText("Ningún insumo coincide con el filtro.")).toBeInTheDocument();

  await user.clear(screen.getByLabelText("Buscar insumo"));
  await user.click(screen.getByRole("button", { name: "Inactivos" }));
  expect(screen.getByText("No tienes insumos inactivos.")).toBeInTheDocument();
});

it("Insumos pagina igual que Productos", async () => {
  mockItems(
    Array.from({ length: 23 }, (_, index) => ({
      ...HARINA,
      id: index + 1,
      codigo: `P-${index + 1}`,
      nombre: `Insumo ${String(index + 1).padStart(2, "0")}`,
    })),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Insumo 01");
  expect(screen.getByText("Mostrando 1–10 de 23")).toBeInTheDocument();
  expect(screen.getByLabelText("Insumos por página")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Página 3" }));

  expect(screen.getByText("Insumo 21")).toBeInTheDocument();
  expect(screen.queryByText("Insumo 01")).not.toBeInTheDocument();
  expect(screen.getByText("Mostrando 21–23 de 23")).toBeInTheDocument();
});

it("el carrito de Insumos solo ofrece insumos, y al confirmar la tabla muestra las existencias nuevas", async () => {
  let items = [PAN, HARINA, AGUA];
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json(items)),
    http.post(`${ITEMS_URL}/stock-movements/bulk`, async ({ request }) => {
      const { lineas } = (await request.json()) as {
        lineas: { item_id: number; cantidad: string }[];
      };
      // Harina tenía 5 y se le suman 4: el servidor responde 9
      items = items.map((item) =>
        item.id === lineas[0].item_id ? { ...item, existencias: "9.0000", existencias_compra: "9.0000", existencias_venta: "9.0000" } : item,
      );
      return HttpResponse.json(items);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Agregar existencias" }));
  const dialog = await screen.findByRole("dialog");
  const opciones = within(within(dialog).getByLabelText("Insumo"))
    .getAllByRole("option")
    .map((opcion) => opcion.textContent);
  expect(opciones).toEqual(["Harina", "Agua"]);

  await user.selectOptions(within(dialog).getByLabelText("Insumo"), "Harina");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "4");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.click(within(dialog).getByRole("button", { name: "Actualizar existencias" }));

  const filaHarina = (await screen.findByText("Harina")).closest("tr")!;
  await waitFor(() => expect(filaHarina).toHaveTextContent("9 und"));
});

it("Insumos carga aunque falle la lista de fichas técnicas, porque no la usa", async () => {
  mockItems([HARINA]);
  server.use(http.get(SHEETS_URL, () => HttpResponse.json({}, { status: 500 })));

  renderPage();

  expect(await screen.findByText("Harina")).toBeInTheDocument();
  expect(screen.queryByText(/no pudimos cargar/i)).not.toBeInTheDocument();
});

it("sin ningún insumo, Insumos dice que no hay insumos registrados", async () => {
  mockItems([PAN]);

  renderPage();

  expect(
    await screen.findByText("No tienes insumos registrados todavía."),
  ).toBeInTheDocument();
});

// Crear devuelve lo enviado y lo suma a la lista, para que la tabla lo muestre al recargarse.
function mockCreate(inicial: unknown[]) {
  const enviado: { body: Record<string, unknown> | null } = { body: null };
  let items = inicial;
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json(items)),
    http.post(ITEMS_URL, async ({ request }) => {
      enviado.body = (await request.json()) as Record<string, unknown>;
      const creado = { ...BASE, id: 99, codigo: "P-99", existencias: "0", existencias_compra: "0", existencias_venta: "0", ...enviado.body };
      items = [...items, creado];
      return HttpResponse.json(creado, { status: 201 });
    }),
  );
  return enviado;
}

it("Crear insumo abre su ventana con También se vende sin marcar, envía solo la marca de insumo y lo muestra en Insumos", async () => {
  const enviado = mockCreate([HARINA]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear insumo" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear insumo" });
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  expect(
    within(dialog).getByRole("checkbox", { name: "También se vende" }),
  ).not.toBeChecked();
  await user.type(within(dialog).getByLabelText(/nombre/i), "Levadura");
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("Levadura")).toBeInTheDocument();
  expect(enviado.body).toMatchObject({ es_insumo: true, se_vende: false });
});

it("al marcar También se vende, el insumo se crea con las dos marcas", async () => {
  const enviado = mockCreate([HARINA]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear insumo" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear insumo" });
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/nombre/i), "Levadura");
  await user.click(within(dialog).getByText("También se vende"));
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("Levadura")).toBeInTheDocument();
  expect(enviado.body).toMatchObject({ es_insumo: true, se_vende: true });
});

// Editar devuelve el ítem con los cambios y los deja en la lista, para que la tabla se recargue.
function mockPatch(inicial: Record<string, unknown>[]) {
  let items = inicial;
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json(items)),
    http.patch(`${ITEMS_URL}/:id`, async ({ request, params }) => {
      const cambios = (await request.json()) as Record<string, unknown>;
      items = items.map((item) =>
        item.id === Number(params.id) ? { ...item, ...cambios } : item,
      );
      return HttpResponse.json(items.find((item) => item.id === Number(params.id)));
    }),
  );
}

it("editar en Insumos abre Editar insumo, y al quitarle Es insumo a un ítem que se vende sale de la tabla", async () => {
  mockPatch([HARINA, AGUA]);
  const user = userEvent.setup();

  renderPage();
  const fila = (await screen.findByText("Agua")).closest("tr")!;
  await user.click(within(fila).getByRole("button", { name: "Editar" }));
  const drawer = await screen.findByRole("dialog", { name: "Editar insumo" });
  await user.click(within(drawer).getByText("Es insumo"));
  await user.click(within(drawer).getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(screen.queryByText("Agua")).not.toBeInTheDocument());
  expect(screen.getByText("Harina")).toBeInTheDocument();
});

it("desactivar en Insumos dice que dejará de verse en Insumos, y si una ficha lo usa la confirmación queda abierta con el mensaje", async () => {
  mockItems([HARINA]);
  server.use(
    http.patch(`${ITEMS_URL}/:id`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message:
            "No se puede desactivar Harina porque la ficha técnica Pan de bono lo está utilizando.",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  const fila = (await screen.findByText("Harina")).closest("tr")!;
  await user.click(within(fila).getByRole("button", { name: "Desactivar" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(/dejará de verse en insumos/i)).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Desactivar" }));

  expect(
    await within(dialog).findByText(
      "No se puede desactivar Harina porque la ficha técnica Pan de bono lo está utilizando.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("alertdialog")).toBeInTheDocument();
});

it("eliminar en Insumos: si una ficha lo usa se ve el mensaje que la nombra, y si no, sale de la tabla", async () => {
  let items = [HARINA, AGUA];
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json(items)),
    http.delete(`${ITEMS_URL}/:id`, ({ params }) => {
      // Harina la usa una ficha; Agua no
      if (Number(params.id) === HARINA.id) {
        return HttpResponse.json(
          {
            error: "business_error",
            message: "No se puede eliminar Harina porque la ficha técnica Pan de bono lo está utilizando.",
          },
          { status: 422 },
        );
      }
      items = items.filter((item) => item.id !== Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const filaHarina = (await screen.findByText("Harina")).closest("tr")!;
  await user.click(within(filaHarina).getByRole("button", { name: "Eliminar" }));
  let dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Eliminar" }));
  expect(
    await within(dialog).findByText(
      "No se puede eliminar Harina porque la ficha técnica Pan de bono lo está utilizando.",
    ),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: /cancelar/i }));

  const filaAgua = screen.getByText("Agua").closest("tr")!;
  await user.click(within(filaAgua).getByRole("button", { name: "Eliminar" }));
  dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Eliminar" }));

  await waitFor(() => expect(screen.queryByText("Agua")).not.toBeInTheDocument());
  expect(screen.getByText("Harina")).toBeInTheDocument();
});

it("si guardar o eliminar falla sin mensaje del servidor, el error genérico habla del insumo", async () => {
  mockItems([HARINA]);
  server.use(
    http.patch(`${ITEMS_URL}/:id`, () => HttpResponse.json({}, { status: 500 })),
    http.delete(`${ITEMS_URL}/:id`, () => HttpResponse.json({}, { status: 500 })),
  );
  const user = userEvent.setup();

  renderPage();
  const fila = (await screen.findByText("Harina")).closest("tr")!;
  await user.click(within(fila).getByRole("button", { name: "Editar" }));
  const drawer = await screen.findByRole("dialog", { name: "Editar insumo" });
  await user.click(within(drawer).getByRole("button", { name: /guardar/i }));
  expect(
    await within(drawer).findByText("No se pudo guardar el insumo. Intenta de nuevo."),
  ).toBeInTheDocument();
  // El panel no tiene botón de cancelar: se cierra con Escape
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  await user.click(within(fila).getByRole("button", { name: "Eliminar" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Eliminar" }));
  expect(
    await within(dialog).findByText("No se pudo eliminar el insumo. Intenta de nuevo."),
  ).toBeInTheDocument();
});

it("un insumo con código del fabricante también ofrece sus dos etiquetas, separadas (historia 3x)", async () => {
  mockItems([{ ...HARINA, codigo_fabricante: "7702004003508" }]);
  const user = userEvent.setup();

  renderPage();
  const fila = (await screen.findByText("Harina")).closest("tr") as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: "Etiquetas" }));
  const dialog = await screen.findByRole("dialog", { name: "Etiquetas de Harina" });

  expect(within(dialog).getByLabelText("Copias con código de Caleb")).toHaveValue("1");
  expect(within(dialog).getByLabelText("Copias con código del fabricante")).toHaveValue("0");
  await user.type(within(dialog).getByLabelText("Copias con código del fabricante"), "{backspace}1");
  const etiquetas = within(dialog).getAllByRole("listitem");
  expect(etiquetas.map((etiqueta) => within(etiqueta).getByRole("img").getAttribute("alt"))).toEqual([
    "Código de barras P-2",
    "Código de barras 7702004003508",
  ]);
});

it("en Insumos, un insumo que no se vende muestra «—» en las existencias de venta", async () => {
  // Harina solo es insumo: no tiene existencias de venta que mostrar
  mockItems([{ ...HARINA, existencias_compra: "5.00", existencias_venta: "5.00" }]);

  renderPage();

  const fila = (await screen.findByRole("cell", { name: "Harina" })).closest("tr") as HTMLElement;
  expect(within(fila).getByRole("cell", { name: "5 und" })).toBeInTheDocument();
  expect(within(fila).getByRole("cell", { name: "—" })).toBeInTheDocument();
});
