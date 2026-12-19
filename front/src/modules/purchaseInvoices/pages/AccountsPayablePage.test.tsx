import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { AccountsPayablePage } from "./AccountsPayablePage";

const ACCOUNTS_PAYABLE_URL = "/api/v1/purchase-invoices/accounts-payable";
const PAYMENTS_URL = "/api/v1/purchase-invoices/:id/payments";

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

// ---------- Abonos (historia 9b) ----------

it("cada cuenta por pagar pendiente tiene un botón Abono", async () => {
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])));

  renderPage();

  const row = await screen.findByRole("row", { name: /FAC-100/ });
  expect(within(row).getByRole("button", { name: "Abono" })).toBeInTheDocument();
});

it("registrar un abono envía el monto y la nota, y el resumen muestra el abono nuevo", async () => {
  let enviado: unknown = null;
  // Antes del abono debe $12.000; después, el backend ya la devuelve con el abono de $2.500
  let compra = COMPRA_CREDITO;
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([compra])),
    http.post(PAYMENTS_URL, async ({ request, params }) => {
      enviado = { id: params.id, body: await request.json() };
      compra = {
        ...COMPRA_CREDITO,
        pagado: "5500.00",
        saldo: "9500.00",
        pagos: [
          ...COMPRA_CREDITO.pagos,
          { fecha: "2026-12-19", monto: "2500.00", falta: "9500.00" },
        ],
      };
      return HttpResponse.json(compra, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono a la compra FAC-100" });
  await user.type(within(ventana).getByLabelText("Monto"), "2500");
  await user.type(within(ventana).getByLabelText("Nota"), "Le pagué por Nequi");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Abono a la compra FAC-100" }),
    ).not.toBeInTheDocument(),
  );
  expect(enviado).toEqual({ id: "1", body: { monto: "2500", nota: "Le pagué por Nequi" } });

  // La lista se volvió a pedir: el resumen ya trae el abono nuevo
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago FAC-100" });
  const [, , nuevo] = within(resumen).getAllByRole("row");
  expect(nuevo).toHaveTextContent("2026-12-19");
  expect(nuevo).toHaveTextContent("2.500 COP");
  expect(nuevo).toHaveTextContent("9.500 COP");
});

it("si el backend rechaza el abono, la ventana muestra el motivo", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])),
    http.post(PAYMENTS_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "El abono no puede ser mayor que la deuda de la compra",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono a la compra FAC-100" });
  await user.type(within(ventana).getByLabelText("Monto"), "99999");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  expect(
    await within(ventana).findByText("El abono no puede ser mayor que la deuda de la compra"),
  ).toBeInTheDocument();
});

it("cada cuenta por pagar muestra su estado de pago: Pendiente o Pagado", async () => {
  const pagada = {
    ...COMPRA_CREDITO,
    id: 2,
    numero_documento: "FAC-200",
    pagado: "15000.00",
    saldo: "0.00",
    pagos: [{ fecha: "2026-12-12", monto: "15000.00", falta: "0.00" }],
  };
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO, pagada])));

  renderPage();

  expect(await screen.findByRole("columnheader", { name: "Pago" })).toBeInTheDocument();
  expect(await screen.findByRole("row", { name: /FAC-100/ })).toHaveTextContent("Pendiente");
  expect(screen.getByRole("row", { name: /FAC-200/ })).toHaveTextContent("Pagado");
});

it("una compra pagada no tiene botón Abono", async () => {
  const pagada = {
    ...COMPRA_CREDITO,
    pagado: "15000.00",
    saldo: "0.00",
    pagos: [{ fecha: "2026-12-12", monto: "15000.00", falta: "0.00" }],
  };
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([pagada])));

  renderPage();

  const row = await screen.findByRole("row", { name: /FAC-100/ });
  // Conserva «Ver» y «Resumen de pago»; ya no se le abona
  expect(within(row).getByRole("button", { name: "Resumen de pago" })).toBeInTheDocument();
  expect(within(row).queryByRole("button", { name: "Abono" })).not.toBeInTheDocument();
});
