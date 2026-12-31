import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, vi } from "vitest";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { chooseItem, itemsHandler } from "../../../shared/test/itemHelpers";
import { server } from "../../../shared/test/server";
import { ItemsPage } from "./ItemsPage";

// Pruebas de la imagen de la ficha técnica (historia 7c). Van en un archivo aparte porque reemplazan el
// recorte: jsdom no carga imágenes ni dibuja en un <canvas>, igual que en las pruebas de la empresa.
vi.mock("react-easy-crop", async () => {
  const { useEffect } = await import("react");
  const area = { x: 0, y: 0, width: 100, height: 100 };
  function CropperFalso({
    onCropComplete,
  }: {
    onCropComplete: (a: typeof area, b: typeof area) => void;
  }) {
    useEffect(() => {
      onCropComplete(area, area);
    }, [onCropComplete]);
    return <div />;
  }
  return { default: CropperFalso };
});

// El recorte sale como WebP y el original es PNG: del archivo que sale de jsdom solo sobrevive su
// tipo al llegar a MSW (ni nombre ni contenido), y con él se distingue cuál de los dos viajó.
vi.mock("../../../shared/lib/cropImage", () => ({
  cropImage: vi.fn(
    async (_src: string, _area: unknown, nombre: string) =>
      new File(["recortado"], nombre, { type: "image/webp" }),
  ),
}));

const SHEETS_URL = "/api/v1/technical-sheets";
const TAXES_URL = "/api/v1/taxes";

const SIN_IMPUESTO = { id: 1, nombre: "Sin impuesto", porcentaje: "0.00", activo: true };

// Un insumo que no se vende: sirve para armar la ficha y no aparece en la tabla de Productos
const GEL = {
  id: 10,
  codigo: "P-0010",
  nombre: "Gel",
  unidad: "und",
  contenido: "1.0000",
  presentacion: "",
  costo: "1000.00",
  costo_unidad: "1000.0000",
  unidad_venta: "und",
  costo_unidad_venta: "1000.0000",
  precio_venta: "0.00",
  impuesto_id: 1,
  se_vende: false,
  es_insumo: true,
  activo: true,
  imagen_ruta: "",
  existencias: "10.0000", existencias_compra: "10.0000", existencias_venta: "10.0000",
};

const FICHA = {
  id: 1,
  codigo: "F-0001",
  nombre: "Corte de pelo",
  precio_venta: "25000.00",
  impuesto_id: 1,
  se_vende: true,
  activo: true,
  imagen_ruta: "",
  costo: "1000.00",
  insumos: [
    {
      item_id: 10,
      codigo: "P-0010",
      nombre: "Gel",
      cantidad: "1.0000",
      unidad: "und",
      unidad_insumo: "und",
      costo_unitario: "1000.0000",
    },
  ],
  servicios: [],
  fichas: [],
};

const FICHA_CON_IMAGEN = {
  ...FICHA,
  imagen_ruta: "empresas/panaderia-luna-1/fichas/1-abc.webp",
};

beforeEach(() => {
  server.use(
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO])),
    itemsHandler([GEL]),
    http.get("/api/v1/services", () => HttpResponse.json([])),
  );
});

function renderPage() {
  renderWithProviders([{ path: "/", element: <ItemsPage /> }]);
}

function imagen() {
  return new File(["original"], "corte.png", { type: "image/png" });
}

// Elige la imagen en el campo y confirma el recorte.
async function chooseAndCrop(user: ReturnType<typeof userEvent.setup>, container: HTMLElement) {
  await user.upload(within(container).getByLabelText(/^imagen$/i), imagen());
  const recorte = await screen.findByRole("dialog", { name: "Recortar imagen" });
  await user.click(within(recorte).getByRole("button", { name: "Recortar" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Recortar imagen" })).not.toBeInTheDocument(),
  );
}

// Abre «Crear ficha técnica» y la arma con nombre y 1 de gel, lista para guardar.
async function fillNewSheet(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Crear ficha técnica" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear ficha técnica" });
  await chooseItem(user, dialog, "Insumo", "Gel");
  await user.type(within(dialog).getByLabelText(/^nombre/i), "Corte de pelo");
  await user.type(within(dialog).getByLabelText("Cantidad de insumo"), "1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar insumo" }));
  return dialog;
}

async function openEditSheet(user: ReturnType<typeof userEvent.setup>) {
  const fila = (await screen.findByText("Corte de pelo")).closest("tr") as HTMLElement;
  await user.click(within(fila).getByRole("button", { name: /editar/i }));
  return screen.findByRole("dialog", { name: /editar ficha técnica/i });
}


// Desde la historia 3z las fichas técnicas se ven en su propia pestaña de Productos.
async function showSheetsTab() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Fichas técnicas" }));
}

it("al crear una ficha con imagen, la recorta y la sube después de crearla", async () => {
  const pedidos: string[] = [];
  let imagenSubida: string | null = null;
  server.use(
    http.get(SHEETS_URL, () => HttpResponse.json([])),
    http.post(SHEETS_URL, () => {
      pedidos.push("crear");
      return HttpResponse.json({ ...FICHA, id: 7 }, { status: 201 });
    }),
    http.put(`${SHEETS_URL}/7/image`, async ({ request }) => {
      pedidos.push("imagen");
      imagenSubida = await request.text();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const dialog = await fillNewSheet(user);
  await chooseAndCrop(user, dialog);
  await user.click(within(dialog).getByRole("button", { name: "Crear ficha técnica" }));

  await waitFor(() => expect(pedidos).toEqual(["crear", "imagen"]));
  expect(imagenSubida).toContain("Content-Type: image/webp");
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Crear ficha técnica" })).not.toBeInTheDocument(),
  );
});

it("si la imagen falla al crear, la ficha queda creada y avisa que se guardó pero la imagen no", async () => {
  let fichas: (typeof FICHA)[] = [];
  server.use(
    http.get(SHEETS_URL, () => HttpResponse.json(fichas)),
    http.post(SHEETS_URL, () => {
      fichas = [FICHA];
      return HttpResponse.json(FICHA, { status: 201 });
    }),
    http.put(`${SHEETS_URL}/1/image`, () =>
      HttpResponse.json(
        { error: "business_error", message: "La imagen está dañada y no se puede abrir" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const dialog = await fillNewSheet(user);
  await chooseAndCrop(user, dialog);
  await user.click(within(dialog).getByRole("button", { name: "Crear ficha técnica" }));

  expect(
    await screen.findByText(
      "La ficha se guardó, pero la imagen no: La imagen está dañada y no se puede abrir",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Crear ficha técnica" })).not.toBeInTheDocument();
  expect(await screen.findByText("Corte de pelo")).toBeInTheDocument();
});

it("al editar una ficha se puede reemplazar la imagen y se sube al guardar", async () => {
  const pedidos: string[] = [];
  server.use(
    http.get(SHEETS_URL, () => HttpResponse.json([FICHA_CON_IMAGEN])),
    http.put(`${SHEETS_URL}/1`, () => {
      pedidos.push("datos");
      return HttpResponse.json(FICHA_CON_IMAGEN);
    }),
    http.put(`${SHEETS_URL}/1/image`, () => {
      pedidos.push("imagen");
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const drawer = await openEditSheet(user);
  await chooseAndCrop(user, drawer);
  await user.click(within(drawer).getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(pedidos).toEqual(["datos", "imagen"]));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: /editar ficha técnica/i })).not.toBeInTheDocument(),
  );
});

it("al editar una ficha se puede quitar la imagen y se borra al guardar", async () => {
  const pedidos: string[] = [];
  server.use(
    http.get(SHEETS_URL, () => HttpResponse.json([FICHA_CON_IMAGEN])),
    http.put(`${SHEETS_URL}/1`, () => {
      pedidos.push("datos");
      return HttpResponse.json(FICHA_CON_IMAGEN);
    }),
    http.delete(`${SHEETS_URL}/1/image`, () => {
      pedidos.push("quitar");
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await showSheetsTab();
  const drawer = await openEditSheet(user);
  expect(within(drawer).getByRole("img", { name: "Imagen de Corte de pelo" })).toBeInTheDocument();
  await user.click(within(drawer).getByRole("button", { name: "Quitar imagen" }));
  await user.click(within(drawer).getByRole("button", { name: "Guardar" }));

  await waitFor(() => expect(pedidos).toEqual(["datos", "quitar"]));
});

it("la tabla muestra la miniatura de la ficha con imagen y nada si no tiene", async () => {
  server.use(
    http.get(SHEETS_URL, () =>
      HttpResponse.json([
        FICHA_CON_IMAGEN,
        { ...FICHA, id: 2, codigo: "F-0002", nombre: "Barba" },
      ]),
    ),
  );

  renderPage();
  await showSheetsTab();

  const filaCorte = (await screen.findByText("Corte de pelo")).closest("tr") as HTMLElement;
  const filaBarba = screen.getByText("Barba").closest("tr") as HTMLElement;
  const miniatura = within(filaCorte).getByRole("img", { name: "Imagen de Corte de pelo" });
  expect(miniatura.getAttribute("src")).toContain("/technical-sheets/1/image?v=");
  expect(within(filaBarba).queryByRole("img")).not.toBeInTheDocument();
});

it("el aviso de que la imagen de la ficha no se guardó se borra al abrir otra vez Crear ficha técnica", async () => {
  let fichas: (typeof FICHA)[] = [];
  server.use(
    http.get(SHEETS_URL, () => HttpResponse.json(fichas)),
    http.post(SHEETS_URL, () => {
      fichas = [FICHA];
      return HttpResponse.json(FICHA, { status: 201 });
    }),
    http.put(`${SHEETS_URL}/1/image`, () =>
      HttpResponse.json(
        { error: "business_error", message: "La imagen está dañada y no se puede abrir" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();
  const aviso = "La ficha se guardó, pero la imagen no: La imagen está dañada y no se puede abrir";

  renderPage();
  const dialog = await fillNewSheet(user);
  await chooseAndCrop(user, dialog);
  await user.click(within(dialog).getByRole("button", { name: "Crear ficha técnica" }));
  await screen.findByText(aviso);
  await user.click(screen.getByRole("button", { name: "Crear ficha técnica" }));

  expect(screen.queryByText(aviso)).not.toBeInTheDocument();
});
