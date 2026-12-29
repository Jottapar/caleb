import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { AccountsPayablePage } from "./AccountsPayablePage";

const ACCOUNTS_PAYABLE_URL = "/api/v1/purchase-invoices/accounts-payable";
const EXPENSES_PAYABLE_URL = "/api/v1/expenses/accounts-payable";
const EXPENSE_PAYMENTS_URL = "/api/v1/expenses/:id/payments";
const CANCEL_PAYMENT_URL = "/api/v1/purchase-invoices/:id/payments/:paymentId/cancel";
const CANCEL_EXPENSE_PAYMENT_URL = "/api/v1/expenses/:id/payments/:paymentId/cancel";
const PAYMENTS_URL = "/api/v1/purchase-invoices/:id/payments";
const BANKS_URL = "/api/v1/banks";

// El catálogo de bancos activos, para el desplegable «Medio de pago» (historia 9f)
const BANKS = [
  { id: 1, nombre: "Bancolombia" },
  { id: 2, nombre: "Nequi" },
];

// Cómo vienen los pagos de los ejemplos: en efectivo, sin cuenta ni referencia (historia 9f)
const EN_EFECTIVO = { medio: "Efectivo", numero_cuenta: "", referencia: "" };

// El total y la deuda son distintos solo para saber qué columna muestra cuál
const COMPRA_CREDITO = {
  id: 1,
  tercero_id: 1,
  proveedor_nombre: "Distribuidora Uno",
  proveedor_cuenta: null as { banco: string; numero_cuenta: string } | null,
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
  vencida: false,
  pagos: [{ id: 31, fecha: "2026-12-12", monto: "3000.00", falta: "12000.00", ...EN_EFECTIVO }],
  lineas: [],
};

// Un gasto a crédito (historia 9i). El monto y la deuda son distintos para saber qué columna
// muestra cuál
const GASTO_CREDITO = {
  id: 1,
  tipo_gasto_id: 1,
  tipo_gasto_nombre: "Administrativo",
  tercero_id: 7,
  tercero_nombre: "Arrendador",
  numero_documento: "FE-200",
  descripcion: "Arriendo de diciembre",
  monto: "800000.00",
  fecha: "2026-12-05",
  condicion: "credito",
  fecha_vencimiento: "2027-01-04",
  adjunto_ruta: "",
  pagado: "300000.00",
  saldo: "500000.00",
  created_at: "2026-12-05T15:00:00Z",
  acreedor_cuenta: null as { banco: string; numero_cuenta: string } | null,
  vencido: false,
  pagos: [] as {
    id: number;
    fecha: string;
    monto: string;
    falta: string;
    medio: string;
    numero_cuenta: string;
    referencia: string;
  }[],
};

// La página también pide los gastos a crédito (historia 9i). Por defecto no hay ninguno; los tests
// de gastos reemplazan esta respuesta con la suya.
beforeEach(() => {
  server.use(http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([])));
});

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
      { id: 41, fecha: "2026-12-12", monto: "3000.00", falta: "12000.00", ...EN_EFECTIVO },
      { id: 42, fecha: "2026-12-15", monto: "5000.00", falta: "7000.00", ...EN_EFECTIVO },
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
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.post(PAYMENTS_URL, async ({ request, params }) => {
      enviado = { id: params.id, body: await request.json() };
      compra = {
        ...COMPRA_CREDITO,
        pagado: "5500.00",
        saldo: "9500.00",
        pagos: [
          ...COMPRA_CREDITO.pagos,
          { id: 43, fecha: "2026-12-19", monto: "2500.00", falta: "9500.00", ...EN_EFECTIVO },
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
  // Desde la historia 9f el medio es obligatorio
  await user.selectOptions(within(ventana).getByLabelText("Medio de pago"), "Efectivo");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Abono a la compra FAC-100" }),
    ).not.toBeInTheDocument(),
  );
  expect(enviado).toEqual({
    id: "1",
    body: {
      monto: "2500",
      nota: "Le pagué por Nequi",
      medio: "Efectivo",
      numero_cuenta: "",
      referencia: "",
    },
  });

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
    pagos: [{ id: 44, fecha: "2026-12-12", monto: "15000.00", falta: "0.00", ...EN_EFECTIVO }],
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
    pagos: [{ id: 45, fecha: "2026-12-12", monto: "15000.00", falta: "0.00", ...EN_EFECTIVO }],
  };
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([pagada])));

  renderPage();

  const row = await screen.findByRole("row", { name: /FAC-100/ });
  // Conserva «Ver» y «Resumen de pago»; ya no se le abona
  expect(within(row).getByRole("button", { name: "Resumen de pago" })).toBeInTheDocument();
  expect(within(row).queryByRole("button", { name: "Abono" })).not.toBeInTheDocument();
});

it("una compra con deuda negativa (se pagó de más) se muestra Pagado y no tiene botón Abono", async () => {
  const pagadaDeMas = {
    ...COMPRA_CREDITO,
    pagado: "15000.00",
    total: "10000.00",
    saldo: "-5000.00",
    pagos: [{ id: 46, fecha: "2026-12-12", monto: "15000.00", falta: "-5000.00", ...EN_EFECTIVO }],
  };
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([pagadaDeMas])));

  renderPage();

  const row = await screen.findByRole("row", { name: /FAC-100/ });
  expect(row).toHaveTextContent("Pagado");
  expect(within(row).queryByRole("button", { name: "Abono" })).not.toBeInTheDocument();
});

// ---------- Buscar y filtrar por fechas (historia 9d) ----------

// Tres compras con proveedor, número, fecha y vencimiento distintos: cada filtro deja unas y saca
// otras.
const DE_PEREZ = {
  ...COMPRA_CREDITO,
  id: 11,
  proveedor_nombre: "Distribuidora Pérez",
  numero_documento: "FAC-0012",
  fecha: "2026-12-01",
  fecha_vencimiento: "2026-12-20",
};
const DE_LACTEOS = {
  ...COMPRA_CREDITO,
  id: 12,
  proveedor_nombre: "Lácteos del Norte",
  numero_documento: "FAC-0450",
  fecha: "2026-12-05",
  fecha_vencimiento: "2027-01-05",
};
const DE_SUR = {
  ...COMPRA_CREDITO,
  id: 13,
  proveedor_nombre: "Distribuidora Sur",
  numero_documento: "FCC0003",
  fecha: "2026-12-10",
  fecha_vencimiento: "2027-01-15",
};

async function renderWithThreePurchases() {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([DE_PEREZ, DE_LACTEOS, DE_SUR])),
  );
  renderPage();
  await screen.findByRole("row", { name: /FAC-0012/ });
}

// Los números de factura de las filas que se ven, sin la fila del encabezado
function visibleNumbers() {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0].textContent);
}

it("Buscar proveedor o acreedor filtra por parte del nombre, sin importar mayúsculas ni tildes", async () => {
  const user = userEvent.setup();
  await renderWithThreePurchases();

  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "PEREZ");

  expect(visibleNumbers()).toEqual(["FAC-0012"]);
});

it("Buscar factura filtra por parte del número, sin importar mayúsculas", async () => {
  const user = userEvent.setup();
  await renderWithThreePurchases();

  await user.type(screen.getByLabelText("Buscar factura"), "fac-0");

  // «FCC0003» no contiene «fac-0»
  expect(visibleNumbers()).toEqual(["FAC-0012", "FAC-0450"]);
});

it("Buscar proveedor o acreedor y Buscar factura se combinan", async () => {
  const user = userEvent.setup();
  await renderWithThreePurchases();

  // «Distribuidora» deja Pérez y Sur; «fac» deja Pérez y Lácteos: solo Pérez cumple las dos
  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "distribuidora");
  await user.type(screen.getByLabelText("Buscar factura"), "fac");

  expect(visibleNumbers()).toEqual(["FAC-0012"]);
});

it("Fecha desde y Fecha hasta filtran por la fecha de la compra, con las dos puntas incluidas", async () => {
  const user = userEvent.setup();
  await renderWithThreePurchases();

  // Compras del 1, del 5 y del 10: del 5 al 10 deja las dos últimas, contando los dos días
  await user.type(screen.getByLabelText("Fecha desde"), "2026-12-05");
  await user.type(screen.getByLabelText("Fecha hasta"), "2026-12-10");

  expect(visibleNumbers()).toEqual(["FAC-0450", "FCC0003"]);
});

it("Vence desde y Vence hasta filtran por el vencimiento, con las dos puntas incluidas", async () => {
  const user = userEvent.setup();
  await renderWithThreePurchases();

  // Vencen el 20 de diciembre, el 5 y el 15 de enero: del 20 de diciembre al 5 de enero deja las
  // dos primeras, contando los dos días
  await user.type(screen.getByLabelText("Vence desde"), "2026-12-20");
  await user.type(screen.getByLabelText("Vence hasta"), "2027-01-05");

  expect(visibleNumbers()).toEqual(["FAC-0012", "FAC-0450"]);
});

it("con solo una punta el período queda abierto", async () => {
  const user = userEvent.setup();
  await renderWithThreePurchases();

  // Solo «Compra desde» el 5: del 5 en adelante
  await user.type(screen.getByLabelText("Fecha desde"), "2026-12-05");
  expect(visibleNumbers()).toEqual(["FAC-0450", "FCC0003"]);

  // Solo «Vence hasta» el 5 de enero: hasta ese día, sin límite hacia atrás
  await user.clear(screen.getByLabelText("Fecha desde"));
  await user.type(screen.getByLabelText("Vence hasta"), "2027-01-05");
  expect(visibleNumbers()).toEqual(["FAC-0012", "FAC-0450"]);
});

it("los rangos de fechas se combinan con la búsqueda", async () => {
  const user = userEvent.setup();
  await renderWithThreePurchases();

  // «Distribuidora» deja Pérez y Sur; vencer desde el 1 de enero deja Lácteos y Sur: solo Sur
  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "distribuidora");
  await user.type(screen.getByLabelText("Vence desde"), "2027-01-01");

  expect(visibleNumbers()).toEqual(["FCC0003"]);
});

it("sin coincidencias dice No hay cuentas por pagar que coincidan con los filtros, y al vaciar vuelve la lista completa", async () => {
  const user = userEvent.setup();
  await renderWithThreePurchases();

  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "ferreteria");

  expect(
    screen.getByText("No hay cuentas por pagar que coincidan con los filtros"),
  ).toBeInTheDocument();
  expect(screen.queryByText("No tienes cuentas por pagar pendientes.")).not.toBeInTheDocument();
  // Sin coincidencias no queda una tabla vacía con solo los encabezados
  expect(screen.queryByRole("table")).not.toBeInTheDocument();

  await user.clear(screen.getByLabelText("Buscar proveedor o acreedor"));

  expect(visibleNumbers()).toEqual(["FAC-0012", "FAC-0450", "FCC0003"]);
  expect(
    screen.queryByText("No hay cuentas por pagar que coincidan con los filtros"),
  ).not.toBeInTheDocument();
});

it("sin cuentas por pagar no se muestran los filtros", async () => {
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])));

  renderPage();

  expect(await screen.findByText("No tienes cuentas por pagar pendientes.")).toBeInTheDocument();
  expect(screen.queryByLabelText("Buscar proveedor o acreedor")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Vence desde")).not.toBeInTheDocument();
});

// ---------- Filtrar por estado de pago (historia 9e) ----------

// La de Sur, pero ya pagada: Pérez y Lácteos siguen debiendo
const DE_SUR_PAGADA = {
  ...DE_SUR,
  pagado: "15000.00",
  saldo: "0.00",
  pagos: [{ id: 47, fecha: "2026-12-12", monto: "15000.00", falta: "0.00", ...EN_EFECTIVO }],
};

async function renderWithOnePaid() {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () =>
      HttpResponse.json([DE_PEREZ, DE_LACTEOS, DE_SUR_PAGADA]),
    ),
  );
  renderPage();
  await screen.findByRole("row", { name: /FAC-0012/ });
}

it("Estado de pago abre en Todos y Pendientes deja solo las compras que todavía se deben", async () => {
  const user = userEvent.setup();
  await renderWithOnePaid();

  expect(screen.getByLabelText("Estado de pago")).toHaveValue("todos");
  expect(visibleNumbers()).toEqual(["FAC-0012", "FAC-0450", "FCC0003"]);

  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pendientes");

  expect(visibleNumbers()).toEqual(["FAC-0012", "FAC-0450"]);
});

it("Pagados deja solo las compras que ya no se deben", async () => {
  const user = userEvent.setup();
  await renderWithOnePaid();

  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pagados");

  expect(visibleNumbers()).toEqual(["FCC0003"]);
});

it("el estado de pago se combina con la búsqueda y las fechas", async () => {
  const user = userEvent.setup();
  await renderWithOnePaid();

  // Pendientes deja Pérez y Lácteos; «distribuidora» deja Pérez y Sur; comprada desde el 1 de
  // diciembre deja las tres: solo Pérez cumple todo
  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pendientes");
  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "distribuidora");
  await user.type(screen.getByLabelText("Fecha desde"), "2026-12-01");

  expect(visibleNumbers()).toEqual(["FAC-0012"]);
});

it("sin coincidencias con el estado de pago dice el mensaje, y al volver a Todos vuelve la lista completa", async () => {
  const user = userEvent.setup();
  await renderWithOnePaid();

  // La única pagada es de Sur: Pagados + «lacteos» no deja ninguna
  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pagados");
  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "lacteos");

  expect(
    screen.getByText("No hay cuentas por pagar que coincidan con los filtros"),
  ).toBeInTheDocument();

  await user.clear(screen.getByLabelText("Buscar proveedor o acreedor"));
  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Todos");

  expect(visibleNumbers()).toEqual(["FAC-0012", "FAC-0450", "FCC0003"]);
});

// ---------- Medio de pago y referencia (historia 9f) ----------

const CON_CUENTA = {
  ...COMPRA_CREDITO,
  proveedor_cuenta: { banco: "Bancolombia", numero_cuenta: "0123456789" },
};

// Abre «Abono» de la única compra, escribe el monto y devuelve la ventana
async function openPaymentDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono a la compra FAC-100" });
  await user.type(within(ventana).getByLabelText("Monto"), "5000");
  return ventana;
}

it("la ventana del abono abre con la cuenta del proveedor ya elegida y envía su banco, su número y la referencia", async () => {
  let enviado: unknown = null;
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([CON_CUENTA])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.post(PAYMENTS_URL, async ({ request }) => {
      enviado = await request.json();
      return HttpResponse.json(CON_CUENTA, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const ventana = await openPaymentDialog(user);

  expect(within(ventana).getByLabelText("Medio de pago")).toHaveDisplayValue(
    "Bancolombia · 0123456789",
  );
  await user.type(within(ventana).getByLabelText("Referencia"), "TRX-88213");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() => expect(enviado).not.toBeNull());
  expect(enviado).toEqual({
    monto: "5000",
    nota: "",
    medio: "Bancolombia",
    numero_cuenta: "0123456789",
    referencia: "TRX-88213",
  });
});

it("elegir Efectivo envía el abono sin número de cuenta", async () => {
  let enviado: unknown = null;
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([CON_CUENTA])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.post(PAYMENTS_URL, async ({ request }) => {
      enviado = await request.json();
      return HttpResponse.json(CON_CUENTA, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const ventana = await openPaymentDialog(user);
  // El proveedor tiene cuenta, pero se le pagó en efectivo
  await user.selectOptions(within(ventana).getByLabelText("Medio de pago"), "Efectivo");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() => expect(enviado).not.toBeNull());
  expect(enviado).toEqual({
    monto: "5000",
    nota: "",
    medio: "Efectivo",
    numero_cuenta: "",
    referencia: "",
  });
});

it("sin cuenta del proveedor, Medio de pago abre sin elegir y la ventana muestra que es obligatorio", async () => {
  let enviado: unknown = null;
  server.use(
    // COMPRA_CREDITO no tiene cuenta del proveedor
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.post(PAYMENTS_URL, async ({ request }) => {
      enviado = await request.json();
      return HttpResponse.json(
        { error: "business_error", message: "El medio de pago es obligatorio" },
        { status: 422 },
      );
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const ventana = await openPaymentDialog(user);

  expect(within(ventana).getByLabelText("Medio de pago")).toHaveDisplayValue("Elige un medio");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  expect(await within(ventana).findByText("El medio de pago es obligatorio")).toBeInTheDocument();
  expect(enviado).toMatchObject({ medio: "", numero_cuenta: "" });
});

it("el resumen de pago muestra el medio con su cuenta y la referencia de cada abono", async () => {
  const conDosMedios = {
    ...CON_CUENTA,
    pagado: "8000.00",
    saldo: "7000.00",
    pagos: [
      {
        fecha: "2026-12-12",
        monto: "3000.00",
        falta: "12000.00",
        medio: "Bancolombia",
        numero_cuenta: "0123456789",
        referencia: "TRX-88213",
      },
      { id: 48, fecha: "2026-12-15", monto: "5000.00", falta: "7000.00", ...EN_EFECTIVO },
    ],
  };
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([conDosMedios])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));

  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago FAC-100" });
  expect(within(resumen).getByRole("columnheader", { name: "Medio" })).toBeInTheDocument();
  expect(within(resumen).getByRole("columnheader", { name: "Referencia" })).toBeInTheDocument();
  const [, porBanco, enEfectivo] = within(resumen).getAllByRole("row");
  expect(porBanco).toHaveTextContent("Bancolombia · 0123456789");
  expect(porBanco).toHaveTextContent("TRX-88213");
  // En efectivo no hay número de cuenta ni referencia
  expect(enEfectivo).toHaveTextContent("Efectivo");
  expect(enEfectivo).not.toHaveTextContent("·");
});

// ---------- Vencidas (historia 9g): el backend dice si una compra está vencida; el front solo lo
// muestra ----------

it("una compra vencida dice Vencido en la columna Pago", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([{ ...COMPRA_CREDITO, vencida: true }])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /FAC-100/ });
  expect(row).toHaveTextContent("Vencido");
  expect(row).not.toHaveTextContent("Pendiente");
});

it("una compra no vencida que debe sigue diciendo Pendiente", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([{ ...COMPRA_CREDITO, vencida: false }])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /FAC-100/ });
  expect(row).toHaveTextContent("Pendiente");
  expect(row).not.toHaveTextContent("Vencido");
});

// ---------- Gastos a crédito (historia 9i) ----------

it("muestra los gastos a crédito junto a las compras, con Gasto en Tipo, el acreedor, factura, fecha, vencimiento, total, deuda y Pendiente", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([GASTO_CREDITO])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /FE-200/ });
  expect(row).toHaveTextContent("Gasto");
  expect(row).toHaveTextContent("Arrendador");
  expect(row).toHaveTextContent("2026-12-05");
  expect(row).toHaveTextContent("2027-01-04");
  expect(row).toHaveTextContent("800.000 COP");
  expect(row).toHaveTextContent("500.000 COP");
  expect(row).toHaveTextContent("Pendiente");
  // La compra sigue en la misma tabla
  expect(screen.getByRole("row", { name: /FAC-100/ })).toBeInTheDocument();
});

it("las compras dicen Compra en Tipo y la columna se llama Proveedor / Acreedor", async () => {
  server.use(http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])));

  renderPage();

  const row = await screen.findByRole("row", { name: /FAC-100/ });
  expect(row).toHaveTextContent("Compra");
  expect(screen.getByRole("columnheader", { name: "Tipo" })).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Proveedor / Acreedor" })).toBeInTheDocument();
});

it("un gasto pendiente tiene Resumen de pago y Abono, y uno pagado solo Resumen de pago", async () => {
  const pagado = { ...GASTO_CREDITO, id: 2, numero_documento: "FE-300", pagado: "800000.00", saldo: "0.00" };
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([GASTO_CREDITO, pagado])),
  );

  renderPage();

  // «Ver» no existe para gastos (historia 9m)
  const botones = (numero: RegExp) =>
    within(screen.getByRole("row", { name: numero }))
      .queryAllByRole("button")
      .map((boton) => boton.textContent);
  await screen.findByRole("row", { name: /FE-200/ });
  expect(botones(/FE-200/)).toEqual(["Resumen de pago", "Abono"]);
  expect(botones(/FE-300/)).toEqual(["Resumen de pago"]);
});

it("compras y gastos van mezclados, con la fecha más reciente primero y, si empatan, el último registrado", async () => {
  // Cada lista llega ordenada como la manda el backend: la más reciente primero
  const compras = [
    { ...COMPRA_CREDITO, id: 1, numero_documento: "C-DIA10", fecha: "2026-12-10", created_at: "2026-12-10T14:00:00Z" },
    { ...COMPRA_CREDITO, id: 2, numero_documento: "C-DIA03", fecha: "2026-12-03", created_at: "2026-12-03T09:00:00Z" },
  ];
  const gastos = [
    { ...GASTO_CREDITO, id: 1, numero_documento: "G-DIA12", fecha: "2026-12-12", created_at: "2026-12-12T08:00:00Z" },
    { ...GASTO_CREDITO, id: 2, numero_documento: "G-DIA10", fecha: "2026-12-10", created_at: "2026-12-10T16:00:00Z" },
    { ...GASTO_CREDITO, id: 3, numero_documento: "G-DIA01", fecha: "2026-12-01", created_at: "2026-12-01T10:00:00Z" },
  ];
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json(compras)),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json(gastos)),
  );

  renderPage();
  await screen.findByRole("row", { name: /G-DIA12/ });

  // El 10 de diciembre empatan: el gasto se registró a las 16:00 y la compra a las 14:00
  expect(visibleNumbers()).toEqual(["G-DIA12", "G-DIA10", "C-DIA10", "C-DIA03", "G-DIA01"]);
});

it("con solo gastos muestra la tabla y no dice No tienes cuentas por pagar pendientes", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([GASTO_CREDITO])),
  );

  renderPage();

  expect(await screen.findByRole("row", { name: /FE-200/ })).toBeInTheDocument();
  expect(screen.queryByText("No tienes cuentas por pagar pendientes.")).not.toBeInTheDocument();
});

it("si falla la lista de gastos dice No pudimos cargar las cuentas por pagar", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])),
    http.get(EXPENSES_PAYABLE_URL, () => new HttpResponse(null, { status: 500 })),
  );

  renderPage();

  expect(
    await screen.findByText("No pudimos cargar las cuentas por pagar. Intenta de nuevo."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

// ---------- Abonar a un gasto (historia 9j) ----------

it("registrar un abono a un gasto envía el monto, el medio, la referencia y la nota, y la lista muestra la deuda nueva", async () => {
  let enviado: unknown = null;
  // Debe $500.000; después del abono de $200.000, el backend lo devuelve debiendo $300.000
  let gasto = GASTO_CREDITO;
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([gasto])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.post(EXPENSE_PAYMENTS_URL, async ({ request, params }) => {
      enviado = { id: params.id, body: await request.json() };
      gasto = { ...GASTO_CREDITO, pagado: "500000.00", saldo: "300000.00" };
      return HttpResponse.json(gasto, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono al gasto FE-200" });
  expect(within(ventana).getByText("Deuda: 500.000 COP")).toBeInTheDocument();
  await user.type(within(ventana).getByLabelText("Monto"), "200000");
  await user.selectOptions(within(ventana).getByLabelText("Medio de pago"), "Nequi");
  await user.type(within(ventana).getByLabelText("Referencia"), "M-55120");
  await user.type(within(ventana).getByLabelText("Nota"), "Arriendo, primera parte");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Abono al gasto FE-200" })).not.toBeInTheDocument(),
  );
  expect(enviado).toEqual({
    id: "1",
    body: {
      monto: "200000",
      nota: "Arriendo, primera parte",
      medio: "Nequi",
      numero_cuenta: "",
      referencia: "M-55120",
    },
  });
  // La lista se volvió a pedir: la fila ya muestra la deuda nueva
  await waitFor(() =>
    expect(screen.getByRole("row", { name: /FE-200/ })).toHaveTextContent("300.000 COP"),
  );
});

it("la ventana del abono a un gasto abre con la cuenta del acreedor ya elegida", async () => {
  let enviado: unknown = null;
  const conCuenta = {
    ...GASTO_CREDITO,
    acreedor_cuenta: { banco: "Bancolombia", numero_cuenta: "0123456789" },
  };
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([conCuenta])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.post(EXPENSE_PAYMENTS_URL, async ({ request }) => {
      enviado = await request.json();
      return HttpResponse.json(conCuenta, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono al gasto FE-200" });

  const medio = within(ventana).getByLabelText<HTMLSelectElement>("Medio de pago");
  expect(medio.selectedOptions[0].textContent).toBe("Bancolombia · 0123456789");
  await user.type(within(ventana).getByLabelText("Monto"), "1000");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  // La cuenta del acreedor se manda como su banco y su número
  await waitFor(() =>
    expect(enviado).toMatchObject({ medio: "Bancolombia", numero_cuenta: "0123456789" }),
  );
});

it("sin cuenta del acreedor, Medio de pago abre sin elegir y ofrece Efectivo y los bancos activos", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([GASTO_CREDITO])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono al gasto FE-200" });

  const medio = within(ventana).getByLabelText<HTMLSelectElement>("Medio de pago");
  await within(ventana).findByRole("option", { name: "Nequi" });
  expect(medio.value).toBe("");
  expect(Array.from(medio.options).map((option) => option.textContent)).toEqual([
    "Elige un medio",
    "Efectivo",
    "Bancolombia",
    "Nequi",
  ]);
});

it("si el backend rechaza el abono al gasto, la ventana muestra el motivo", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([GASTO_CREDITO])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.post(EXPENSE_PAYMENTS_URL, () =>
      HttpResponse.json(
        { error: "business_error", message: "El abono no puede ser mayor que la deuda del gasto" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono al gasto FE-200" });
  await user.type(within(ventana).getByLabelText("Monto"), "999999");
  await user.selectOptions(within(ventana).getByLabelText("Medio de pago"), "Efectivo");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  expect(
    await within(ventana).findByText("El abono no puede ser mayor que la deuda del gasto"),
  ).toBeInTheDocument();
});

// ---------- Resumen de pago de un gasto (historia 9m) ----------

// El gasto de $800.000 con dos abonos: $250.000 y $50.000 desde la cuenta del acreedor
const GASTO_CON_ABONOS = {
  ...GASTO_CREDITO,
  pagado: "300000.00",
  saldo: "500000.00",
  pagos: [
    { id: 49, fecha: "2026-12-10", monto: "250000.00", falta: "550000.00", ...EN_EFECTIVO },
    {
      id: 52,
      fecha: "2026-12-12",
      monto: "50000.00",
      falta: "500000.00",
      medio: "Bancolombia",
      numero_cuenta: "0123456789",
      referencia: "TRX-77",
    },
  ],
};

async function openExpenseSummary(gasto: typeof GASTO_CREDITO) {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([gasto])),
  );
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  return screen.findByRole("dialog", { name: "Resumen de pago FE-200" });
}

it("Resumen de pago de un gasto muestra el número de factura, el acreedor, el total, lo pagado y la deuda", async () => {
  const resumen = await openExpenseSummary(GASTO_CON_ABONOS);

  // El número de factura va en el título de la ventana
  expect(within(resumen).getByText("Acreedor: Arrendador")).toBeInTheDocument();
  expect(within(resumen).getByText("Total: 800.000 COP")).toBeInTheDocument();
  expect(within(resumen).getByText("Pagado: 300.000 COP")).toBeInTheDocument();
  expect(within(resumen).getByText("Deuda: 500.000 COP")).toBeInTheDocument();
});

it("Resumen de pago de un gasto lista cada abono con su fecha, su monto, lo que falta, su medio con la cuenta y su referencia", async () => {
  const resumen = await openExpenseSummary(GASTO_CON_ABONOS);

  const [, primero, segundo] = within(resumen).getAllByRole("row");
  expect(primero).toHaveTextContent("2026-12-10");
  expect(primero).toHaveTextContent("250.000 COP");
  expect(primero).toHaveTextContent("550.000 COP");
  expect(primero).toHaveTextContent("Efectivo");
  expect(segundo).toHaveTextContent("2026-12-12");
  expect(segundo).toHaveTextContent("50.000 COP");
  expect(segundo).toHaveTextContent("500.000 COP");
  expect(segundo).toHaveTextContent("Bancolombia · 0123456789");
  expect(segundo).toHaveTextContent("TRX-77");
});

it("Resumen de pago de un gasto sin abonos dice Todavía no hay abonos", async () => {
  const resumen = await openExpenseSummary({ ...GASTO_CREDITO, pagado: "0.00", saldo: "800000.00" });

  expect(within(resumen).getByText("Todavía no hay abonos.")).toBeInTheDocument();
  expect(within(resumen).queryByRole("table")).not.toBeInTheDocument();
});

// ---------- Quitar un abono (historia 9o) ----------

// Abre el resumen y le da «Quitar» al único abono; devuelve la confirmación
async function askToRemoveOnlyPayment(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  const resumen = await screen.findByRole("dialog", { name: title });
  await user.click(within(resumen).getByRole("button", { name: "Quitar" }));
  const confirmacion = await screen.findByRole("alertdialog", { name: "Quitar el abono" });
  expect(
    within(confirmacion).getByText("¿Seguro que quieres quitar este abono? No se puede deshacer."),
  ).toBeInTheDocument();
  return { resumen, confirmacion };
}

it("Quitar un abono de una compra pide confirmación, lo envía y el resumen muestra la deuda nueva", async () => {
  let enviado: unknown = null;
  // Debe $12.000 con un abono de $3.000; sin él, vuelve a deber los $15.000
  let compra = COMPRA_CREDITO;
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([compra])),
    http.post(CANCEL_PAYMENT_URL, ({ params }) => {
      enviado = { id: params.id, paymentId: params.paymentId };
      compra = { ...COMPRA_CREDITO, pagado: "0.00", saldo: "15000.00", pagos: [] };
      return HttpResponse.json(compra);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const { resumen, confirmacion } = await askToRemoveOnlyPayment(user, "Resumen de pago FAC-100");
  await user.click(within(confirmacion).getByRole("button", { name: "Quitar" }));

  await waitFor(() => expect(enviado).toEqual({ id: "1", paymentId: "31" }));
  // El resumen sigue abierto y ya muestra los datos nuevos
  expect(await within(resumen).findByText("Todavía no hay abonos.")).toBeInTheDocument();
  expect(within(resumen).getByText("Deuda: 15.000 COP")).toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("Quitar un abono de un gasto pide confirmación, lo envía y el resumen muestra la deuda nueva", async () => {
  let enviado: unknown = null;
  // Debe $500.000 con un abono de $300.000; sin él, vuelve a deber los $800.000
  const conAbono = {
    ...GASTO_CREDITO,
    pagos: [{ id: 61, fecha: "2026-12-10", monto: "300000.00", falta: "500000.00", ...EN_EFECTIVO }],
  };
  let gasto = conAbono;
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([gasto])),
    http.post(CANCEL_EXPENSE_PAYMENT_URL, ({ params }) => {
      enviado = { id: params.id, paymentId: params.paymentId };
      gasto = { ...conAbono, pagado: "0.00", saldo: "800000.00", pagos: [] };
      return HttpResponse.json(gasto);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const { resumen, confirmacion } = await askToRemoveOnlyPayment(user, "Resumen de pago FE-200");
  await user.click(within(confirmacion).getByRole("button", { name: "Quitar" }));

  await waitFor(() => expect(enviado).toEqual({ id: "1", paymentId: "61" }));
  expect(await within(resumen).findByText("Todavía no hay abonos.")).toBeInTheDocument();
  expect(within(resumen).getByText("Deuda: 800.000 COP")).toBeInTheDocument();
});

it("Cancelar en la confirmación no quita el abono", async () => {
  let enviado = false;
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])),
    http.post(CANCEL_PAYMENT_URL, () => {
      enviado = true;
      return HttpResponse.json(COMPRA_CREDITO);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const { resumen, confirmacion } = await askToRemoveOnlyPayment(user, "Resumen de pago FAC-100");
  await user.click(within(confirmacion).getByRole("button", { name: "Cancelar" }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(enviado).toBe(false);
  // El abono sigue en el resumen
  expect(within(resumen).getByText("3.000 COP")).toBeInTheDocument();
});

it("si el backend rechaza quitar el abono, el resumen muestra el motivo", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_CREDITO])),
    http.post(CANCEL_PAYMENT_URL, () =>
      HttpResponse.json(
        { error: "business_error", message: "Este abono ya fue quitado" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  const { confirmacion } = await askToRemoveOnlyPayment(user, "Resumen de pago FAC-100");
  await user.click(within(confirmacion).getByRole("button", { name: "Quitar" }));

  expect(await within(confirmacion).findByText("Este abono ya fue quitado")).toBeInTheDocument();
});

// ---------- Gastos vencidos (historia 9k): el backend dice si un gasto está vencido ----------

it("un gasto vencido dice Vencido en la columna Pago", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([{ ...GASTO_CREDITO, vencido: true }])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /FE-200/ });
  expect(row).toHaveTextContent("Vencido");
  expect(row).not.toHaveTextContent("Pendiente");
});

it("un gasto no vencido que debe sigue diciendo Pendiente", async () => {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([{ ...GASTO_CREDITO, vencido: false }])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /FE-200/ });
  expect(row).toHaveTextContent("Pendiente");
  expect(row).not.toHaveTextContent("Vencido");
});

it("Pendientes deja también los gastos vencidos", async () => {
  const vencido = { ...GASTO_CREDITO, vencido: true };
  const pagado = { ...GASTO_CREDITO, id: 2, numero_documento: "FE-300", pagado: "800000.00", saldo: "0.00" };
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([vencido, pagado])),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /FE-200/ });
  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pendientes");

  // Un vencido sigue siendo pendiente: todavía debe
  expect(visibleNumbers()).toEqual(["FE-200"]);
});

// ---------- Buscar y filtrar con gastos (historia 9l) ----------

// Dos compras y dos gastos, con nombres, números, fechas y deudas distintos para cada filtro.
// Cada lista llega como la manda el backend: la más reciente primero
const COMPRA_PEREZ = {
  ...COMPRA_CREDITO,
  id: 21,
  proveedor_nombre: "Distribuidora Pérez",
  numero_documento: "FAC-0012",
  fecha: "2026-12-01",
  fecha_vencimiento: "2026-12-20",
  created_at: "2026-12-01T10:00:00Z",
};
const COMPRA_PAGADA = {
  ...COMPRA_CREDITO,
  id: 22,
  proveedor_nombre: "Lácteos del Norte",
  numero_documento: "FAC-0450",
  fecha: "2026-12-05",
  fecha_vencimiento: "2027-01-05",
  pagado: "15000.00",
  saldo: "0.00",
  created_at: "2026-12-05T10:00:00Z",
};
const GASTO_ARRIENDO = {
  ...GASTO_CREDITO,
  id: 31,
  tercero_nombre: "Arrendador Pérez",
  numero_documento: "FE-0012",
  fecha: "2026-12-03",
  fecha_vencimiento: "2026-12-31",
  created_at: "2026-12-03T10:00:00Z",
};
const GASTO_PAGADO = {
  ...GASTO_CREDITO,
  id: 32,
  tercero_nombre: "Agencia Creativa",
  numero_documento: "PUB-77",
  fecha: "2026-12-10",
  fecha_vencimiento: "2027-01-10",
  pagado: "800000.00",
  saldo: "0.00",
  created_at: "2026-12-10T10:00:00Z",
};

async function renderMixed() {
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([COMPRA_PAGADA, COMPRA_PEREZ])),
    http.get(EXPENSES_PAYABLE_URL, () => HttpResponse.json([GASTO_PAGADO, GASTO_ARRIENDO])),
  );
  renderPage();
  await screen.findByRole("row", { name: /PUB-77/ });
}

it("Buscar proveedor o acreedor encuentra compras y gastos por el nombre, sin importar mayúsculas ni tildes", async () => {
  const user = userEvent.setup();
  await renderMixed();

  // «perez» encuentra a la Distribuidora Pérez (compra) y al Arrendador Pérez (gasto)
  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "perez");

  expect(visibleNumbers()).toEqual(["FE-0012", "FAC-0012"]);
});

it("Buscar factura encuentra compras y gastos por el número", async () => {
  const user = userEvent.setup();
  await renderMixed();

  // «0012» está en FAC-0012 (compra) y en FE-0012 (gasto)
  await user.type(screen.getByLabelText("Buscar factura"), "0012");

  expect(visibleNumbers()).toEqual(["FE-0012", "FAC-0012"]);
});

it("Fecha desde y Fecha hasta filtran compras y gastos por su fecha, con las dos puntas incluidas", async () => {
  const user = userEvent.setup();
  await renderMixed();

  // Del 3 al 5: el gasto del 3 y la compra del 5, las dos puntas
  await user.type(screen.getByLabelText("Fecha desde"), "2026-12-03");
  await user.type(screen.getByLabelText("Fecha hasta"), "2026-12-05");

  expect(visibleNumbers()).toEqual(["FAC-0450", "FE-0012"]);
});

it("Vence desde y Vence hasta filtran compras y gastos por su vencimiento", async () => {
  const user = userEvent.setup();
  await renderMixed();

  // Vencen del 31 de diciembre al 5 de enero: el gasto del 31 y la compra del 5
  await user.type(screen.getByLabelText("Vence desde"), "2026-12-31");
  await user.type(screen.getByLabelText("Vence hasta"), "2027-01-05");

  expect(visibleNumbers()).toEqual(["FAC-0450", "FE-0012"]);
});

it("Pendientes y Pagados aplican a compras y gastos, combinados con la búsqueda", async () => {
  const user = userEvent.setup();
  await renderMixed();

  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pendientes");
  expect(visibleNumbers()).toEqual(["FE-0012", "FAC-0012"]);

  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pagados");
  expect(visibleNumbers()).toEqual(["PUB-77", "FAC-0450"]);

  // Pagados + «agencia»: solo el gasto pagado de la Agencia Creativa
  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "agencia");
  expect(visibleNumbers()).toEqual(["PUB-77"]);
});

it("sin coincidencias entre compras y gastos dice No hay cuentas por pagar que coincidan con los filtros", async () => {
  const user = userEvent.setup();
  await renderMixed();

  // Pendientes + «agencia»: la Agencia Creativa ya está pagada
  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pendientes");
  await user.type(screen.getByLabelText("Buscar proveedor o acreedor"), "agencia");

  expect(
    screen.getByText("No hay cuentas por pagar que coincidan con los filtros"),
  ).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("el error de quitar un abono no aparece al elegir otro abono", async () => {
  // Code review del módulo: el error del primer intento no debe pasar a la confirmación del segundo
  const conDosAbonos = {
    ...COMPRA_CREDITO,
    pagos: [
      { id: 71, fecha: "2026-12-12", monto: "3000.00", falta: "12000.00", ...EN_EFECTIVO },
      { id: 72, fecha: "2026-12-13", monto: "1000.00", falta: "11000.00", ...EN_EFECTIVO },
    ],
  };
  server.use(
    http.get(ACCOUNTS_PAYABLE_URL, () => HttpResponse.json([conDosAbonos])),
    http.post(CANCEL_PAYMENT_URL, () =>
      HttpResponse.json(
        { error: "business_error", message: "Este abono ya fue quitado" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago FAC-100" });
  const [primero, segundo] = within(resumen).getAllByRole("button", { name: "Quitar" });

  await user.click(primero);
  let confirmacion = await screen.findByRole("alertdialog", { name: "Quitar el abono" });
  await user.click(within(confirmacion).getByRole("button", { name: "Quitar" }));
  await within(confirmacion).findByText("Este abono ya fue quitado");
  await user.click(within(confirmacion).getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

  await user.click(segundo);
  confirmacion = await screen.findByRole("alertdialog", { name: "Quitar el abono" });
  expect(within(confirmacion).queryByText("Este abono ya fue quitado")).not.toBeInTheDocument();
});
