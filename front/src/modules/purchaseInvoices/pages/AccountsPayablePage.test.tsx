import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { AccountsPayablePage } from "./AccountsPayablePage";

const ACCOUNTS_PAYABLE_URL = "/api/v1/purchase-invoices/accounts-payable";

// El total y la deuda son distintos solo para saber qué columna muestra cuál
const COMPRA_CREDITO = {
  id: 1,
  tercero_id: 1,
  proveedor_nombre: "Distribuidora Uno",
  numero_documento: "FAC-100",
  fecha: "2026-12-10",
  condicion: "credito",
  fecha_vencimiento: "2027-01-09",
  estado: "emitido",
  subtotal: "15000.00",
  impuestos_total: "0.00",
  total: "15000.00",
  notas: "",
  saldo: "12000.00",
  lineas: [],
};

function renderPage() {
  renderWithProviders([{ path: "/", element: <AccountsPayablePage /> }]);
}

it("muestra la página de Cuentas por pagar con factura, proveedor, fecha, vencimiento, total y deuda", async () => {
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])));

  renderPage();

  expect(await screen.findByRole("heading", { name: "Cuentas por pagar" })).toBeInTheDocument();
  const row = await screen.findByRole("row", { name: /FAC-100/ });
  expect(row).toHaveTextContent("Distribuidora Uno");
  expect(row).toHaveTextContent("2026-12-10");
  expect(row).toHaveTextContent("2027-01-09");
  expect(row).toHaveTextContent("15.000 COP");
  expect(row).toHaveTextContent("12.000 COP");
});

it("Ver abre el detalle de la compra", async () => {
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));

  // El mismo detalle de Compras: su título y el vencimiento de una compra a crédito
  const detalle = await screen.findByRole("dialog", { name: "Compra FAC-100" });
  expect(within(detalle).getByText("Proveedor: Distribuidora Uno")).toBeInTheDocument();
  expect(within(detalle).getByText("Vencimiento: 2027-01-09")).toBeInTheDocument();
});

it("sin compras pendientes dice No tienes cuentas por pagar pendientes", async () => {
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])));

  renderPage();

  expect(await screen.findByText("No tienes cuentas por pagar pendientes.")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
