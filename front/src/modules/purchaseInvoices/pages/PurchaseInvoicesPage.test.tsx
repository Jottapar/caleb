import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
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
  unidad: "g",
  contenido: "1000.0000",
  costo: "3000.00",
  costo_unidad: "3.0000",
  precio_venta: "0.00",
  impuesto_id: 1,
  se_vende: false,
  es_insumo: true,
  activo: true,
  imagen_ruta: "",
  existencias: "0.0000",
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
  lineas: [],
};

function mockBase() {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([PROVEEDOR])),
    http.get(ITEMS_URL, () => HttpResponse.json([HARINA])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
}

function renderPage() {
  renderWithProviders([{ path: "/", element: <PurchaseInvoicesPage /> }]);
}

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Registrar compra" }),
  );
  return screen.findByRole("dialog", { name: "Registrar compra" });
}

it("registra una compra eligiendo proveedor, agregando una línea y escribiendo el impuesto, y envía todo en una petición", async () => {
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
  await user.selectOptions(
    within(dialog).getByLabelText("Proveedor"),
    "Distribuidora Uno",
  );
  await user.type(
    within(dialog).getByLabelText("Número de factura"),
    "FAC-100",
  );
  await user.selectOptions(
    within(dialog).getByLabelText("Condición"),
    "contado",
  );
  await user.type(within(dialog).getByLabelText("Notas"), "Llegó completa");
  await user.selectOptions(
    within(dialog).getByLabelText("Producto o insumo"),
    "Harina",
  );
  await user.type(within(dialog).getByLabelText("Cantidad"), "50");
  await user.selectOptions(within(dialog).getByLabelText("Unidad"), "kg");
  await user.type(within(dialog).getByLabelText("Costo unitario"), "3000");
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
  await user.selectOptions(
    within(dialog).getByLabelText("Producto o insumo"),
    "Harina",
  );
  await user.type(within(dialog).getByLabelText("Cantidad"), "50");
  await user.selectOptions(within(dialog).getByLabelText("Unidad"), "kg");
  await user.type(within(dialog).getByLabelText("Costo unitario"), "3000");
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
    http.get(THIRD_PARTIES_URL, () =>
      HttpResponse.json([
        PROVEEDOR,
        { ...PROVEEDOR, id: 2, nombre: "Proveedor Inactivo", activo: false },
        { ...PROVEEDOR, id: 3, tipo: "cliente", nombre: "Un Cliente" },
      ]),
    ),
    http.get(ITEMS_URL, () =>
      HttpResponse.json([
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
    ),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  const proveedores = within(
    within(dialog).getByLabelText("Proveedor"),
  ).getAllByRole("option");
  const items = within(
    within(dialog).getByLabelText("Producto o insumo"),
  ).getAllByRole("option");

  expect(proveedores.map((option) => option.textContent)).toEqual([
    "Elige un proveedor",
    "Distribuidora Uno",
  ]);
  expect(items.map((option) => option.textContent)).toEqual([
    "Elige un ítem",
    "Harina",
    "Pan",
  ]);
});

it("la unidad ofrece las de la familia del producto y Presentación", async () => {
  mockBase();
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.selectOptions(
    within(dialog).getByLabelText("Producto o insumo"),
    "Harina",
  );
  const unidades = within(within(dialog).getByLabelText("Unidad")).getAllByRole(
    "option",
  );

  // Harina está en gramos: la familia del peso, más la presentación (sus 1.000 g)
  expect(unidades.map((option) => option.textContent)).toEqual([
    "mg",
    "g",
    "kg",
    "lb",
    "Presentación",
  ]);
  expect(within(dialog).getByLabelText("Unidad")).toHaveValue("g");
});

it("crea un proveedor desde la compra con el mismo formulario y queda elegido", async () => {
  let terceros: unknown[] = [PROVEEDOR];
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
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json(terceros)),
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
    expect(within(dialog).getByLabelText("Proveedor")).toHaveValue("2"),
  );
});

async function fillMinimalPurchase(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.selectOptions(
    within(dialog).getByLabelText("Proveedor"),
    "Distribuidora Uno",
  );
  await user.selectOptions(
    within(dialog).getByLabelText("Condición"),
    "contado",
  );
  await user.selectOptions(
    within(dialog).getByLabelText("Producto o insumo"),
    "Harina",
  );
  await user.type(within(dialog).getByLabelText("Cantidad"), "1");
  await user.type(within(dialog).getByLabelText("Costo unitario"), "3000");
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
