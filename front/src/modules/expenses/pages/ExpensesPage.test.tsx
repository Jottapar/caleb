import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { ExpensesPage } from "./ExpensesPage";

const URL = "/api/v1/expenses";

const TIPOS = [
  { id: 1, nombre: "Administrativo", activo: true },
  { id: 2, nombre: "Marketing", activo: true },
];

// Solo los campos que la pantalla usa: tipo, estado y nombre.
const TERCEROS = [
  { id: 10, tipo: "acreedor", activo: true, nombre: "Arrendador" },
  { id: 11, tipo: "acreedor", activo: false, nombre: "Acreedor inactivo" },
  { id: 12, tipo: "proveedor", activo: true, nombre: "Proveedor de harina" },
  { id: 13, tipo: "cliente", activo: true, nombre: "Cliente Ana" },
];

// Tal como lo devuelve GET /expenses
const GASTO = {
  id: 1,
  tipo_gasto_id: 2,
  tipo_gasto_nombre: "Marketing",
  tercero_id: 10,
  tercero_nombre: "Arrendador",
  numero_documento: "FE-100",
  descripcion: "Pauta en redes",
  monto: "200000.00",
  fecha: "2026-12-01",
  condicion: "contado",
  fecha_vencimiento: "2026-12-01",
};

// Los catálogos del formulario y la lista de gastos (por defecto, vacía).
function serve(gastos: unknown[] = []) {
  server.use(
    http.get("/api/v1/expense-types", () => HttpResponse.json(TIPOS)),
    http.get("/api/v1/third-parties", () => HttpResponse.json(TERCEROS)),
    http.get(URL, () => HttpResponse.json(gastos)),
  );
}

function renderPage() {
  renderWithProviders([{ path: "/", element: <ExpensesPage /> }]);
}

// Abre el diálogo de registrar y espera a que el formulario tenga sus catálogos.
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Registrar gasto" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Arrendador" });
  return dialog;
}

async function fillAndSubmit(dialog: HTMLElement, user: ReturnType<typeof userEvent.setup>) {
  await user.type(within(dialog).getByLabelText("Fecha"), "2026-12-01");
  await user.type(within(dialog).getByLabelText("Número de factura"), "FE-100");
  await user.selectOptions(within(dialog).getByLabelText("Acreedor"), "Arrendador");
  await user.type(within(dialog).getByLabelText("Descripción"), "Pauta en redes");
  await user.type(within(dialog).getByLabelText("Monto"), "200000");
  await user.selectOptions(within(dialog).getByLabelText("Tipo de gasto"), "Marketing");
  await user.selectOptions(within(dialog).getByLabelText("Condición"), "Contado");
  await user.click(within(dialog).getByRole("button", { name: "Registrar gasto" }));
}

// ---------- Listar (historia 10b) ----------

it("muestra los gastos con fecha, factura, acreedor, tipo, monto y condición", async () => {
  serve([GASTO]);

  renderPage();

  const fila = (await screen.findByRole("cell", { name: "FE-100" })).closest("tr")!;
  const celdas = within(fila)
    .getAllByRole("cell")
    .map((celda) => celda.textContent);
  expect(celdas).toEqual([
    "2026-12-01",
    "FE-100",
    "Arrendador",
    "Marketing",
    "200.000 COP",
    "Contado",
  ]);
});

it("pagina de a 10 y deja ampliar a 50", async () => {
  const doce = Array.from({ length: 12 }, (_, index) => ({
    ...GASTO,
    id: index + 1,
    numero_documento: `FE-${index + 1}`,
  }));
  serve(doce);
  const user = userEvent.setup();

  renderPage();

  // 10 gastos más la fila del encabezado
  expect(await screen.findAllByRole("row")).toHaveLength(11);
  await user.selectOptions(screen.getByLabelText("Gastos por página"), "50");
  expect(screen.getAllByRole("row")).toHaveLength(13);
});

it("al registrar un gasto desde el diálogo, se cierra y el gasto aparece en la lista", async () => {
  let gastos: unknown[] = [];
  serve();
  let recibido: unknown = null;
  server.use(
    http.get(URL, () => HttpResponse.json(gastos)),
    http.post(URL, async ({ request }) => {
      recibido = await request.json();
      gastos = [GASTO];
      return HttpResponse.json(GASTO, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await fillAndSubmit(dialog, user);

  expect(await screen.findByRole("cell", { name: "FE-100" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(recibido).toEqual({
    tipo_gasto_id: 2,
    tercero_id: 10,
    numero_documento: "FE-100",
    descripcion: "Pauta en redes",
    monto: "200000",
    fecha: "2026-12-01",
    condicion: "contado",
  });
});

it("muestra un mensaje cuando no hay gastos", async () => {
  serve();

  renderPage();

  expect(await screen.findByText("No tienes gastos registrados")).toBeInTheDocument();
});

it("muestra un mensaje cuando la lista no carga", async () => {
  serve();
  server.use(
    http.get(URL, () =>
      HttpResponse.json(
        { error: "internal_error", message: "Error interno del servidor" },
        { status: 500 },
      ),
    ),
  );

  renderPage();

  expect(
    await screen.findByText("No pudimos cargar tus gastos. Intenta de nuevo."),
  ).toBeInTheDocument();
  expect(screen.queryByText("No tienes gastos registrados")).not.toBeInTheDocument();
});

// ---------- Registrar (historia 10), ahora dentro del diálogo ----------

it("solo ofrece acreedores activos en el desplegable", async () => {
  serve();
  const user = userEvent.setup();

  const dialog = await openDialog(user);

  const nombres = within(within(dialog).getByLabelText("Acreedor"))
    .getAllByRole("option")
    .map((option) => option.textContent);
  expect(nombres).toEqual(["Elige un acreedor", "Arrendador"]);
});

it("muestra el mensaje de la API cuando rechaza el gasto", async () => {
  serve();
  server.use(
    http.post(URL, () =>
      HttpResponse.json(
        { error: "business_error", message: "Ya registraste la factura FE-100 de este acreedor" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await fillAndSubmit(dialog, user);

  expect(
    await within(dialog).findByText("Ya registraste la factura FE-100 de este acreedor"),
  ).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("muestra los campos en orden: fecha, factura, acreedor, descripción, monto y tipo", async () => {
  serve();
  const user = userEvent.setup();

  const dialog = await openDialog(user);

  const etiquetas = Array.from(dialog.querySelectorAll("form label")).map(
    (label) => label.textContent,
  );
  expect(etiquetas).toEqual([
    "Fecha",
    "Número de factura",
    "Acreedor",
    "Descripción",
    "Monto",
    "Tipo de gasto",
    "Condición",
  ]);
});

it("en el monto solo deja escribir números", async () => {
  serve();
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  const monto = within(dialog).getByLabelText("Monto");
  await user.type(monto, "1.500.000 pesos");

  expect(monto).toHaveValue("1500000");
});

// ---------- A crédito (historia 10e) ----------

it("registra un gasto a crédito con su vencimiento", async () => {
  serve();
  let recibido: unknown = null;
  server.use(
    http.post(URL, async ({ request }) => {
      recibido = await request.json();
      return HttpResponse.json({ ...GASTO, condicion: "credito" }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.type(within(dialog).getByLabelText("Fecha"), "2026-12-01");
  await user.type(within(dialog).getByLabelText("Número de factura"), "FE-100");
  await user.selectOptions(within(dialog).getByLabelText("Acreedor"), "Arrendador");
  await user.type(within(dialog).getByLabelText("Descripción"), "Pauta en redes");
  await user.type(within(dialog).getByLabelText("Monto"), "200000");
  await user.selectOptions(within(dialog).getByLabelText("Tipo de gasto"), "Marketing");
  await user.selectOptions(within(dialog).getByLabelText("Condición"), "Crédito");
  await user.type(within(dialog).getByLabelText("Vencimiento"), "2026-12-31");
  await user.click(within(dialog).getByRole("button", { name: "Registrar gasto" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(recibido).toEqual({
    tipo_gasto_id: 2,
    tercero_id: 10,
    numero_documento: "FE-100",
    descripcion: "Pauta en redes",
    monto: "200000",
    fecha: "2026-12-01",
    condicion: "credito",
    fecha_vencimiento: "2026-12-31",
  });
});

it("la condición empieza vacía y «Vencimiento» solo aparece a crédito", async () => {
  serve();
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  const condicion = within(dialog).getByLabelText("Condición");

  expect(condicion).toHaveValue("");
  expect(within(dialog).queryByLabelText("Vencimiento")).not.toBeInTheDocument();
  await user.selectOptions(condicion, "Crédito");
  expect(within(dialog).getByLabelText("Vencimiento")).toBeInTheDocument();
  await user.selectOptions(condicion, "Contado");
  expect(within(dialog).queryByLabelText("Vencimiento")).not.toBeInTheDocument();
});
