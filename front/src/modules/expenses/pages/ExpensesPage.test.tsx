import { screen, within } from "@testing-library/react";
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

function serveCatalogs() {
  server.use(
    http.get("/api/v1/expense-types", () => HttpResponse.json(TIPOS)),
    http.get("/api/v1/third-parties", () => HttpResponse.json(TERCEROS)),
  );
}

function renderPage() {
  renderWithProviders([{ path: "/", element: <ExpensesPage /> }]);
}

async function fillForm() {
  const user = userEvent.setup();
  await screen.findByRole("option", { name: "Arrendador" });
  await user.selectOptions(screen.getByLabelText("Tipo de gasto"), "Marketing");
  await user.selectOptions(screen.getByLabelText("Acreedor"), "Arrendador");
  await user.type(screen.getByLabelText("Número de factura"), "FE-100");
  await user.type(screen.getByLabelText("Descripción"), "Pauta en redes");
  await user.type(screen.getByLabelText("Monto"), "200000");
  await user.type(screen.getByLabelText("Fecha"), "2026-12-01");
  await user.click(screen.getByRole("button", { name: /registrar gasto/i }));
}

it("registra el gasto y muestra «Gasto registrado» con el formulario vacío", async () => {
  serveCatalogs();
  let recibido: unknown = null;
  server.use(
    http.post(URL, async ({ request }) => {
      recibido = await request.json();
      return HttpResponse.json({ id: 1 }, { status: 201 });
    }),
  );
  renderPage();

  await fillForm();

  expect(await screen.findByText("Gasto registrado")).toBeInTheDocument();
  expect(recibido).toEqual({
    tipo_gasto_id: 2,
    tercero_id: 10,
    numero_documento: "FE-100",
    descripcion: "Pauta en redes",
    monto: "200000",
    fecha: "2026-12-01",
  });
  expect(screen.getByLabelText("Tipo de gasto")).toHaveValue("");
  expect(screen.getByLabelText("Acreedor")).toHaveValue("");
  expect(screen.getByLabelText("Número de factura")).toHaveValue("");
  expect(screen.getByLabelText("Descripción")).toHaveValue("");
  expect(screen.getByLabelText("Monto")).toHaveValue("");
  expect(screen.getByLabelText("Fecha")).toHaveValue("");
});

it("solo ofrece acreedores activos en el desplegable", async () => {
  serveCatalogs();
  renderPage();

  const acreedor = await screen.findByLabelText("Acreedor");
  await within(acreedor).findByRole("option", { name: "Arrendador" });

  const nombres = within(acreedor)
    .getAllByRole("option")
    .map((option) => option.textContent);
  expect(nombres).toEqual(["Elige un acreedor", "Arrendador"]);
});

it("muestra el mensaje de la API cuando rechaza el gasto", async () => {
  serveCatalogs();
  server.use(
    http.post(URL, () =>
      HttpResponse.json(
        { error: "business_error", message: "Ya registraste la factura FE-100 de este acreedor" },
        { status: 422 },
      ),
    ),
  );
  renderPage();

  await fillForm();

  expect(
    await screen.findByText("Ya registraste la factura FE-100 de este acreedor"),
  ).toBeInTheDocument();
  expect(screen.queryByText("Gasto registrado")).not.toBeInTheDocument();
});

it("muestra los campos en orden: fecha, factura, acreedor, descripción, monto y tipo", async () => {
  serveCatalogs();
  renderPage();
  await screen.findByLabelText("Fecha");

  const etiquetas = Array.from(document.querySelectorAll("form label")).map(
    (label) => label.textContent,
  );
  expect(etiquetas).toEqual([
    "Fecha",
    "Número de factura",
    "Acreedor",
    "Descripción",
    "Monto",
    "Tipo de gasto",
  ]);
});

it("en el monto solo deja escribir números", async () => {
  serveCatalogs();
  renderPage();
  const monto = await screen.findByLabelText("Monto");

  await userEvent.type(monto, "1.500.000 pesos");

  expect(monto).toHaveValue("1500000");
});
