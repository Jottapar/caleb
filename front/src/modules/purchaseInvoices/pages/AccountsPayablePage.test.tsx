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
  pagado: "3000.00",
  saldo: "12000.00",
  pagos: [{ fecha: "2026-12-12", monto: "3000.00", falta: "12000.00" }],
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

// ---------- Resumen de pago (historia 9c) ----------

it("cada cuenta por pagar tiene un botón Resumen de pago", async () => {
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])));

  renderPage();

  const row = await screen.findByRole("row", { name: /FAC-100/ });
  expect(within(row).getByRole("button", { name: "Resumen de pago" })).toBeInTheDocument();
});

it("Resumen de pago muestra el número de factura, el proveedor, el total, lo pagado y la deuda", async () => {
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));

  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago FAC-100" });
  expect(within(resumen).getByText("Proveedor: Distribuidora Uno")).toBeInTheDocument();
  expect(within(resumen).getByText("Total: 15.000 COP")).toBeInTheDocument();
  expect(within(resumen).getByText("Pagado: 3.000 COP")).toBeInTheDocument();
  expect(within(resumen).getByText("Deuda: 12.000 COP")).toBeInTheDocument();
});

it("Resumen de pago lista cada abono con su fecha, su monto y lo que falta", async () => {
  // Total $15.000: tras $3.000 faltan $12.000, y tras $5.000 faltan $7.000
  const conDosAbonos = {
    ...COMPRA_CREDITO,
    pagado: "8000.00",
    saldo: "7000.00",
    pagos: [
      { fecha: "2026-12-12", monto: "3000.00", falta: "12000.00" },
      { fecha: "2026-12-15", monto: "5000.00", falta: "7000.00" },
    ],
  };
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([conDosAbonos])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));

  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago FAC-100" });
  // La primera fila es el encabezado; el backend ya manda los abonos en orden
  const [, primero, segundo] = within(resumen).getAllByRole("row");
  expect(primero).toHaveTextContent("2026-12-12");
  expect(primero).toHaveTextContent("3.000 COP");
  expect(primero).toHaveTextContent("12.000 COP");
  expect(segundo).toHaveTextContent("2026-12-15");
  expect(segundo).toHaveTextContent("5.000 COP");
  expect(segundo).toHaveTextContent("7.000 COP");
});

it("Resumen de pago sin abonos dice Todavía no hay abonos", async () => {
  const sinAbonos = { ...COMPRA_CREDITO, pagado: "0.00", saldo: "15000.00", pagos: [] };
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([sinAbonos])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));

  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago FAC-100" });
  expect(within(resumen).getByText("Todavía no hay abonos.")).toBeInTheDocument();
  expect(within(resumen).queryByRole("table")).not.toBeInTheDocument();
});
