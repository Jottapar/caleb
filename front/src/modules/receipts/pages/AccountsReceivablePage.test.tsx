import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { AccountsReceivablePage } from "./AccountsReceivablePage";

const ACCOUNTS_RECEIVABLE_URL = "/api/v1/receipts/accounts-receivable";
const THIRD_PARTIES_URL = "/api/v1/third-parties";
const BANKS_URL = "/api/v1/banks";

// El catálogo de bancos activos, para el desplegable «Medio de pago» (historia 6b)
const BANKS = [
  { id: 1, nombre: "Bancolombia" },
  { id: 2, nombre: "Nequi" },
];

const CLIENTE = {
  id: 1,
  tipo: "cliente",
  nombre: "Cliente Uno",
  documento: "",
  email: "",
  telefono: "",
  activo: true,
};

const RECIBO_CREDITO = {
  id: 1,
  tercero_id: 1,
  cliente_nombre: "Cliente Uno",
  numero: "R-0002",
  fecha: "2026-11-11",
  condicion: "credito",
  fecha_vencimiento: "2026-12-01",
  estado: "emitido",
  subtotal: "10000.00",
  impuestos_total: "0.00",
  total: "10000.00",
  notas: "",
  pagado: "0.00",
  saldo: "10000.00",
  vencido: false,
  cliente_cuenta: null,
  pagos: [],
  lineas: [],
};

function renderPage() {
  renderWithProviders([{ path: "/", element: <AccountsReceivablePage /> }]);
}

it("muestra la página de Cuentas por cobrar con cliente, deuda y vencimiento", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([RECIBO_CREDITO])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(row).toHaveTextContent("Cliente Uno");
  expect(row).toHaveTextContent("10000.00");
  expect(row).toHaveTextContent("2026-12-01");
});

it("muestra el nombre del cliente aunque ya no esté en la lista de clientes", async () => {
  // Un cliente eliminado no sale de GET /third-parties, pero su recibo conserva el nombre.
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([{ ...RECIBO_CREDITO, cliente_nombre: "Cliente Eliminado" }]),
    ),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(row).toHaveTextContent("Cliente Eliminado");
});

it("el detalle desde Cuentas por cobrar no ofrece Imprimir", async () => {
  // Imprimir es solo desde el detalle de Recibos (historia 4k)
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([{ ...RECIBO_CREDITO, lineas_fichas: [] }]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const detalle = await screen.findByRole("dialog", { name: "Recibo R-0002" });

  expect(within(detalle).getByRole("button", { name: "Cerrar" })).toBeInTheDocument();
  expect(within(detalle).queryByRole("button", { name: "Imprimir" })).not.toBeInTheDocument();
});

// ---------- Resumen de pago (historia 5c) ----------

it("cada cuenta por cobrar tiene un botón Resumen de pago", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([RECIBO_CREDITO])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(within(row).getByRole("button", { name: "Ver" })).toBeInTheDocument();
  expect(within(row).getByRole("button", { name: "Resumen de pago" })).toBeInTheDocument();
});

it("Resumen de pago muestra el número, el cliente, el total, lo pagado y la deuda", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, total: "10000.00", pagado: "4000.00", saldo: "6000.00" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago R-0002" });

  expect(resumen).toHaveTextContent("Cliente: Cliente Uno");
  expect(resumen).toHaveTextContent("Total: 10000.00");
  expect(resumen).toHaveTextContent("Pagado: 4000.00");
  expect(resumen).toHaveTextContent("Deuda: 6000.00");
});

it("Resumen de pago lista cada abono con su fecha, su monto y lo que falta", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        {
          ...RECIBO_CREDITO,
          total: "10000.00",
          pagado: "5000.00",
          saldo: "5000.00",
          pagos: [
            { fecha: "2026-12-01", monto: "3000.00", falta: "7000.00" },
            { fecha: "2026-12-05", monto: "2000.00", falta: "5000.00" },
          ],
        },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago R-0002" });

  // La primera fila es el encabezado (Fecha, Abono, Falta); los abonos, en el orden de la API
  const [, primero, segundo] = within(resumen).getAllByRole("row");
  expect(primero).toHaveTextContent("2026-12-01");
  expect(primero).toHaveTextContent("3000.00");
  expect(primero).toHaveTextContent("7000.00");
  expect(segundo).toHaveTextContent("2026-12-05");
  expect(segundo).toHaveTextContent("2000.00");
  expect(segundo).toHaveTextContent("5000.00");
});

it("Resumen de pago sin abonos dice Todavía no hay abonos", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([RECIBO_CREDITO])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago R-0002" });

  expect(resumen).toHaveTextContent("Todavía no hay abonos");
});

// ---------- Abonos de clientes (historia 6) ----------

const PAYMENTS_URL = "/api/v1/receipts/:id/payments";

it("cada cuenta por cobrar tiene un botón Abono", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([RECIBO_CREDITO])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(within(row).getByRole("button", { name: "Abono" })).toBeInTheDocument();
});

it("registrar un abono envía el monto y la nota, y el resumen muestra el abono nuevo", async () => {
  let enviado: unknown = null;
  // Antes del abono el recibo no tiene pagos; después, el backend ya lo devuelve con el abono.
  let recibo = RECIBO_CREDITO;
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([recibo])),
    http.post(PAYMENTS_URL, async ({ request, params }) => {
      enviado = { id: params.id, body: await request.json() };
      recibo = {
        ...RECIBO_CREDITO,
        pagado: "2500.50",
        saldo: "7499.50",
        pagos: [{ fecha: "2026-12-11", monto: "2500.50", falta: "7499.50" }],
      } as typeof RECIBO_CREDITO;
      return HttpResponse.json(recibo, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono al recibo R-0002" });
  await user.type(within(ventana).getByLabelText("Monto"), "2500.50");
  await user.type(within(ventana).getByLabelText("Nota"), "Pagó por Nequi");
  await user.selectOptions(within(ventana).getByLabelText("Medio de pago"), "Efectivo");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Abono al recibo R-0002" })).not.toBeInTheDocument(),
  );
  expect(enviado).toEqual({
    id: "1",
    body: {
      monto: "2500.50",
      nota: "Pagó por Nequi",
      medio: "Efectivo",
      numero_cuenta: "",
      referencia: "",
    },
  });

  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago R-0002" });
  const [, abono] = within(resumen).getAllByRole("row");
  expect(abono).toHaveTextContent("2026-12-11");
  expect(abono).toHaveTextContent("2500.50");
  expect(abono).toHaveTextContent("7499.50");
});

it("si el backend rechaza el abono, la ventana muestra el motivo", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([RECIBO_CREDITO])),
    http.post(PAYMENTS_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "El abono no puede ser mayor que la deuda del recibo",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono al recibo R-0002" });
  await user.type(within(ventana).getByLabelText("Monto"), "99999");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  expect(
    await within(ventana).findByText("El abono no puede ser mayor que la deuda del recibo"),
  ).toBeInTheDocument();
});

it("cada cuenta por cobrar muestra su estado de pago: Pendiente o Pagado", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0002", saldo: "4000.00" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0003", pagado: "10000.00", saldo: "0.00" },
      ]),
    ),
  );

  renderPage();

  expect(await screen.findByRole("row", { name: /R-0002/ })).toHaveTextContent("Pendiente");
  expect(screen.getByRole("row", { name: /R-0003/ })).toHaveTextContent("Pagado");
});

it("un recibo pagado no tiene botón Abono", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([{ ...RECIBO_CREDITO, pagado: "10000.00", saldo: "0.00" }]),
    ),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(within(row).getByRole("button", { name: "Resumen de pago" })).toBeInTheDocument();
  expect(within(row).queryByRole("button", { name: "Abono" })).not.toBeInTheDocument();
});

// ---------- Cambiar el vencimiento (historia 14) ----------

const DUE_DATE_URL = "/api/v1/receipts/:id/due-date";

it("cada cuenta pendiente tiene un botón Cambiar vencimiento", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([RECIBO_CREDITO])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(within(row).getByRole("button", { name: "Cambiar vencimiento" })).toBeInTheDocument();
});

it("un recibo pagado no tiene botón Cambiar vencimiento", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([{ ...RECIBO_CREDITO, pagado: "10000.00", saldo: "0.00" }]),
    ),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(
    within(row).queryByRole("button", { name: "Cambiar vencimiento" }),
  ).not.toBeInTheDocument();
});

it("Cambiar vencimiento empieza con la fecha actual, envía la nueva y la lista la muestra", async () => {
  let enviado: unknown = null;
  let recibo = RECIBO_CREDITO;
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([recibo])),
    http.patch(DUE_DATE_URL, async ({ request, params }) => {
      enviado = { id: params.id, body: await request.json() };
      recibo = { ...RECIBO_CREDITO, fecha_vencimiento: "2026-12-24" };
      return HttpResponse.json(recibo);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Cambiar vencimiento" }));
  const ventana = await screen.findByRole("dialog", { name: "Cambiar vencimiento R-0002" });
  const fecha = within(ventana).getByLabelText("Fecha de vencimiento");
  expect(fecha).toHaveValue("2026-12-01");
  await user.clear(fecha);
  await user.type(fecha, "2026-12-24");
  await user.click(within(ventana).getByRole("button", { name: "Guardar" }));

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Cambiar vencimiento R-0002" }),
    ).not.toBeInTheDocument(),
  );
  expect(enviado).toEqual({ id: "1", body: { fecha_vencimiento: "2026-12-24" } });
  expect(await screen.findByRole("row", { name: /2026-12-24/ })).toHaveTextContent("R-0002");
});

it("si el backend rechaza la fecha, la ventana muestra el motivo", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([RECIBO_CREDITO])),
    http.patch(DUE_DATE_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "La fecha de vencimiento no puede ser anterior a hoy",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Cambiar vencimiento" }));
  const ventana = await screen.findByRole("dialog", { name: "Cambiar vencimiento R-0002" });
  const fecha = within(ventana).getByLabelText("Fecha de vencimiento");
  await user.clear(fecha);
  await user.type(fecha, "2020-01-01");
  await user.click(within(ventana).getByRole("button", { name: "Guardar" }));

  expect(
    await within(ventana).findByText("La fecha de vencimiento no puede ser anterior a hoy"),
  ).toBeInTheDocument();
});

it("el detalle de un recibo a crédito muestra su vencimiento", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([{ ...RECIBO_CREDITO, lineas_fichas: [] }]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const detalle = await screen.findByRole("dialog", { name: "Recibo R-0002" });

  expect(detalle).toHaveTextContent("Vence: 2026-12-01");
});

// Búsqueda (historia 5e): dos campos, «Buscar cliente» y «Buscar número», con coincidencia parcial.

it("Buscar cliente filtra por parte del nombre, sin importar mayúsculas ni tildes", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0001", cliente_nombre: "José Pérez" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0002", cliente_nombre: "Ana Gómez" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0001/ });
  await user.type(screen.getByLabelText("Buscar cliente"), "PEREZ");

  expect(screen.getByRole("row", { name: /José Pérez/ })).toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /Ana Gómez/ })).not.toBeInTheDocument();
});

it("Buscar número filtra por parte del número del recibo", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0012" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0034" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });
  await user.type(screen.getByLabelText("Buscar número"), "0012");

  expect(screen.getByRole("row", { name: /R-0012/ })).toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /R-0034/ })).not.toBeInTheDocument();
});

it("Buscar número no distingue mayúsculas", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([{ ...RECIBO_CREDITO, id: 1, numero: "R-0012" }]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });
  await user.type(screen.getByLabelText("Buscar número"), "r-0012");

  expect(screen.getByRole("row", { name: /R-0012/ })).toBeInTheDocument();
});

it("Buscar cliente y Buscar número se combinan", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0012", cliente_nombre: "José Pérez" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0034", cliente_nombre: "José Pérez" },
        { ...RECIBO_CREDITO, id: 3, numero: "R-0120", cliente_nombre: "Ana Gómez" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });
  await user.type(screen.getByLabelText("Buscar cliente"), "jose");
  await user.type(screen.getByLabelText("Buscar número"), "12");

  expect(screen.getByRole("row", { name: /R-0012/ })).toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /R-0034/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /R-0120/ })).not.toBeInTheDocument();
});

it("sin coincidencias muestra un mensaje, y al vaciar la búsqueda vuelve la lista completa", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0012" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0034" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });
  const buscarCliente = screen.getByLabelText("Buscar cliente");
  await user.type(buscarCliente, "nadie");

  expect(
    screen.getByText("No hay cuentas por cobrar que coincidan con los filtros"),
  ).toBeInTheDocument();

  await user.clear(buscarCliente);

  expect(screen.getByRole("row", { name: /R-0012/ })).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /R-0034/ })).toBeInTheDocument();
});

// Estado de pago (historia 5f): «Todos», «Pendientes» o «Pagados». Pagado es deuda 0.

it("Estado de pago abre en Todos y muestra pendientes y pagados", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0012", saldo: "10000.00" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0034", saldo: "0.00" },
      ]),
    ),
  );

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });

  expect(screen.getByLabelText("Estado de pago")).toHaveDisplayValue("Todos");
  expect(screen.getByRole("row", { name: /R-0034/ })).toBeInTheDocument();
});

it("Estado de pago en Pendientes muestra solo los recibos que deben", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0012", saldo: "10000.00" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0034", saldo: "0.00" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });
  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pendientes");

  expect(screen.getByRole("row", { name: /R-0012/ })).toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /R-0034/ })).not.toBeInTheDocument();
});

it("Estado de pago en Pagados muestra solo los recibos que ya no deben", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0012", saldo: "10000.00" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0034", saldo: "0.00" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });
  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pagados");

  expect(screen.getByRole("row", { name: /R-0034/ })).toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /R-0012/ })).not.toBeInTheDocument();
});

it("Estado de pago se combina con la búsqueda", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0012", cliente_nombre: "José Pérez", saldo: "10000.00" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0034", cliente_nombre: "José Pérez", saldo: "0.00" },
        { ...RECIBO_CREDITO, id: 3, numero: "R-0120", cliente_nombre: "Ana Gómez", saldo: "10000.00" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });
  await user.selectOptions(screen.getByLabelText("Estado de pago"), "Pendientes");
  await user.type(screen.getByLabelText("Buscar cliente"), "jose");

  expect(screen.getByRole("row", { name: /R-0012/ })).toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /R-0034/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /R-0120/ })).not.toBeInTheDocument();
});

it("sin coincidencias en el estado de pago muestra el mensaje, y al volver a Todos vuelve la lista", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        { ...RECIBO_CREDITO, id: 1, numero: "R-0012", saldo: "10000.00" },
        { ...RECIBO_CREDITO, id: 2, numero: "R-0034", saldo: "5000.00" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByRole("row", { name: /R-0012/ });
  const estadoDePago = screen.getByLabelText("Estado de pago");
  await user.selectOptions(estadoDePago, "Pagados");

  expect(
    screen.getByText("No hay cuentas por cobrar que coincidan con los filtros"),
  ).toBeInTheDocument();

  await user.selectOptions(estadoDePago, "Todos");

  expect(screen.getByRole("row", { name: /R-0012/ })).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /R-0034/ })).toBeInTheDocument();
});

// Vencidos (historia 5g): el backend dice si un recibo está vencido; el front solo lo muestra.

it("un recibo vencido dice Vencido en la columna Pago", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([{ ...RECIBO_CREDITO, vencido: true }]),
    ),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(row).toHaveTextContent("Vencido");
  expect(row).not.toHaveTextContent("Pendiente");
});

it("un recibo no vencido que debe sigue diciendo Pendiente", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([{ ...RECIBO_CREDITO, vencido: false }]),
    ),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0002/ });
  expect(row).toHaveTextContent("Pendiente");
  expect(row).not.toHaveTextContent("Vencido");
});

// Medio de pago y referencia del abono (historia 6b)

const RECIBO_CON_CUENTA = {
  ...RECIBO_CREDITO,
  cliente_cuenta: { banco: "Bancolombia", numero_cuenta: "0123456789" },
};

// Abre la ventana del abono con un handler que guarda lo que se envía
async function openPaymentDialog(recibo: typeof RECIBO_CREDITO | typeof RECIBO_CON_CUENTA) {
  const enviado: { body: unknown } = { body: null };
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([recibo])),
    http.post(PAYMENTS_URL, async ({ request }) => {
      enviado.body = await request.json();
      return HttpResponse.json(recibo, { status: 201 });
    }),
  );
  const user = userEvent.setup();
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono al recibo R-0002" });
  return { user, ventana, enviado };
}

it("con cuenta del cliente, Abono abre con ella elegida y envía medio, cuenta y referencia", async () => {
  const { user, ventana, enviado } = await openPaymentDialog(RECIBO_CON_CUENTA);

  expect(within(ventana).getByLabelText("Medio de pago")).toHaveDisplayValue(
    "Bancolombia · 0123456789",
  );
  await user.type(within(ventana).getByLabelText("Monto"), "5000");
  await user.type(within(ventana).getByLabelText("Referencia"), "TRX-88213");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() =>
    expect(enviado.body).toEqual({
      monto: "5000",
      nota: "",
      medio: "Bancolombia",
      numero_cuenta: "0123456789",
      referencia: "TRX-88213",
    }),
  );
});

it("elegir Efectivo envía el medio sin cuenta", async () => {
  // El cliente tiene cuenta, pero esta vez pagó en efectivo
  const { user, ventana, enviado } = await openPaymentDialog(RECIBO_CON_CUENTA);

  await user.selectOptions(within(ventana).getByLabelText("Medio de pago"), "Efectivo");
  await user.type(within(ventana).getByLabelText("Monto"), "5000");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() =>
    expect(enviado.body).toEqual({
      monto: "5000",
      nota: "",
      medio: "Efectivo",
      numero_cuenta: "",
      referencia: "",
    }),
  );
});

it("elegir otro banco envía su nombre sin cuenta", async () => {
  const { user, ventana, enviado } = await openPaymentDialog(RECIBO_CON_CUENTA);

  await user.selectOptions(within(ventana).getByLabelText("Medio de pago"), "Nequi");
  await user.type(within(ventana).getByLabelText("Monto"), "5000");
  await user.type(within(ventana).getByLabelText("Referencia"), "M-55120");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  await waitFor(() =>
    expect(enviado.body).toEqual({
      monto: "5000",
      nota: "",
      medio: "Nequi",
      numero_cuenta: "",
      referencia: "M-55120",
    }),
  );
});

it("sin cuenta del cliente, Abono abre sin medio y muestra el error del backend al registrar", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(BANKS_URL, () => HttpResponse.json(BANKS)),
    http.get(ACCOUNTS_RECEIVABLE_URL, () => HttpResponse.json([RECIBO_CREDITO])),
    http.post(PAYMENTS_URL, () =>
      HttpResponse.json(
        { error: "business_error", message: "El medio de pago es obligatorio" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Abono" }));
  const ventana = await screen.findByRole("dialog", { name: "Abono al recibo R-0002" });

  expect(within(ventana).getByLabelText("Medio de pago")).toHaveDisplayValue("Elige un medio");
  expect(within(ventana).queryByRole("option", { name: /0123456789/ })).not.toBeInTheDocument();
  await user.type(within(ventana).getByLabelText("Monto"), "5000");
  await user.click(within(ventana).getByRole("button", { name: "Registrar abono" }));

  expect(await within(ventana).findByText("El medio de pago es obligatorio")).toBeInTheDocument();
});

it("el resumen de pago muestra el medio con la cuenta y la referencia de cada abono", async () => {
  server.use(
    http.get(THIRD_PARTIES_URL, () => HttpResponse.json([CLIENTE])),
    http.get(ACCOUNTS_RECEIVABLE_URL, () =>
      HttpResponse.json([
        {
          ...RECIBO_CON_CUENTA,
          pagos: [
            {
              fecha: "2026-12-11",
              monto: "5000.00",
              falta: "5000.00",
              medio: "Bancolombia",
              numero_cuenta: "0123456789",
              referencia: "TRX-88213",
            },
            {
              fecha: "2026-12-12",
              monto: "2000.00",
              falta: "3000.00",
              medio: "Efectivo",
              numero_cuenta: "",
              referencia: "",
            },
          ],
        },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Resumen de pago" }));
  const resumen = await screen.findByRole("dialog", { name: "Resumen de pago R-0002" });
  const [, porBanco, enEfectivo] = within(resumen).getAllByRole("row");

  expect(porBanco).toHaveTextContent("Bancolombia · 0123456789");
  expect(porBanco).toHaveTextContent("TRX-88213");
  expect(enEfectivo).toHaveTextContent("Efectivo");
  expect(enEfectivo).not.toHaveTextContent("·");
});
