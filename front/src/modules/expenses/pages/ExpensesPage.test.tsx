import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { chooseThirdParty, clickThirdPartyOption, thirdPartiesHandler, typeInThirdParty } from "../../../shared/test/thirdPartyHelpers";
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
  adjunto_ruta: "",
};

// Los catálogos del formulario y la lista de gastos (por defecto, vacía).
function serve(gastos: unknown[] = []) {
  server.use(
    http.get("/api/v1/expense-types", () => HttpResponse.json(TIPOS)),
    thirdPartiesHandler(TERCEROS),
    http.get(URL, () => HttpResponse.json(gastos)),
  );
}

function renderPage() {
  renderWithProviders([{ path: "/", element: <ExpensesPage /> }]);
}

// Abre el diálogo de registrar y espera a que el formulario tenga sus catálogos.
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Registrar gasto" }),
  );
  const dialog = await screen.findByRole("dialog");
  // El formulario aparece cuando llegan los tipos de gasto
  await within(dialog).findByRole("option", { name: "Marketing" });
  return dialog;
}

async function fillAndSubmit(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.type(within(dialog).getByLabelText("Fecha"), "2026-12-01");
  await user.type(within(dialog).getByLabelText("Número de factura"), "FE-100");
  await chooseThirdParty(user, dialog, "Acreedor", "Arrendador");
  await user.type(
    within(dialog).getByLabelText("Descripción"),
    "Pauta en redes",
  );
  await user.type(within(dialog).getByLabelText("Monto"), "200000");
  await user.selectOptions(
    within(dialog).getByLabelText("Tipo de gasto"),
    "Marketing",
  );
  await user.selectOptions(
    within(dialog).getByLabelText("Condición"),
    "Contado",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar gasto" }),
  );
}

// ---------- Listar (historia 10b) ----------

it("muestra los gastos con fecha, factura, acreedor, tipo, monto y condición", async () => {
  serve([GASTO]);

  renderPage();

  const fila = (await screen.findByRole("cell", { name: "FE-100" })).closest(
    "tr",
  )!;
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
    "Adjuntar",
    "EditarEliminar",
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

  expect(
    await screen.findByRole("cell", { name: "FE-100" }),
  ).toBeInTheDocument();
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

  expect(
    await screen.findByText("No tienes gastos registrados"),
  ).toBeInTheDocument();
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
  expect(
    screen.queryByText("No tienes gastos registrados"),
  ).not.toBeInTheDocument();
});

// ---------- Registrar (historia 10), ahora dentro del diálogo ----------

it("el acreedor al registrar un gasto busca en el backend solo activos", async () => {
  serve();
  const peticiones: URLSearchParams[] = [];
  server.use(
    http.get("/api/v1/third-parties", ({ request }) => {
      const params = new globalThis.URL(request.url).searchParams;
      peticiones.push(params);
      return HttpResponse.json({ items: [TERCEROS[0]], total: 1 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await typeInThirdParty(user, dialog, "Acreedor", "Arrendador");
  // Se elige cuando ya salio la busqueda completa: sale al dejar de escribir
  await waitFor(() =>
    expect(peticiones.some((params) => params.get("search") === "Arrendador")).toBe(true),
  );
  await clickThirdPartyOption(user, "Arrendador");

  expect(within(dialog).getByRole("combobox", { name: "Acreedor" })).toHaveValue("Arrendador");
  // La peticion de lo que se escribio. No es la ultima: al elegir, el selector vuelve a buscar
  // sin texto, para que al reabrir la lista se vean los demas (code review de la 2r).
  const ultima = peticiones.find((params) => params.get("search") === "Arrendador");
  expect(ultima?.get("tipo")).toBe("acreedor");
  expect(ultima?.get("activo")).toBe("true");
  expect(ultima?.get("search")).toBe("Arrendador");
});

it("muestra el mensaje de la API cuando rechaza el gasto", async () => {
  serve();
  server.use(
    http.post(URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "Ya registraste la factura FE-100 de este acreedor",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await fillAndSubmit(dialog, user);

  expect(
    await within(dialog).findByText(
      "Ya registraste la factura FE-100 de este acreedor",
    ),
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
    "Documento",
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
      return HttpResponse.json(
        { ...GASTO, condicion: "credito" },
        { status: 201 },
      );
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.type(within(dialog).getByLabelText("Fecha"), "2026-12-01");
  await user.type(within(dialog).getByLabelText("Número de factura"), "FE-100");
  await chooseThirdParty(user, dialog, "Acreedor", "Arrendador");
  await user.type(
    within(dialog).getByLabelText("Descripción"),
    "Pauta en redes",
  );
  await user.type(within(dialog).getByLabelText("Monto"), "200000");
  await user.selectOptions(
    within(dialog).getByLabelText("Tipo de gasto"),
    "Marketing",
  );
  await user.selectOptions(
    within(dialog).getByLabelText("Condición"),
    "Crédito",
  );
  await user.type(within(dialog).getByLabelText("Vencimiento"), "2026-12-31");
  await user.click(
    within(dialog).getByRole("button", { name: "Registrar gasto" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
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
  expect(
    within(dialog).queryByLabelText("Vencimiento"),
  ).not.toBeInTheDocument();
  await user.selectOptions(condicion, "Crédito");
  expect(within(dialog).getByLabelText("Vencimiento")).toBeInTheDocument();
  await user.selectOptions(condicion, "Contado");
  expect(
    within(dialog).queryByLabelText("Vencimiento"),
  ).not.toBeInTheDocument();
});

// ---------- Documento del gasto (historia 10f) ----------

const PDF = () =>
  new File(["%PDF-1.4 factura"], "factura.pdf", { type: "application/pdf" });

it("adjunta un PDF desde «Adjuntar» y la fila pasa a mostrar «Ver documento»", async () => {
  let gastos = [GASTO];
  serve();
  let subido = "";
  server.use(
    http.get(URL, () => HttpResponse.json(gastos)),
    http.put(`${URL}/1/document`, async ({ request }) => {
      // Como en las pruebas de productos: el cuerpo multipart se lee como texto (jsdom y MSW no
      // se entienden con `formData()`)
      subido = await request.text();
      gastos = [{ ...GASTO, adjunto_ruta: "empresas/luna-1/gastos/1-abc.pdf" }];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  await user.upload(
    await screen.findByLabelText("Adjuntar documento de FE-100"),
    PDF(),
  );

  expect(
    await screen.findByRole("link", { name: "Ver documento" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Adjuntar" }),
  ).not.toBeInTheDocument();
  // jsdom pierde el nombre y el contenido del archivo al armar el envio; el tipo si llega
  expect(subido).toContain("Content-Type: application/pdf");
});

it("«Ver documento» abre el documento del gasto", async () => {
  serve([{ ...GASTO, adjunto_ruta: "empresas/luna-1/gastos/1-abc.pdf" }]);

  renderPage();

  const enlace = await screen.findByRole("link", { name: "Ver documento" });
  expect(enlace.getAttribute("href")).toContain("/expenses/1/document");
  expect(enlace).toHaveAttribute("target", "_blank");
});

it("muestra el motivo cuando el backend rechaza el documento", async () => {
  serve([GASTO]);
  server.use(
    http.put(`${URL}/1/document`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "El documento no puede pesar mas de 5 MB",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();
  renderPage();

  await user.upload(
    await screen.findByLabelText("Adjuntar documento de FE-100"),
    PDF(),
  );

  expect(
    await screen.findByText("El documento no puede pesar mas de 5 MB"),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Adjuntar" })).toBeInTheDocument();
});

it("al registrar con un documento, se crea el gasto y se sube su documento", async () => {
  let gastos: unknown[] = [];
  const pedidos: string[] = [];
  serve();
  server.use(
    http.get(URL, () => HttpResponse.json(gastos)),
    http.post(URL, () => {
      pedidos.push("gasto");
      gastos = [GASTO];
      return HttpResponse.json(GASTO, { status: 201 });
    }),
    http.put(`${URL}/1/document`, () => {
      pedidos.push("documento");
      gastos = [{ ...GASTO, adjunto_ruta: "empresas/luna-1/gastos/1-abc.pdf" }];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.upload(within(dialog).getByLabelText("Documento"), PDF());
  await fillAndSubmit(dialog, user);

  expect(
    await screen.findByRole("link", { name: "Ver documento" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  // El documento se sube a un gasto que ya existe: primero se crea el gasto
  expect(pedidos).toEqual(["gasto", "documento"]);
});

it("si el documento falla al registrar, el gasto queda y se avisa el motivo", async () => {
  let gastos: unknown[] = [];
  serve();
  server.use(
    http.get(URL, () => HttpResponse.json(gastos)),
    http.post(URL, () => {
      gastos = [GASTO];
      return HttpResponse.json(GASTO, { status: 201 });
    }),
    http.put(`${URL}/1/document`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "El documento no puede pesar mas de 5 MB",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.upload(within(dialog).getByLabelText("Documento"), PDF());
  await fillAndSubmit(dialog, user);

  expect(
    await screen.findByText(
      "El gasto se registró, pero el documento no: El documento no puede pesar mas de 5 MB",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    await screen.findByRole("cell", { name: "FE-100" }),
  ).toBeInTheDocument();
});

// ---------- Cambiar y quitar el documento (historia 10k) ----------

const CON_DOCUMENTO = { ...GASTO, adjunto_ruta: "empresas/luna-1/gastos/1-viejo.pdf" };

it("«Cambiar» sube otro archivo y «Ver documento» abre el nuevo", async () => {
  let gastos = [CON_DOCUMENTO];
  serve();
  server.use(
    http.get(URL, () => HttpResponse.json(gastos)),
    http.put(`${URL}/1/document`, () => {
      gastos = [{ ...GASTO, adjunto_ruta: "empresas/luna-1/gastos/1-nuevo.pdf" }];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  await user.upload(await screen.findByLabelText("Cambiar documento de FE-100"), PDF());

  await waitFor(() =>
    expect(screen.getByRole("link", { name: "Ver documento" }).getAttribute("href")).toContain(
      "1-nuevo.pdf",
    ),
  );
});

it("«Quitar» pide confirmación y, al confirmar, la fila vuelve a mostrar «Adjuntar»", async () => {
  let gastos = [CON_DOCUMENTO];
  let quitado = false;
  serve();
  server.use(
    http.get(URL, () => HttpResponse.json(gastos)),
    http.delete(`${URL}/1/document`, () => {
      quitado = true;
      gastos = [GASTO];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  await user.click(await screen.findByRole("button", { name: "Quitar" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(
    within(dialog).getByText("¿Seguro que quieres quitar el documento? No se puede deshacer."),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Quitar" }));

  expect(await screen.findByRole("button", { name: "Adjuntar" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Ver documento" })).not.toBeInTheDocument();
  expect(quitado).toBe(true);
});

it("al cancelar «Quitar», el documento se queda", async () => {
  let quitado = false;
  serve([CON_DOCUMENTO]);
  server.use(
    http.delete(`${URL}/1/document`, () => {
      quitado = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  await user.click(await screen.findByRole("button", { name: "Quitar" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(screen.getByRole("link", { name: "Ver documento" })).toBeInTheDocument();
  expect(quitado).toBe(false);
});

it("muestra el motivo cuando el documento nuevo se rechaza", async () => {
  serve([CON_DOCUMENTO]);
  server.use(
    http.put(`${URL}/1/document`, () =>
      HttpResponse.json(
        { error: "business_error", message: "El documento debe ser JPG, PNG, WebP o PDF" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();
  renderPage();

  await user.upload(await screen.findByLabelText("Cambiar documento de FE-100"), PDF());

  expect(
    await screen.findByText("El documento debe ser JPG, PNG, WebP o PDF"),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Ver documento" })).toBeInTheDocument();
});

// ---------- Editar (historia 10c) ----------

// Abre «Editar» del gasto FE-100 y espera a que el formulario tenga sus catálogos.
async function openEdit(user: ReturnType<typeof userEvent.setup>) {
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Editar FE-100" }),
  );
  const dialog = await screen.findByRole("dialog");
  // El formulario aparece cuando llegan los tipos de gasto
  await within(dialog).findByRole("option", { name: "Marketing" });
  return dialog;
}

it("«Editar» abre el formulario con los datos del gasto y la factura sin poder cambiarse", async () => {
  serve([GASTO]);
  const user = userEvent.setup();

  const dialog = await openEdit(user);

  expect(within(dialog).getByLabelText("Fecha")).toHaveValue("2026-12-01");
  expect(within(dialog).getByLabelText("Número de factura")).toHaveValue(
    "FE-100",
  );
  expect(within(dialog).getByLabelText("Número de factura")).toBeDisabled();
  expect(within(dialog).getByRole("combobox", { name: "Acreedor" })).toHaveValue("Arrendador");
  expect(within(dialog).getByLabelText("Descripción")).toHaveValue(
    "Pauta en redes",
  );
  expect(within(dialog).getByLabelText("Monto")).toHaveValue("200000");
  expect(within(dialog).getByLabelText("Tipo de gasto")).toHaveValue("2");
  expect(within(dialog).queryByLabelText("Documento")).not.toBeInTheDocument();
  expect(within(dialog).queryByLabelText("Condición")).not.toBeInTheDocument();
});

it("al guardar la edición, el diálogo se cierra y la lista muestra el gasto corregido", async () => {
  let gastos: unknown[] = [GASTO];
  serve();
  let recibido: unknown = null;
  server.use(
    http.get(URL, () => HttpResponse.json(gastos)),
    http.patch(`${URL}/1`, async ({ request }) => {
      recibido = await request.json();
      const corregido = { ...GASTO, monto: "250000.00" };
      gastos = [corregido];
      return HttpResponse.json(corregido);
    }),
  );
  const user = userEvent.setup();

  const dialog = await openEdit(user);
  const monto = within(dialog).getByLabelText("Monto");
  await user.clear(monto);
  await user.type(monto, "250000");
  await user.click(
    within(dialog).getByRole("button", { name: "Guardar cambios" }),
  );

  expect(
    await screen.findByRole("cell", { name: "250.000 COP" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(recibido).toEqual({
    tipo_gasto_id: 2,
    tercero_id: 10,
    descripcion: "Pauta en redes",
    monto: "250000",
    fecha: "2026-12-01",
  });
});

it("muestra el motivo del backend cuando rechaza la edición", async () => {
  serve([GASTO]);
  server.use(
    http.patch(`${URL}/1`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "El monto del gasto debe ser mayor que 0",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  const dialog = await openEdit(user);
  await user.click(
    within(dialog).getByRole("button", { name: "Guardar cambios" }),
  );

  expect(
    await within(dialog).findByText("El monto del gasto debe ser mayor que 0"),
  ).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("al corregir un gasto con acreedor inactivo sigue elegido y se guarda sin cambiarlo", async () => {
  const gasto = { ...GASTO, tercero_id: 11, tercero_nombre: "Acreedor inactivo" };
  serve([gasto]);
  let enviado: Record<string, unknown> = {};
  server.use(
    http.patch(`${URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(gasto);
    }),
  );
  const user = userEvent.setup();

  const dialog = await openEdit(user);

  expect(within(dialog).getByRole("combobox", { name: "Acreedor" })).toHaveValue(
    "Acreedor inactivo",
  );
  await user.click(within(dialog).getByRole("button", { name: /guardar/i }));
  await waitFor(() => expect(enviado).toMatchObject({ tercero_id: 11 }));
});

it("al editar un gasto a crédito, el vencimiento se corrige y se envía", async () => {
  const credito = {
    ...GASTO,
    condicion: "credito",
    fecha_vencimiento: "2026-12-31",
  };
  serve([credito]);
  let recibido: unknown = null;
  server.use(
    http.patch(`${URL}/1`, async ({ request }) => {
      recibido = await request.json();
      return HttpResponse.json({ ...credito, fecha_vencimiento: "2027-01-15" });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openEdit(user);
  const vencimiento = within(dialog).getByLabelText("Vencimiento");
  expect(vencimiento).toHaveValue("2026-12-31");
  await user.clear(vencimiento);
  await user.type(vencimiento, "2027-01-15");
  await user.click(
    within(dialog).getByRole("button", { name: "Guardar cambios" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
  );
  expect(recibido).toEqual({
    tipo_gasto_id: 2,
    tercero_id: 10,
    descripcion: "Pauta en redes",
    monto: "200000",
    fecha: "2026-12-01",
    fecha_vencimiento: "2027-01-15",
  });
});

// ---------- Eliminar (historia 10d) ----------

it("«Eliminar» pide confirmación y, al confirmar, el gasto deja de verse en la lista", async () => {
  let gastos: unknown[] = [GASTO];
  serve();
  server.use(
    http.get(URL, () => HttpResponse.json(gastos)),
    http.delete(`${URL}/1`, () => {
      gastos = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  await user.click(
    await screen.findByRole("button", { name: "Eliminar FE-100" }),
  );
  const aviso = await screen.findByRole("alertdialog");
  expect(
    within(aviso).getByText(
      "El gasto se oculta de la lista y no se puede restaurar.",
    ),
  ).toBeInTheDocument();
  await user.click(within(aviso).getByRole("button", { name: "Eliminar" }));

  expect(
    await screen.findByText("No tienes gastos registrados"),
  ).toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("al cancelar «Eliminar», el gasto se queda", async () => {
  serve([GASTO]);
  let eliminado = false;
  server.use(
    http.delete(`${URL}/1`, () => {
      eliminado = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  await user.click(
    await screen.findByRole("button", { name: "Eliminar FE-100" }),
  );
  const aviso = await screen.findByRole("alertdialog");
  await user.click(within(aviso).getByRole("button", { name: "Cancelar" }));

  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("cell", { name: "FE-100" })).toBeInTheDocument();
  expect(eliminado).toBe(false);
});

it("muestra el motivo cuando el backend rechaza eliminar", async () => {
  serve([GASTO]);
  server.use(
    http.delete(`${URL}/1`, () =>
      HttpResponse.json(
        { error: "not_found", message: "Gasto con id 1 no encontrado" },
        { status: 404 },
      ),
    ),
  );
  const user = userEvent.setup();
  renderPage();

  await user.click(
    await screen.findByRole("button", { name: "Eliminar FE-100" }),
  );
  const aviso = await screen.findByRole("alertdialog");
  await user.click(within(aviso).getByRole("button", { name: "Eliminar" }));

  expect(
    await within(aviso).findByText("Gasto con id 1 no encontrado"),
  ).toBeInTheDocument();
});

// ---------- Buscar y filtrar (historia 10i) ----------

// Tres gastos para filtrar: cambian la descripción, el acreedor, el número, el tipo y la fecha.
const PARA_FILTRAR = [
  { ...GASTO, id: 1, descripcion: "Publicación en redes" },
  {
    ...GASTO,
    id: 2,
    numero_documento: "FC-200",
    tercero_nombre: "Energía Eléctrica S.A.",
    descripcion: "Luz de noviembre",
    tipo_gasto_id: 1,
    tipo_gasto_nombre: "Administrativo",
    fecha: "2026-11-15",
  },
  {
    ...GASTO,
    id: 3,
    numero_documento: "AB-300",
    descripcion: "Arriendo del local",
    tipo_gasto_id: 1,
    tipo_gasto_nombre: "Administrativo",
    fecha: "2026-11-30",
  },
];

// Los números de factura de las filas que se ven, en orden.
function visibleNumbers() {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((fila) => within(fila).getAllByRole("cell")[1].textContent);
}

async function renderFilterable(user: ReturnType<typeof userEvent.setup>) {
  serve(PARA_FILTRAR);
  renderPage();
  await screen.findByRole("cell", { name: "FE-100" });
  return user;
}

it("«Buscar» encuentra por descripción sin importar mayúsculas ni tildes", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Buscar"), "PUBLICACION");

  expect(visibleNumbers()).toEqual(["FE-100"]);
});

it("«Buscar» encuentra por acreedor", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Buscar"), "energia");

  expect(visibleNumbers()).toEqual(["FC-200"]);
});

it("«Buscar» encuentra por número de factura", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Buscar"), "ab-3");

  expect(visibleNumbers()).toEqual(["AB-300"]);
});

it("filtra por tipo de gasto", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.selectOptions(
    screen.getByLabelText("Tipo de gasto"),
    "Administrativo",
  );

  expect(visibleNumbers()).toEqual(["FC-200", "AB-300"]);
});

it("filtra por fecha desde y hasta, las dos inclusivas", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Desde"), "2026-11-30");
  await user.type(screen.getByLabelText("Hasta"), "2026-12-01");

  expect(visibleNumbers()).toEqual(["FE-100", "AB-300"]);
});

it("los filtros se combinan con la búsqueda", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Buscar"), "arrendador");
  await user.selectOptions(
    screen.getByLabelText("Tipo de gasto"),
    "Administrativo",
  );

  expect(visibleNumbers()).toEqual(["AB-300"]);
});

it("al cambiar un filtro, la paginación vuelve a la primera página", async () => {
  const doce = Array.from({ length: 12 }, (_, index) => ({
    ...GASTO,
    id: index + 1,
    numero_documento: `FE-${index + 1}`,
  }));
  serve(doce);
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("cell", { name: "FE-1" });
  await user.click(screen.getByRole("button", { name: /página siguiente/i }));
  expect(screen.getByText("Mostrando 11–12 de 12")).toBeInTheDocument();

  await user.type(screen.getByLabelText("Buscar"), "FE");

  expect(screen.getByText("Mostrando 1–10 de 12")).toBeInTheDocument();
});

it("si ningún gasto coincide, lo dice, y «Limpiar filtros» vuelve a la lista completa", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Buscar"), "no existe");

  expect(
    screen.getByText("No hay gastos que coincidan con los filtros"),
  ).toBeInTheDocument();
  expect(screen.queryByRole("cell")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));

  expect(visibleNumbers()).toEqual(["FE-100", "FC-200", "AB-300"]);
});

// ---------- arreglos del code review de 2q, 2r y 2s ----------

it("si falla la carga de acreedores, el selector lo dice", async () => {
  serve();
  server.use(
    http.get("/api/v1/third-parties", () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.click(within(dialog).getByRole("combobox", { name: "Acreedor" }));

  // No dice «No hay coincidencias»: el usuario sí tiene acreedores, lo que falló fue la carga
  expect(
    await screen.findByText("No pudimos cargar la lista. Intenta de nuevo."),
  ).toBeInTheDocument();
  expect(screen.queryByText("No hay coincidencias")).not.toBeInTheDocument();
});
