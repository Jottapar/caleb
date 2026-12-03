import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, vi } from "vitest";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { ItemsPage } from "./ItemsPage";

// Pruebas de la imagen del producto (historia 3g). Van en un archivo aparte porque reemplazan el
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

const ITEMS_URL = "/api/v1/items";
const TAXES_URL = "/api/v1/taxes";

const SIN_IMPUESTO = { id: 1, nombre: "Sin impuesto", porcentaje: "0.00", activo: true };

const HARINA = {
  id: 1,
  codigo: "HAR-001",
  nombre: "Harina de trigo",
  unidad: "kg",
  contenido: "1.0000",
  costo: "2000.00",
  costo_unidad: "2000.0000",
  precio_venta: "3500.00",
  impuesto_id: 1,
  se_vende: true,
  es_insumo: false,
  activo: true,
  imagen_ruta: "",
  existencias: "10.0000",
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

function imagen() {
  return new File(["original"], "harina.png", { type: "image/png" });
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

it("al crear un producto con imagen, la recorta y la sube después de crearlo", async () => {
  const pedidos: string[] = [];
  let imagenSubida: string | null = null;
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([])),
    http.post(ITEMS_URL, () => {
      pedidos.push("crear");
      return HttpResponse.json({ ...HARINA, id: 7 }, { status: 201 });
    }),
    http.put(`${ITEMS_URL}/7/image`, async ({ request }) => {
      pedidos.push("imagen");
      // Como en las pruebas de la empresa: el cuerpo multipart se lee como texto.
      imagenSubida = await request.text();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear producto" });
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/^nombre/i), "Harina de trigo");
  await user.type(within(dialog).getByLabelText(/contenido/i), "1");
  await chooseAndCrop(user, dialog);
  expect(within(dialog).getByRole("img", { name: "Vista previa de la imagen" })).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(pedidos).toEqual(["crear", "imagen"]));
  expect(imagenSubida).toContain("Content-Type: image/webp");
  expect(imagenSubida).not.toContain("Content-Type: image/png");
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Crear producto" })).not.toBeInTheDocument(),
  );
});

it("si la imagen falla al crear, cierra la ventana y avisa que el producto se guardó pero la imagen no", async () => {
  const creado = { ...HARINA, id: 7 };
  let productos: (typeof creado)[] = [];
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json(productos)),
    http.post(ITEMS_URL, () => {
      productos = [creado];
      return HttpResponse.json(creado, { status: 201 });
    }),
    http.put(`${ITEMS_URL}/7/image`, () =>
      HttpResponse.json(
        { error: "business_error", message: "La imagen está dañada y no se puede abrir" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear producto" });
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/^nombre/i), "Harina de trigo");
  await user.type(within(dialog).getByLabelText(/contenido/i), "1");
  await chooseAndCrop(user, dialog);
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  expect(
    await screen.findByText(
      "El producto se guardó, pero la imagen no: La imagen está dañada y no se puede abrir",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Crear producto" })).not.toBeInTheDocument();
  // El producto ya existe: aparece en la tabla
  expect(await screen.findByText("Harina de trigo")).toBeInTheDocument();
});

it("si la imagen falla al crear un insumo, el aviso dice que el insumo se guardó pero la imagen no", async () => {
  const creado = { ...HARINA, id: 7, nombre: "Levadura", se_vende: false, es_insumo: true };
  let insumos: (typeof creado)[] = [];
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json(insumos)),
    http.post(ITEMS_URL, () => {
      insumos = [creado];
      return HttpResponse.json(creado, { status: 201 });
    }),
    http.put(`${ITEMS_URL}/7/image`, () =>
      HttpResponse.json(
        { error: "business_error", message: "La imagen está dañada y no se puede abrir" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderWithProviders([{ path: "/", element: <ItemsPage kind="supplies" /> }]);
  await user.click(await screen.findByRole("button", { name: "Crear insumo" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear insumo" });
  await within(dialog).findByRole("option", { name: "Sin impuesto" });
  await user.type(within(dialog).getByLabelText(/^nombre/i), "Levadura");
  await user.type(within(dialog).getByLabelText(/contenido/i), "1");
  await chooseAndCrop(user, dialog);
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));

  expect(
    await screen.findByText(
      "El insumo se guardó, pero la imagen no: La imagen está dañada y no se puede abrir",
    ),
  ).toBeInTheDocument();
});

it("elegir un archivo que no es PNG, JPG ni WebP lo rechaza sin abrir el recorte", async () => {
  server.use(http.get(ITEMS_URL, () => HttpResponse.json([])));
  // applyAccept: false para poder elegir un archivo que el campo no ofrece, como un usuario que
  // cambia el filtro del explorador de archivos.
  const user = userEvent.setup({ applyAccept: false });

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear producto" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear producto" });
  await user.upload(
    within(dialog).getByLabelText(/^imagen$/i),
    new File(["gif"], "animacion.gif", { type: "image/gif" }),
  );

  expect(within(dialog).getByText("La imagen debe ser PNG, JPG o WebP")).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Recortar imagen" })).not.toBeInTheDocument();
});

const HARINA_CON_IMAGEN = { ...HARINA, imagen_ruta: "empresas/panaderia-luna-1/productos/1-abc.png" };

it("al editar se puede reemplazar la imagen y se sube al guardar", async () => {
  const pedidos: string[] = [];
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA_CON_IMAGEN])),
    http.patch(`${ITEMS_URL}/1`, () => {
      pedidos.push("datos");
      return HttpResponse.json(HARINA_CON_IMAGEN);
    }),
    http.put(`${ITEMS_URL}/1/image`, () => {
      pedidos.push("imagen");
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog", { name: "Editar producto" });
  await chooseAndCrop(user, drawer);
  await user.click(within(drawer).getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(pedidos).toEqual(["datos", "imagen"]));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Editar producto" })).not.toBeInTheDocument(),
  );
});

it("al editar se puede quitar la imagen y se borra al guardar", async () => {
  const pedidos: string[] = [];
  server.use(
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA_CON_IMAGEN])),
    http.patch(`${ITEMS_URL}/1`, () => {
      pedidos.push("datos");
      return HttpResponse.json(HARINA_CON_IMAGEN);
    }),
    http.delete(`${ITEMS_URL}/1/image`, () => {
      pedidos.push("quitar");
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const drawer = await screen.findByRole("dialog", { name: "Editar producto" });
  expect(within(drawer).getByRole("img", { name: "Imagen de Harina de trigo" })).toBeInTheDocument();
  await user.click(within(drawer).getByRole("button", { name: "Quitar imagen" }));
  expect(within(drawer).getByText("La imagen se quitará al guardar.")).toBeInTheDocument();
  await user.click(within(drawer).getByRole("button", { name: /guardar/i }));

  await waitFor(() => expect(pedidos).toEqual(["datos", "quitar"]));
});

it("la tabla muestra la miniatura del producto con imagen y nada si no tiene", async () => {
  server.use(
    http.get(ITEMS_URL, () =>
      HttpResponse.json([HARINA_CON_IMAGEN, { ...HARINA, id: 2, codigo: "AZU-001", nombre: "Azúcar" }]),
    ),
  );

  renderPage();

  const filaHarina = (await screen.findByText("Harina de trigo")).closest("tr") as HTMLElement;
  const filaAzucar = screen.getByText("Azúcar").closest("tr") as HTMLElement;
  const miniatura = within(filaHarina).getByRole("img", { name: "Imagen de Harina de trigo" });
  expect(miniatura.getAttribute("src")).toContain("/items/1/image?v=");
  expect(within(filaAzucar).queryByRole("img")).not.toBeInTheDocument();
});

it("si la miniatura no carga, no muestra una imagen rota", async () => {
  server.use(http.get(ITEMS_URL, () => HttpResponse.json([HARINA_CON_IMAGEN])));

  renderPage();
  const fila = (await screen.findByText("Harina de trigo")).closest("tr") as HTMLElement;
  // jsdom no carga imagenes: se dispara a mano el error que daria el navegador
  // (sesion vencida, el almacen no responde).
  fireEvent.error(within(fila).getByRole("img", { name: "Imagen de Harina de trigo" }));

  expect(within(fila).queryByRole("img")).not.toBeInTheDocument();
  expect(within(fila).getByText("Harina de trigo")).toBeInTheDocument();
});
