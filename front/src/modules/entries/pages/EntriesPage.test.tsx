import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { EntriesPage } from "./EntriesPage";

const URL = "/api/v1/entries";

const ENTRADA = {
  id: 1,
  tipo_entrada_id: 1,
  tipo_entrada_nombre: "Préstamo",
  fecha: "2026-12-01",
  monto: "10000000.00",
  medio: "Bancolombia",
  descripcion: "Préstamo del banco",
  referencia: "TR-55",
};

// El catálogo que necesita el formulario (tipos de entrada y bancos activos) y la lista.
function serveCatalogs(entradas: unknown[] = []) {
  server.use(
    http.get(URL, () => HttpResponse.json(entradas)),
    http.get("/api/v1/entry-types", () =>
      HttpResponse.json([
        { id: 1, nombre: "Préstamo", activo: true },
        { id: 2, nombre: "Aporte de socio", activo: true },
      ]),
    ),
    http.get("/api/v1/banks", () => HttpResponse.json([{ id: 7, nombre: "Bancolombia" }])),
  );
}

function renderPage() {
  renderWithProviders([{ path: "/", element: <EntriesPage /> }]);
}

// Abre el diálogo de registrar y espera a que el formulario tenga sus catálogos.
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Registrar entrada" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Préstamo" });
  await within(dialog).findByRole("option", { name: "Bancolombia" });
  return dialog;
}

it("al registrar una entrada desde el diálogo, se cierra y la entrada aparece en la lista", async () => {
  let entradas: unknown[] = [];
  serveCatalogs();
  let enviado: unknown;
  server.use(
    http.get(URL, () => HttpResponse.json(entradas)),
    http.post(URL, async ({ request }) => {
      enviado = await request.json();
      entradas = [ENTRADA];
      return HttpResponse.json(ENTRADA, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.selectOptions(within(dialog).getByLabelText(/tipo de entrada/i), "Préstamo");
  await user.type(within(dialog).getByLabelText(/fecha/i), "2026-12-01");
  await user.type(within(dialog).getByLabelText(/monto/i), "10000000");
  await user.selectOptions(within(dialog).getByLabelText(/medio/i), "Bancolombia");
  await user.type(within(dialog).getByLabelText(/descripción/i), "Préstamo del banco");
  await user.type(within(dialog).getByLabelText(/referencia/i), "TR-55");
  await user.click(within(dialog).getByRole("button", { name: "Registrar entrada" }));

  expect(await screen.findByRole("cell", { name: "TR-55" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(enviado).toEqual({
    tipo_entrada_id: 1,
    fecha: "2026-12-01",
    monto: "10000000",
    medio: "Bancolombia",
    descripcion: "Préstamo del banco",
    referencia: "TR-55",
  });
});

it("muestra el mensaje de la API cuando rechaza la entrada", async () => {
  serveCatalogs();
  server.use(
    http.post(URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "La fecha de la entrada no puede ser posterior a hoy",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  const dialog = await openDialog(user);
  await user.click(within(dialog).getByRole("button", { name: "Registrar entrada" }));

  expect(
    await within(dialog).findByText("La fecha de la entrada no puede ser posterior a hoy"),
  ).toBeInTheDocument();
});

// ---------- Listar (historia 11b) ----------

it("muestra las entradas con fecha, tipo, descripción, medio, referencia y monto", async () => {
  serveCatalogs([ENTRADA]);

  renderPage();

  const fila = (await screen.findByRole("cell", { name: "TR-55" })).closest("tr")!;
  const celdas = within(fila)
    .getAllByRole("cell")
    .map((celda) => celda.textContent);
  expect(celdas).toEqual([
    "2026-12-01",
    "Préstamo",
    "Préstamo del banco",
    "Bancolombia",
    "TR-55",
    "10.000.000 COP",
    "EditarEliminar",
  ]);
});

it("pagina de a 10 y deja ampliar a 50", async () => {
  const doce = Array.from({ length: 12 }, (_, index) => ({
    ...ENTRADA,
    id: index + 1,
    referencia: `TR-${index + 1}`,
  }));
  serveCatalogs(doce);
  const user = userEvent.setup();

  renderPage();

  // 10 entradas más la fila del encabezado
  expect(await screen.findAllByRole("row")).toHaveLength(11);
  await user.selectOptions(screen.getByLabelText("Entradas por página"), "50");
  expect(screen.getAllByRole("row")).toHaveLength(13);
});

it("muestra un mensaje cuando no hay entradas", async () => {
  serveCatalogs();

  renderPage();

  expect(await screen.findByText("No tienes entradas registradas")).toBeInTheDocument();
});

it("muestra un mensaje cuando la lista no carga", async () => {
  serveCatalogs();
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
    await screen.findByText("No pudimos cargar tus entradas. Intenta de nuevo."),
  ).toBeInTheDocument();
  expect(screen.queryByText("No tienes entradas registradas")).not.toBeInTheDocument();
});

// ---------- Editar (historia 11c) ----------

// Abre «Editar» de la entrada con esa referencia y espera a que el formulario tenga sus catálogos.
async function openEditDialog(user: ReturnType<typeof userEvent.setup>, referencia: string) {
  renderPage();
  const fila = (await screen.findByRole("cell", { name: referencia })).closest("tr")!;
  await user.click(within(fila).getByRole("button", { name: "Editar" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("option", { name: "Aporte de socio" });
  return dialog;
}

it("edita una entrada desde «Editar»: el diálogo se cierra y la lista muestra la entrada corregida", async () => {
  let entradas: unknown[] = [ENTRADA];
  serveCatalogs();
  let enviado: unknown;
  server.use(
    http.get(URL, () => HttpResponse.json(entradas)),
    http.patch(`${URL}/:id`, async ({ request }) => {
      enviado = await request.json();
      const corregida = { ...ENTRADA, referencia: "TR-56" };
      entradas = [corregida];
      return HttpResponse.json(corregida);
    }),
  );
  const user = userEvent.setup();

  const dialog = await openEditDialog(user, "TR-55");
  const referencia = within(dialog).getByLabelText(/referencia/i);
  await user.clear(referencia);
  await user.type(referencia, "TR-56");
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }));

  expect(await screen.findByRole("cell", { name: "TR-56" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(enviado).toEqual({
    tipo_entrada_id: 1,
    fecha: "2026-12-01",
    monto: "10000000",
    medio: "Bancolombia",
    descripcion: "Préstamo del banco",
    referencia: "TR-56",
  });
});

it("el formulario de editar empieza con los datos de la entrada", async () => {
  serveCatalogs([ENTRADA]);
  const user = userEvent.setup();

  const dialog = await openEditDialog(user, "TR-55");

  expect(within(dialog).getByLabelText(/tipo de entrada/i)).toHaveValue("1");
  expect(within(dialog).getByLabelText(/fecha/i)).toHaveValue("2026-12-01");
  expect(within(dialog).getByLabelText(/monto/i)).toHaveValue("10000000");
  expect(within(dialog).getByLabelText(/medio/i)).toHaveValue("Bancolombia");
  expect(within(dialog).getByLabelText(/descripción/i)).toHaveValue("Préstamo del banco");
  expect(within(dialog).getByLabelText(/referencia/i)).toHaveValue("TR-55");
});

it("al editar, el desplegable del medio incluye el banco actual aunque esté inactivo", async () => {
  // "Banco Viejo" ya no está entre los bancos activos que devuelve /banks
  serveCatalogs([{ ...ENTRADA, medio: "Banco Viejo" }]);
  const user = userEvent.setup();

  const dialog = await openEditDialog(user, "TR-55");

  expect(within(dialog).getByRole("option", { name: "Banco Viejo" })).toBeInTheDocument();
  expect(within(dialog).getByLabelText(/medio/i)).toHaveValue("Banco Viejo");
});

it("muestra el mensaje de la API cuando rechaza la edición", async () => {
  serveCatalogs([ENTRADA]);
  server.use(
    http.patch(`${URL}/:id`, () =>
      HttpResponse.json(
        { error: "business_error", message: "El monto de la entrada debe ser mayor que 0" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  const dialog = await openEditDialog(user, "TR-55");
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }));

  expect(
    await within(dialog).findByText("El monto de la entrada debe ser mayor que 0"),
  ).toBeInTheDocument();
  // El diálogo sigue abierto para corregir el dato
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

// ---------- Eliminar (historia 11d) ----------

it("elimina una entrada al confirmar en el diálogo", async () => {
  let entradas: unknown[] = [ENTRADA, { ...ENTRADA, id: 2, referencia: "TR-77" }];
  serveCatalogs();
  server.use(
    http.get(URL, () => HttpResponse.json(entradas)),
    http.delete(`${URL}/:id`, ({ params }) => {
      entradas = entradas.filter((entrada) => (entrada as { id: number }).id !== Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  const fila = (await screen.findByRole("cell", { name: "TR-55" })).closest("tr")!;
  await user.click(within(fila).getByRole("button", { name: "Eliminar" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(/no se puede restaurar/i)).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Eliminar" }));

  await waitFor(() =>
    expect(screen.queryByRole("cell", { name: "TR-55" })).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("cell", { name: "TR-77" })).toBeInTheDocument();
});

it("al cancelar «Eliminar», la entrada se queda", async () => {
  serveCatalogs([ENTRADA]);
  let borradas = 0;
  server.use(
    http.delete(`${URL}/:id`, () => {
      borradas += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  renderPage();

  const fila = (await screen.findByRole("cell", { name: "TR-55" })).closest("tr")!;
  await user.click(within(fila).getByRole("button", { name: "Eliminar" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(screen.getByRole("cell", { name: "TR-55" })).toBeInTheDocument();
  expect(borradas).toBe(0);
});

// ---------- Buscar y filtrar (historia 11f) ----------

// Tres entradas para filtrar: dos préstamos (id 1) y un aporte de socio (id 2), en tres fechas.
const PARA_FILTRAR = [
  {
    ...ENTRADA,
    id: 1,
    tipo_entrada_id: 1,
    tipo_entrada_nombre: "Préstamo",
    fecha: "2026-12-01",
    descripcion: "Préstamo de libre inversión",
    referencia: "TR-100",
  },
  {
    ...ENTRADA,
    id: 2,
    tipo_entrada_id: 2,
    tipo_entrada_nombre: "Aporte de socio",
    fecha: "2026-11-30",
    descripcion: "Aporte de Ana",
    referencia: "CONS-200",
  },
  {
    ...ENTRADA,
    id: 3,
    tipo_entrada_id: 1,
    tipo_entrada_nombre: "Préstamo",
    fecha: "2026-11-29",
    descripcion: "Crédito de Juan",
    referencia: "TR-300",
  },
];

// Las referencias de las filas que se ven, en orden (la referencia es la quinta columna).
function visibleReferences() {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((fila) => within(fila).getAllByRole("cell")[4].textContent);
}

async function renderFilterable(user: ReturnType<typeof userEvent.setup>) {
  serveCatalogs(PARA_FILTRAR);
  renderPage();
  await screen.findByRole("cell", { name: "TR-100" });
  // Los tipos llegan en otra petición: se espera a que el filtro ya los tenga, para que elegir
  // «Préstamo» no dependa de cuál de las dos respuestas llegue primero
  await screen.findByRole("option", { name: "Préstamo" });
  return user;
}

it("«Buscar» encuentra por descripción sin importar mayúsculas ni tildes", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Buscar"), "LIBRE INVERSION");

  expect(visibleReferences()).toEqual(["TR-100"]);
});

it("«Buscar» encuentra por referencia", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Buscar"), "cons-2");

  expect(visibleReferences()).toEqual(["CONS-200"]);
});

it("filtra por tipo de entrada", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.selectOptions(screen.getByLabelText("Tipo de entrada"), "Préstamo");

  expect(visibleReferences()).toEqual(["TR-100", "TR-300"]);
});

it("filtra por fecha desde y hasta, las dos inclusivas", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Desde"), "2026-11-30");
  await user.type(screen.getByLabelText("Hasta"), "2026-12-01");

  expect(visibleReferences()).toEqual(["TR-100", "CONS-200"]);
});

it("los filtros se combinan con la búsqueda", async () => {
  const user = await renderFilterable(userEvent.setup());

  // "de" está en las tres descripciones; el tipo deja solo una
  await user.type(screen.getByLabelText("Buscar"), "de");
  await user.selectOptions(screen.getByLabelText("Tipo de entrada"), "Aporte de socio");

  expect(visibleReferences()).toEqual(["CONS-200"]);
});

it("al cambiar un filtro, la paginación vuelve a la primera página", async () => {
  const doce = Array.from({ length: 12 }, (_, index) => ({
    ...ENTRADA,
    id: index + 1,
    referencia: `TR-${index + 1}`,
  }));
  serveCatalogs(doce);
  const user = userEvent.setup();
  renderPage();
  await screen.findByRole("cell", { name: "TR-1" });
  await user.click(screen.getByRole("button", { name: /página siguiente/i }));
  expect(screen.getByText("Mostrando 11–12 de 12")).toBeInTheDocument();

  await user.type(screen.getByLabelText("Buscar"), "TR");

  expect(screen.getByText("Mostrando 1–10 de 12")).toBeInTheDocument();
});

it("si ninguna entrada coincide, lo dice, y «Limpiar filtros» vuelve a la lista completa", async () => {
  const user = await renderFilterable(userEvent.setup());

  await user.type(screen.getByLabelText("Buscar"), "no existe");

  expect(screen.getByText("No hay entradas que coincidan con los filtros")).toBeInTheDocument();
  expect(screen.queryByRole("cell")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));

  expect(visibleReferences()).toEqual(["TR-100", "CONS-200", "TR-300"]);
  expect(screen.getByLabelText("Buscar")).toHaveValue("");
});
