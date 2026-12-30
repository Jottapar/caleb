import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import type { ThirdPartyType } from "../types";
import { ThirdPartiesPage } from "./ThirdPartiesPage";

const URL = "/api/v1/third-parties";
const BANKS_URL = "/api/v1/banks";

// La lista de terceros llega paginada (historia 2q): { items, total }. Aqui el total es el largo
// de la lista simulada, como si todo cupiera en una pagina.
function listResponse(items: unknown[]) {
  return HttpResponse.json({ items, total: items.length });
}

const BANKS = [
  { id: 1, nombre: "Bancolombia" },
  { id: 2, nombre: "Davivienda" },
];

// La mayoria de los tests usa la pantalla de Clientes; los de abajo prueban tambien Proveedores
// y Acreedores.
function renderPage(tipo: ThirdPartyType = "cliente") {
  // El formulario siempre pide la lista de bancos para el desplegable.
  server.use(http.get(BANKS_URL, () => HttpResponse.json(BANKS)));
  renderWithProviders([{ path: "/", element: <ThirdPartiesPage tipo={tipo} /> }]);
}

// El formulario de crear vive en una ventana: hay que abrirla con el botón.
async function openCreateDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /crear cliente/i }));
  await screen.findByRole("heading", { name: /crear cliente/i });
}

it("muestra la lista de terceros que devuelve la API", async () => {
  server.use(
    http.get(URL, () =>
      listResponse([
        {
          id: 1,
          tipo: "cliente",
          nombre: "Ana Pérez",
          documento: "123",
          email: "ana@example.com",
          telefono: "3001234567",
          direccion: "Calle 1 # 2-3",
          activo: true,
          cuenta_bancaria: null,
        },
      ]),
    ),
  );

  renderPage();

  expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
});

it("muestra un mensaje cuando no hay terceros", async () => {
  server.use(http.get(URL, () => listResponse([])));

  renderPage();

  expect(await screen.findByText(/no tienes clientes registrados/i)).toBeInTheDocument();
});

it("registra un tercero y lo agrega a la lista", async () => {
  let terceros: unknown[] = [];
  server.use(
    http.get(URL, () => listResponse(terceros)),
    http.post(URL, async ({ request }) => {
      const data = (await request.json()) as Record<string, unknown>;
      const creado = { id: 1, activo: true, ...data };
      terceros = [creado];
      return HttpResponse.json(creado, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.type(screen.getByLabelText(/nombre/i), "Carlos");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  // La ventana se cierra al guardar y el tercero aparece en la lista.
  expect(await screen.findByText("Carlos")).toBeInTheDocument();
  await vi.waitFor(() =>
    expect(screen.queryByRole("heading", { name: /crear cliente/i })).not.toBeInTheDocument(),
  );
});

it("la ventana de crear se cierra con Cerrar sin guardar nada", async () => {
  server.use(http.get(URL, () => listResponse([])), failIfPosted());
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.click(screen.getByRole("button", { name: /cerrar/i }));

  await vi.waitFor(() =>
    expect(screen.queryByRole("heading", { name: /crear cliente/i })).not.toBeInTheDocument(),
  );
});

it("muestra el error del backend cuando el nombre esta vacio", async () => {
  server.use(
    http.get(URL, () => listResponse([])),
    http.post(URL, () =>
      HttpResponse.json(
        { error: "business_error", message: "El nombre del tercero es obligatorio" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  // Con error la ventana queda abierta para que el usuario corrija.
  expect(await screen.findByText("El nombre del tercero es obligatorio")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: /crear cliente/i })).toBeInTheDocument();
});

const ANA = {
  id: 1,
  tipo: "cliente" as const,
  nombre: "Ana Pérez",
  documento: "123",
  email: "ana@example.com",
  telefono: "3001234567",
  direccion: "Calle 1 # 2-3",
  activo: true,
  cuenta_bancaria: null,
};

it("abre el drawer con los datos del tercero al hacer click en Editar", async () => {
  server.use(http.get(URL, () => listResponse([ANA])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));

  expect(await screen.findByRole("heading", { name: /editar cliente/i })).toBeInTheDocument();
  expect(screen.getAllByDisplayValue("Ana Pérez")).toHaveLength(1);
});

it("guarda la edicion y la fila de la tabla queda actualizada", async () => {
  let terceros = [ANA];
  server.use(
    http.get(URL, () => listResponse(terceros)),
    http.patch(`${URL}/:id`, async ({ request }) => {
      const data = (await request.json()) as Record<string, unknown>;
      terceros = [{ ...ANA, ...data }];
      return HttpResponse.json(terceros[0]);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const nombreInput = await screen.findByDisplayValue("Ana Pérez");
  await user.clear(nombreInput);
  await user.type(nombreInput, "Ana Actualizada");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("Ana Actualizada")).toBeInTheDocument();
});

it("desactiva un tercero con el switch y se ve apagado en la lista", async () => {
  let tercero = { ...ANA };
  server.use(
    http.get(URL, () => listResponse([tercero])),
    http.patch(`${URL}/:id`, async ({ request }) => {
      const data = (await request.json()) as Record<string, unknown>;
      tercero = { ...tercero, ...data };
      return HttpResponse.json(tercero);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const switchInput = await screen.findByRole("checkbox");
  expect(switchInput).toBeChecked();
  await user.click(switchInput);

  expect(await screen.findByRole("checkbox")).not.toBeChecked();
});

it("reactiva un tercero con el switch y se ve prendido en la lista", async () => {
  let tercero = { ...ANA, activo: false };
  server.use(
    http.get(URL, () => listResponse([tercero])),
    http.patch(`${URL}/:id`, async ({ request }) => {
      const data = (await request.json()) as Record<string, unknown>;
      tercero = { ...tercero, ...data };
      return HttpResponse.json(tercero);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  const switchInput = await screen.findByRole("checkbox");
  expect(switchInput).not.toBeChecked();
  await user.click(switchInput);

  expect(await screen.findByRole("checkbox")).toBeChecked();
});

it("cierra el drawer sin guardar al hacer click en Cerrar", async () => {
  server.use(http.get(URL, () => listResponse([ANA])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  await screen.findByRole("heading", { name: /editar cliente/i });
  await user.click(screen.getByRole("button", { name: /cerrar/i }));

  expect(screen.queryByRole("heading", { name: /editar cliente/i })).not.toBeInTheDocument();
});

const BETO = { ...ANA, id: 2, nombre: "Beto Gómez", documento: "456", email: "beto@example.com" };

it("al cerrar el drawer con un error y editar otro tercero, no se ve el error anterior", async () => {
  server.use(
    http.get(URL, () => listResponse([ANA, BETO])),
    http.patch(`${URL}/:id`, () =>
      HttpResponse.json(
        { error: "business_error", message: "Ya existe un cliente con el documento 456" },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  const [editarAna, editarBeto] = await screen.findAllByRole("button", { name: /editar/i });
  await user.click(editarAna);
  await user.click(await screen.findByRole("button", { name: /guardar/i }));
  expect(await screen.findByText("Ya existe un cliente con el documento 456")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /cerrar/i }));
  await user.click(editarBeto);

  expect(await screen.findByDisplayValue("Beto Gómez")).toBeInTheDocument();
  expect(screen.queryByText("Ya existe un cliente con el documento 456")).not.toBeInTheDocument();
});

it("al cancelar una eliminacion con error y eliminar otro tercero, no se ve el error anterior", async () => {
  server.use(
    http.get(URL, () => listResponse([ANA, BETO])),
    http.delete(`${URL}/:id`, () =>
      HttpResponse.json(
        { error: "not_found", message: "Tercero no encontrado" },
        { status: 404 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  const [eliminarAna, eliminarBeto] = await screen.findAllByRole("button", { name: /eliminar/i });
  await user.click(eliminarAna);
  const dialogAna = await screen.findByRole("alertdialog");
  await user.click(within(dialogAna).getByRole("button", { name: /eliminar/i }));
  expect(await within(dialogAna).findByText("Tercero no encontrado")).toBeInTheDocument();
  await user.click(within(dialogAna).getByRole("button", { name: /cancelar/i }));
  await user.click(eliminarBeto);

  const dialogBeto = await screen.findByRole("alertdialog", { name: /beto gómez/i });
  expect(within(dialogBeto).queryByText("Tercero no encontrado")).not.toBeInTheDocument();
});

it("elimina un tercero al confirmar en el dialogo", async () => {
  let terceros = [ANA];
  server.use(
    http.get(URL, () => listResponse(terceros)),
    http.delete(`${URL}/:id`, () => {
      terceros = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(await screen.findByText(/no tienes clientes registrados/i)).toBeInTheDocument();
});

it("muestra el error del backend cuando la eliminacion falla", async () => {
  server.use(
    http.get(URL, () => listResponse([ANA])),
    http.delete(`${URL}/:id`, () =>
      HttpResponse.json(
        { error: "not_found", message: "Tercero no encontrado" },
        { status: 404 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /eliminar/i }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(await within(dialog).findByText("Tercero no encontrado")).toBeInTheDocument();
});

it("no elimina el tercero si cancelo el dialogo", async () => {
  server.use(http.get(URL, () => listResponse([ANA])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /eliminar/i }));
  await screen.findByRole("heading", { name: /eliminar a ana/i });
  await user.click(screen.getByRole("button", { name: /cancelar/i }));

  expect(screen.queryByRole("heading", { name: /eliminar a ana/i })).not.toBeInTheDocument();
  expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
});

it("envia la cuenta bancaria elegida", async () => {
  let terceros: unknown[] = [];
  let recibido: Record<string, unknown> = {};
  server.use(
    http.get(URL, () => listResponse(terceros)),
    http.post(URL, async ({ request }) => {
      recibido = (await request.json()) as Record<string, unknown>;
      const creado = {
        id: 1,
        activo: true,
        ...recibido,
        cuenta_bancaria: {
          banco_id: 1,
          banco_nombre: "Bancolombia",
          tipo_cuenta: "corriente",
          numero_cuenta: "0123456789",
        },
      };
      terceros = [creado];
      return HttpResponse.json(creado, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.type(screen.getByLabelText(/nombre/i), "Insumos SAS");
  await user.selectOptions(screen.getByLabelText(/^banco/i), await screen.findByRole("option", { name: "Bancolombia" }));
  await user.selectOptions(screen.getByLabelText(/tipo de cuenta/i), "corriente");
  await user.type(screen.getByLabelText(/número de cuenta/i), "0123456789");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("Insumos SAS")).toBeInTheDocument();
  expect(recibido.cuenta_bancaria).toEqual({
    banco_id: 1,
    tipo_cuenta: "corriente",
    numero_cuenta: "0123456789",
  });
});

it("envia la cuenta bancaria en null si no se elige banco", async () => {
  let recibido: Record<string, unknown> = {};
  server.use(
    http.get(URL, () => listResponse([])),
    http.post(URL, async ({ request }) => {
      recibido = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 1, activo: true, ...recibido }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.type(screen.getByLabelText(/nombre/i), "Carlos");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  await vi.waitFor(() => expect(recibido).toHaveProperty("cuenta_bancaria", null));
  expect(screen.queryByLabelText(/número de cuenta/i)).not.toBeInTheDocument();
});

it("al editar muestra la cuenta bancaria que ya tenia el tercero", async () => {
  const conCuenta = {
    ...ANA,
    cuenta_bancaria: {
      banco_id: 2,
      banco_nombre: "Davivienda",
      tipo_cuenta: "ahorros",
      numero_cuenta: "555",
    },
  };
  server.use(http.get(URL, () => listResponse([conCuenta])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  await screen.findByRole("heading", { name: /editar cliente/i });

  expect(await screen.findByDisplayValue("555")).toBeInTheDocument();
  expect(screen.getAllByDisplayValue("Davivienda")).toHaveLength(1);
});

it("la lista no muestra direccion ni cuenta bancaria", async () => {
  const conCuenta = {
    ...ANA,
    cuenta_bancaria: {
      banco_id: 1,
      banco_nombre: "Bancolombia",
      tipo_cuenta: "ahorros",
      numero_cuenta: "555",
    },
  };
  server.use(http.get(URL, () => listResponse([conCuenta])));

  renderPage();

  expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: /dirección/i })).not.toBeInTheDocument();
  expect(screen.queryByText("Calle 1 # 2-3")).not.toBeInTheDocument();
  expect(screen.queryByText("555")).not.toBeInTheDocument();
});

it("al editar muestra todos los datos, incluida la direccion", async () => {
  server.use(http.get(URL, () => listResponse([ANA])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  await screen.findByRole("heading", { name: /editar cliente/i });

  expect(screen.getByDisplayValue("Calle 1 # 2-3")).toBeInTheDocument();
  expect(screen.getByDisplayValue("ana@example.com")).toBeInTheDocument();
  expect(screen.getByDisplayValue("3001234567")).toBeInTheDocument();
});

// Si el front deja pasar algo, este handler hace fallar el test: no debe llegar al backend.
function failIfPosted() {
  return http.post(URL, () => {
    throw new Error("El formulario no debia enviarse");
  });
}

it("al crear no envia y avisa si el correo no tiene formato de correo", async () => {
  server.use(http.get(URL, () => listResponse([])), failIfPosted());
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.type(screen.getByLabelText(/correo/i), "carlos@dominio");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText(/escribe un correo válido/i)).toBeInTheDocument();
});

it("al crear no envia y avisa si el telefono tiene algo distinto de numeros", async () => {
  server.use(http.get(URL, () => listResponse([])), failIfPosted());
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.type(screen.getByLabelText(/teléfono/i), "300 123 4567");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("El teléfono solo puede tener números")).toBeInTheDocument();
});

it("al crear no envia y avisa si el numero de cuenta tiene algo distinto de numeros", async () => {
  server.use(http.get(URL, () => listResponse([])), failIfPosted());
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.selectOptions(
    screen.getByLabelText(/^banco/i),
    await screen.findByRole("option", { name: "Bancolombia" }),
  );
  await user.type(screen.getByLabelText(/número de cuenta/i), "0123-456");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  expect(
    await screen.findByText("El número de cuenta solo puede tener números"),
  ).toBeInTheDocument();
});

it("el numero de cuenta no deja escribir mas de 20 digitos", async () => {
  server.use(http.get(URL, () => listResponse([])));
  const user = userEvent.setup();

  renderPage();
  await openCreateDialog(user);
  await user.selectOptions(
    screen.getByLabelText(/^banco/i),
    await screen.findByRole("option", { name: "Bancolombia" }),
  );
  const numero = screen.getByLabelText(/número de cuenta/i);
  await user.type(numero, "1".repeat(25));

  expect(numero).toHaveValue("1".repeat(20));
});

it("al editar en el drawer tambien valida el formato antes de guardar", async () => {
  server.use(
    http.get(URL, () => listResponse([ANA])),
    http.patch(`${URL}/:id`, () => {
      throw new Error("El formulario no debia enviarse");
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  const telefono = await screen.findByDisplayValue("3001234567");
  await user.clear(telefono);
  await user.type(telefono, "300-abc");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("El teléfono solo puede tener números")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: /editar cliente/i })).toBeInTheDocument();
});

it("crear desde Proveedores no pregunta el tipo y envia proveedor", async () => {
  let enviado: Record<string, unknown> = {};
  server.use(
    http.get(URL, () => listResponse([])),
    http.post(URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 1, activo: true, ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage("proveedor");
  await user.click(await screen.findByRole("button", { name: /crear proveedor/i }));
  await screen.findByRole("heading", { name: /crear proveedor/i });
  expect(screen.queryByLabelText("Tipo")).not.toBeInTheDocument();
  await user.type(screen.getByLabelText(/nombre/i), "Distribuidora");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  await vi.waitFor(() => expect(enviado).toMatchObject({ tipo: "proveedor", nombre: "Distribuidora" }));
});

it("crear desde Acreedores no pregunta el tipo y envia acreedor", async () => {
  let enviado: Record<string, unknown> = {};
  server.use(
    http.get(URL, () => listResponse([])),
    http.post(URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 1, activo: true, ...enviado }, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage("acreedor");
  await user.click(await screen.findByRole("button", { name: /crear acreedor/i }));
  await screen.findByRole("heading", { name: /crear acreedor/i });
  expect(screen.queryByLabelText("Tipo")).not.toBeInTheDocument();
  await user.type(screen.getByLabelText(/nombre/i), "Arrendamientos del Valle");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  await vi.waitFor(() =>
    expect(enviado).toMatchObject({ tipo: "acreedor", nombre: "Arrendamientos del Valle" }),
  );
});

// Historia 2n: editar y desactivar un acreedor usan el mismo drawer y el mismo switch.
const ACREEDOR = { ...ANA, id: 3, tipo: "acreedor" as const, nombre: "Arrendamientos del Valle" };

it("editar un acreedor abre Editar acreedor, guarda y la fila queda actualizada", async () => {
  let enviado: Record<string, unknown> = {};
  let terceros = [ACREEDOR];
  server.use(
    http.get(URL, () => listResponse(terceros)),
    http.patch(`${URL}/:id`, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      terceros = [{ ...ACREEDOR, ...enviado }];
      return HttpResponse.json(terceros[0]);
    }),
  );
  const user = userEvent.setup();

  renderPage("acreedor");
  await user.click(await screen.findByRole("button", { name: /editar/i }));
  await screen.findByRole("heading", { name: /editar acreedor/i });
  const nombreInput = screen.getByDisplayValue("Arrendamientos del Valle");
  await user.clear(nombreInput);
  await user.type(nombreInput, "Arrendamientos del Pacífico");
  await user.click(screen.getByRole("button", { name: /guardar/i }));

  expect(await screen.findByText("Arrendamientos del Pacífico")).toBeInTheDocument();
  expect(enviado).toMatchObject({ tipo: "acreedor", nombre: "Arrendamientos del Pacífico" });
});

it("desactivar un acreedor con el switch lo deja apagado, y se puede volver a activar", async () => {
  let tercero = { ...ACREEDOR };
  server.use(
    http.get(URL, () => listResponse([tercero])),
    http.patch(`${URL}/:id`, async ({ request }) => {
      const data = (await request.json()) as Record<string, unknown>;
      tercero = { ...tercero, ...data };
      return HttpResponse.json(tercero);
    }),
  );
  const user = userEvent.setup();

  renderPage("acreedor");
  const switchInput = await screen.findByRole("checkbox");
  expect(switchInput).toBeChecked();
  await user.click(switchInput);
  await waitFor(() => expect(screen.getByRole("checkbox")).not.toBeChecked());
  // Apagado sigue en la lista de acreedores.
  expect(screen.getByText("Arrendamientos del Valle")).toBeInTheDocument();

  await user.click(screen.getByRole("checkbox"));

  await waitFor(() => expect(screen.getByRole("checkbox")).toBeChecked());
});

// Historia 2o: eliminar un acreedor usa el mismo diálogo que clientes y proveedores.
it("eliminar un acreedor al confirmar lo saca de la lista, y el aviso dice que se restaura desde «Restaurar acreedores»", async () => {
  const otro = { ...ACREEDOR, id: 4, nombre: "Energía de Occidente" };
  let terceros = [ACREEDOR, otro];
  server.use(
    http.get(URL, () => listResponse(terceros)),
    http.delete(`${URL}/:id`, ({ params }) => {
      terceros = terceros.filter((tercero) => tercero.id !== Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage("acreedor");
  // El botón se busca dentro de la fila del acreedor, no por posición: no depende del orden.
  const fila = (await screen.findByText("Arrendamientos del Valle")).closest("tr")!;
  await user.click(within(fila).getByRole("button", { name: /^eliminar$/i }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent(/podrás restaurarlo desde «Restaurar acreedores»/i);
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  await waitFor(() => expect(screen.queryByText("Arrendamientos del Valle")).not.toBeInTheDocument());
  expect(screen.getByText("Energía de Occidente")).toBeInTheDocument();
});

it("cancelar la eliminación de un acreedor lo deja en la lista", async () => {
  server.use(http.get(URL, () => listResponse([ACREEDOR])));
  const user = userEvent.setup();

  renderPage("acreedor");
  await user.click(await screen.findByRole("button", { name: /^eliminar$/i }));
  await screen.findByRole("heading", { name: /eliminar a arrendamientos del valle/i });
  await user.click(screen.getByRole("button", { name: /cancelar/i }));

  // El diálogo puede tardar en salir por su animación de cierre: se espera.
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(screen.getByText("Arrendamientos del Valle")).toBeInTheDocument();
});

it("avisa cuando ningun tercero coincide con el filtro", async () => {
  // El backend busca: con texto en el buscador no devuelve a nadie.
  server.use(
    http.get(URL, ({ request }) =>
      listResponse(new globalThis.URL(request.url).searchParams.get("search") ? [] : [ANA]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Ana Pérez");
  await user.type(screen.getByLabelText(/buscar cliente/i), "zzz");

  // La busqueda sale cuando se deja de escribir
  expect(await screen.findByText(/ningún cliente coincide con la búsqueda/i)).toBeInTheDocument();
  // El buscador sigue a la vista para poder corregir lo que se escribio.
  expect(screen.getByLabelText(/buscar cliente/i)).toHaveValue("zzz");
});

// ---------- soft eliminados ----------

const DELETED_URL = "/api/v1/third-parties/deleted";

const CLIENTE_SOFT_ELIMINADO = {
  id: 7,
  tipo: "cliente",
  nombre: "Carlos Soto",
  documento: "555",
  email: "carlos@example.com",
  telefono: "3109998888",
  direccion: "Calle 9 # 8-7",
  activo: true,
  cuenta_bancaria: null,
};

const PROVEEDOR_SOFT_ELIMINADO = {
  ...CLIENTE_SOFT_ELIMINADO,
  id: 8,
  tipo: "proveedor",
  nombre: "Luis Proveedor",
};

it("muestra en «Restaurar clientes» solo los clientes soft eliminados", async () => {
  server.use(
    http.get(URL, () => listResponse([])),
    http.get(DELETED_URL, () =>
      HttpResponse.json([CLIENTE_SOFT_ELIMINADO, PROVEEDOR_SOFT_ELIMINADO]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar clientes" }));

  const dialog = await screen.findByRole("dialog", { name: /clientes soft eliminados/i });
  expect(await within(dialog).findByText("Carlos Soto")).toBeInTheDocument();
  expect(within(dialog).getByText("555")).toBeInTheDocument();
  expect(within(dialog).getByText("carlos@example.com")).toBeInTheDocument();
  expect(within(dialog).getByText("3109998888")).toBeInTheDocument();
  expect(within(dialog).queryByText("Luis Proveedor")).not.toBeInTheDocument();
});

it("al restaurar un cliente sale del diálogo y vuelve a aparecer en la lista de Clientes", async () => {
  let restaurado = false;
  server.use(
    http.get(URL, () =>
      listResponse(restaurado ? [{ ...CLIENTE_SOFT_ELIMINADO }] : []),
    ),
    http.get(DELETED_URL, () =>
      HttpResponse.json(restaurado ? [] : [CLIENTE_SOFT_ELIMINADO]),
    ),
    http.post(`${URL}/7/restore`, () => {
      restaurado = true;
      return HttpResponse.json(CLIENTE_SOFT_ELIMINADO);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar clientes" }));
  const dialog = await screen.findByRole("dialog", { name: /clientes soft eliminados/i });
  await user.click(await within(dialog).findByRole("button", { name: "Restaurar" }));

  await waitFor(() => expect(within(dialog).queryByText("Carlos Soto")).not.toBeInTheDocument());
  await user.click(within(dialog).getByRole("button", { name: /cerrar/i }));
  expect(await screen.findByText("Carlos Soto")).toBeInTheDocument();
});

// Historia 2p: restaurar un acreedor usa el mismo diálogo, con sus propios textos.
const ACREEDOR_SOFT_ELIMINADO = {
  ...CLIENTE_SOFT_ELIMINADO,
  id: 9,
  tipo: "acreedor",
  nombre: "Arrendamientos del Valle",
};

it("«Restaurar acreedores» muestra solo los acreedores soft eliminados, y al restaurar vuelve a la lista", async () => {
  let restaurado = false;
  server.use(
    http.get(URL, () => listResponse(restaurado ? [ACREEDOR_SOFT_ELIMINADO] : [])),
    http.get(DELETED_URL, () =>
      HttpResponse.json(
        restaurado
          ? [CLIENTE_SOFT_ELIMINADO, PROVEEDOR_SOFT_ELIMINADO]
          : [CLIENTE_SOFT_ELIMINADO, PROVEEDOR_SOFT_ELIMINADO, ACREEDOR_SOFT_ELIMINADO],
      ),
    ),
    http.post(`${URL}/9/restore`, () => {
      restaurado = true;
      return HttpResponse.json(ACREEDOR_SOFT_ELIMINADO);
    }),
  );
  const user = userEvent.setup();

  renderPage("acreedor");
  await user.click(await screen.findByRole("button", { name: "Restaurar acreedores" }));
  const dialog = await screen.findByRole("dialog", { name: /acreedores soft eliminados/i });
  expect(await within(dialog).findByText("Arrendamientos del Valle")).toBeInTheDocument();
  expect(within(dialog).queryByText("Carlos Soto")).not.toBeInTheDocument();
  expect(within(dialog).queryByText("Luis Proveedor")).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "Restaurar" }));

  // Ya no queda ningún acreedor eliminado: sale el mensaje de vacío de acreedores.
  expect(await within(dialog).findByText("No tienes acreedores soft eliminados.")).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: /cerrar/i }));
  expect(await screen.findByText("Arrendamientos del Valle")).toBeInTheDocument();
});

const MENSAJE_DOCUMENTO_REPETIDO =
  "No se puede restaurar: ya existe un cliente con el documento 555. Cambia o elimina ese cliente primero";

function mockRestoreRejectedByDocument() {
  server.use(
    http.get(URL, () => listResponse([])),
    http.get(DELETED_URL, () => HttpResponse.json([CLIENTE_SOFT_ELIMINADO])),
    http.post(`${URL}/7/restore`, () =>
      HttpResponse.json(
        { error: "business_error", message: MENSAJE_DOCUMENTO_REPETIDO },
        { status: 422 },
      ),
    ),
  );
}

it("muestra en el diálogo de restaurar el mensaje cuando el backend rechaza por el documento", async () => {
  mockRestoreRejectedByDocument();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar clientes" }));
  const dialog = await screen.findByRole("dialog", { name: /clientes soft eliminados/i });
  await user.click(await within(dialog).findByRole("button", { name: "Restaurar" }));

  expect(await within(dialog).findByText(MENSAJE_DOCUMENTO_REPETIDO)).toBeInTheDocument();
  // El cliente sigue en la lista del diálogo: no se restauró.
  expect(within(dialog).getByText("Carlos Soto")).toBeInTheDocument();
});

it("muestra un mensaje genérico en el diálogo de restaurar cuando el error no trae mensaje del backend", async () => {
  server.use(
    http.get(URL, () => listResponse([])),
    http.get(DELETED_URL, () => HttpResponse.json([CLIENTE_SOFT_ELIMINADO])),
    http.post(`${URL}/7/restore`, () => new HttpResponse(null, { status: 500 })),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar clientes" }));
  const dialog = await screen.findByRole("dialog", { name: /clientes soft eliminados/i });
  await user.click(await within(dialog).findByRole("button", { name: "Restaurar" }));

  expect(
    await within(dialog).findByText("No se pudo restaurar. Intenta de nuevo."),
  ).toBeInTheDocument();
});

it("el mensaje de restaurar desaparece al cerrar el diálogo y volver a abrirlo", async () => {
  mockRestoreRejectedByDocument();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar clientes" }));
  const dialog = await screen.findByRole("dialog", { name: /clientes soft eliminados/i });
  await user.click(await within(dialog).findByRole("button", { name: "Restaurar" }));
  await within(dialog).findByText(MENSAJE_DOCUMENTO_REPETIDO);
  await user.click(within(dialog).getByRole("button", { name: /cerrar/i }));
  await user.click(await screen.findByRole("button", { name: "Restaurar clientes" }));

  const reopened = await screen.findByRole("dialog", { name: /clientes soft eliminados/i });
  await within(reopened).findByText("Carlos Soto");
  expect(screen.queryByText(MENSAJE_DOCUMENTO_REPETIDO)).not.toBeInTheDocument();
});

it("muestra un mensaje cuando no hay clientes soft eliminados", async () => {
  server.use(
    http.get(URL, () => listResponse([])),
    // Hay un proveedor soft eliminado, pero ningún cliente: para esta pantalla no hay nada.
    http.get(DELETED_URL, () => HttpResponse.json([PROVEEDOR_SOFT_ELIMINADO])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar clientes" }));

  const dialog = await screen.findByRole("dialog", { name: /clientes soft eliminados/i });
  expect(
    await within(dialog).findByText(/no tienes clientes soft eliminados/i),
  ).toBeInTheDocument();
});

it("muestra un error cuando no se puede cargar la lista de clientes soft eliminados", async () => {
  server.use(
    http.get(URL, () => listResponse([])),
    http.get(DELETED_URL, () => HttpResponse.json({ message: "Error" }, { status: 500 })),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Restaurar clientes" }));

  const dialog = await screen.findByRole("dialog", { name: /clientes soft eliminados/i });
  expect(
    await within(dialog).findByText(/no pudimos cargar tus clientes soft eliminados/i),
  ).toBeInTheDocument();
});

it("el diálogo de eliminar un cliente dice que se puede restaurar desde «Restaurar clientes»", async () => {
  server.use(http.get(URL, () => listResponse([ANA])));
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /^eliminar$/i }));

  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent(/podrás restaurarlo desde «Restaurar clientes»/i);
  expect(dialog).not.toHaveTextContent(/no se puede deshacer/i);
});

it("el diálogo de eliminar un proveedor dice que se puede restaurar desde «Restaurar proveedores»", async () => {
  server.use(http.get(URL, () => listResponse([{ ...ANA, tipo: "proveedor" }])));
  const user = userEvent.setup();

  renderPage("proveedor");
  await user.click(await screen.findByRole("button", { name: /^eliminar$/i }));

  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent(/podrás restaurarlo desde «Restaurar proveedores»/i);
});

// ---------- paginacion y busqueda en el backend (historia 2q) ----------

function tercero(id: number, nombre: string, tipo: ThirdPartyType = "cliente") {
  return { ...ANA, id, tipo, nombre };
}

const PAGINA_1 = Array.from({ length: 10 }, (_, index) =>
  tercero(index + 1, `Tercero ${String(index + 1).padStart(2, "0")}`),
);
const PAGINA_2 = [tercero(11, "Tercero 11"), tercero(12, "Tercero 12")];

// El backend simulado: responde la pagina que se le pide de 12 terceros y guarda las peticiones,
// para revisar que parametros mando la pantalla.
function paginatedBackend() {
  const peticiones: URLSearchParams[] = [];
  server.use(
    http.get(URL, ({ request }) => {
      const params = new globalThis.URL(request.url).searchParams;
      peticiones.push(params);
      const items = params.get("page") === "2" ? PAGINA_2 : PAGINA_1;
      return HttpResponse.json({ items, total: 12 });
    }),
  );
  return peticiones;
}

it("muestra la pagina que manda el backend y el total", async () => {
  const peticiones = paginatedBackend();

  renderPage();

  expect(await screen.findByText("Tercero 01")).toBeInTheDocument();
  expect(screen.getByText("Tercero 10")).toBeInTheDocument();
  expect(screen.getByText("Mostrando 1–10 de 12")).toBeInTheDocument();
  expect(peticiones[0].get("page")).toBe("1");
  expect(peticiones[0].get("tipo")).toBe("cliente");
});

it("al cambiar de pagina pide esa pagina y muestra sus terceros", async () => {
  const peticiones = paginatedBackend();
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Tercero 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));

  expect(await screen.findByText("Tercero 11")).toBeInTheDocument();
  expect(screen.queryByText("Tercero 01")).not.toBeInTheDocument();
  expect(screen.getByText("Mostrando 11–12 de 12")).toBeInTheDocument();
  expect(peticiones.at(-1)?.get("page")).toBe("2");
});

it("al buscar le pide la busqueda al backend desde la pagina 1", async () => {
  const peticiones = paginatedBackend();
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Tercero 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));
  await screen.findByText("Tercero 11");
  await user.type(screen.getByLabelText(/buscar cliente/i), "jose");

  await waitFor(() => expect(peticiones.at(-1)?.get("search")).toBe("jose"));
  expect(peticiones.at(-1)?.get("page")).toBe("1");
});

it("si la pagina llega vacia, muestra la ultima que existe", async () => {
  // Pasa al eliminar el unico tercero de la ultima pagina: la pagina 2 ya no existe.
  let eliminado = false;
  server.use(
    http.get(URL, ({ request }) => {
      const page = new globalThis.URL(request.url).searchParams.get("page");
      if (eliminado) {
        return HttpResponse.json({ items: page === "1" ? PAGINA_1 : [], total: 10 });
      }
      return HttpResponse.json({ items: page === "2" ? [PAGINA_2[0]] : PAGINA_1, total: 11 });
    }),
    http.delete(`${URL}/:id`, () => {
      eliminado = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Tercero 01");
  await user.click(screen.getByRole("button", { name: "Página 2" }));
  await screen.findByText("Tercero 11");
  await user.click(screen.getByRole("button", { name: /^eliminar$/i }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(await screen.findByText("Tercero 01")).toBeInTheDocument();
  expect(screen.getByText("Mostrando 1–10 de 10")).toBeInTheDocument();
});

it.each([
  ["proveedor" as const, "Proveedores"],
  ["acreedor" as const, "Acreedores"],
])("la pantalla de %s le pide al backend solo los de su tipo", async (tipo, titulo) => {
  const peticiones = paginatedBackend();

  renderPage(tipo);

  expect(await screen.findByRole("heading", { name: titulo })).toBeInTheDocument();
  await screen.findByText("Tercero 01");
  expect(peticiones[0].get("tipo")).toBe(tipo);
  expect(peticiones[0].get("page")).toBe("1");
});

it("no ofrece elegir cuantos terceros ver por pagina", async () => {
  paginatedBackend();

  renderPage();
  await screen.findByText("Tercero 01");

  expect(screen.queryByRole("combobox", { name: /por página/i })).not.toBeInTheDocument();
});

// ---------- la busqueda espera a que se termine de escribir (historia 3z) ----------

it("escribir varias letras seguidas hace una sola peticion de busqueda", async () => {
  const peticiones = paginatedBackend();
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("Tercero 01");
  await user.type(screen.getByLabelText(/buscar cliente/i), "jose");

  await waitFor(() => expect(peticiones.at(-1)?.get("search")).toBe("jose"));
  // Ni "j", ni "jo", ni "jos": solo la busqueda completa
  expect(peticiones.filter((params) => params.has("search"))).toHaveLength(1);
});
