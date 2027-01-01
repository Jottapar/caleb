import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { sheetsHandler } from "../../../shared/test/sheetHelpers";
import { server } from "../../../shared/test/server";
import {
  chooseItem,
  clickItemOption,
  itemsHandler,
  typeInItem,
} from "../../../shared/test/itemHelpers";
import { chooseThirdParty, clickThirdPartyOption, thirdPartiesHandler, typeInThirdParty } from "../../../shared/test/thirdPartyHelpers";
import { ReceiptsPage } from "./ReceiptsPage";

const RECEIPTS_URL = "/api/v1/receipts";
const THIRD_PARTIES_URL = "/api/v1/third-parties";
const ITEMS_URL = "/api/v1/items";
const BANKS_URL = "/api/v1/banks";
const TAXES_URL = "/api/v1/taxes";
const COMPANY_URL = "/api/v1/company";

const SIN_IMPUESTO = { id: 1, nombre: "Sin impuesto", porcentaje: "0.00", activo: true };
const IVA_19 = { id: 2, nombre: "IVA 19%", porcentaje: "19.00", activo: true };

// La pantalla también pide las fichas técnicas y los impuestos (para los totales del carrito).
// Por defecto no hay fichas; un test que las necesite declara su propio handler con server.use,
// que tiene prioridad sobre este.
beforeEach(() => {
  server.use(
    sheetsHandler([]),
    http.get(TAXES_URL, () => HttpResponse.json([SIN_IMPUESTO, IVA_19])),
    // Los datos de la empresa van en el recibo impreso (historia 4f)
    http.get(COMPANY_URL, () => HttpResponse.json(EMPRESA)),
    // El logo de la hoja sale de /auth/me (historia 4g); por defecto la empresa no tiene logo
    http.get(ME_URL, () => HttpResponse.json(SESION)),
  );
});

const ME_URL = "/api/v1/auth/me";
const SESION = { user_name: "Johan", company_name: "Panadería La Espiga", logo_version: "" };

const EMPRESA = {
  nombre: "Panadería La Espiga",
  documento_fiscal: "9001234567",
  direccion: "Carrera 10 # 20-30",
  telefono: "6011234567",
  email: "ventas@espiga.com",
};

const FICHA = {
  id: 1,
  codigo: "F-0001",
  nombre: "Corte completo",
  precio_venta: "25000.00",
  impuesto_id: 1,
  activo: true,
  costo: "9000.00",
  costo_unidad: "9000.0000", // el costo con 4 decimales, como lo copia el recibo
  se_vende: true,
  insumos: [],
  servicios: [],
};

const CLIENTE = {
  id: 1,
  tipo: "cliente",
  nombre: "Cliente Uno",
  documento: "900123456",
  email: "uno@correo.com",
  telefono: "3001234567",
  direccion: "Calle 1 # 2-3",
  activo: true,
};

const PRODUCTO = {
  id: 1,
  codigo: "P-0001",
  codigo_fabricante: "",
  nombre: "Pan",
  unidad: "und",
  contenido: "1.0000",
  presentacion: "",
  costo: "2000.00",
  costo_unidad: "2000.0000",
  unidad_venta: "und",
  costo_unidad_venta: "2000.0000",
  precio_venta: "5000.00",
  impuesto_id: 1,
  se_vende: true,
  es_insumo: false,
  activo: true,
  existencias: "10.0000", existencias_compra: "10.0000", existencias_venta: "10.0000",
};

const RECIBO = {
  id: 1,
  tercero_id: 1,
  cliente_nombre: "Cliente Uno",
  // Los datos del cliente vienen en el recibo (historia 4k): los mismos de CLIENTE
  cliente_documento: "900123456",
  cliente_email: "uno@correo.com",
  cliente_telefono: "3001234567",
  cliente_direccion: "Calle 1 # 2-3",
  numero: "R-0001",
  fecha: "2026-11-11",
  condicion: "contado",
  fecha_vencimiento: "2026-11-11",
  estado: "emitido",
  subtotal: "10000.00",
  impuestos_total: "0.00",
  total: "10000.00",
  costo_total: "4000.00",
  margen: "60.00",
  notas: "",
  saldo: "0.00",
  lineas: [
    {
      id: 1,
      item_id: 1,
      descripcion: "Pan",
      cantidad: "2.0000",
      precio_unitario: "5000.00",
      costo_unitario: "2000.0000",
      costo_total: "4000.00",
      margen: "60.00",
      impuesto_porcentaje: "0.00",
      total_linea: "10000.00",
    },
  ],
  lineas_fichas: [],
};

function renderPage() {
  renderWithProviders([{ path: "/", element: <ReceiptsPage /> }]);
}


it("muestra un mensaje cuando no hay recibos registrados todavía", async () => {
  server.use(http.get(RECEIPTS_URL, () => HttpResponse.json([])));

  renderPage();

  expect(
    await screen.findByText(/no tienes recibos emitidos/i),
  ).toBeInTheDocument();
});

it("crea un recibo eligiendo un cliente y agregando un producto al carrito", async () => {
  let recibos: unknown[] = [];
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json(recibos)),
    http.post(RECEIPTS_URL, async ({ request }) => {
      const data = (await request.json()) as Record<string, unknown>;
      const creado = {
        id: 1,
        numero: "R-0001",
        fecha: "2026-11-11",
        condicion: "contado",
        fecha_vencimiento: "2026-11-11",
        estado: "emitido",
        subtotal: "10000.00",
        impuestos_total: "0.00",
        total: "10000.00",
        notas: "",
        saldo: "0.00",
        lineas: [],
        ...data,
      };
      recibos = [creado];
      return HttpResponse.json(creado, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await chooseItem(user, dialog, "Producto", "Pan");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "2");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.selectOptions(
    within(dialog).getByLabelText(/condición/i),
    "contado",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Crear Recibo" }),
  );

  expect(screen.queryByRole("dialog", { name: "Crear Recibo" })).not.toBeInTheDocument();
  expect(await screen.findByText("R-0001")).toBeInTheDocument();
});

it("muestra el campo de vencimiento solo cuando elijo crédito en el desplegable", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");

  expect(
    within(dialog).queryByLabelText(/vencimiento/i),
  ).not.toBeInTheDocument();
  await user.selectOptions(
    within(dialog).getByLabelText(/condición/i),
    "credito",
  );

  expect(within(dialog).getByLabelText(/vencimiento/i)).toBeInTheDocument();
});

it("crea un recibo a crédito con su fecha de vencimiento", async () => {
  let body: Record<string, unknown> = {};
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.post(RECEIPTS_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(
        { ...RECIBO, condicion: "credito" },
        { status: 201 },
      );
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await chooseItem(user, dialog, "Producto", "Pan");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "2");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.selectOptions(
    within(dialog).getByLabelText(/condición/i),
    "credito",
  );
  await user.type(within(dialog).getByLabelText(/vencimiento/i), "2026-12-01");
  await user.click(
    within(dialog).getByRole("button", { name: "Crear Recibo" }),
  );

  expect(screen.queryByRole("dialog", { name: "Crear Recibo" })).not.toBeInTheDocument();
  expect(body.condicion).toBe("credito");
  expect(body.fecha_vencimiento).toBe("2026-12-01");
});

it("quita una línea del carrito antes de confirmar", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Pan");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "2");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.click(within(dialog).getByRole("button", { name: /quitar/i }));

  expect(
    within(dialog).queryByRole("cell", { name: "Pan" }),
  ).not.toBeInTheDocument();
});

function mockBase(extra: ReturnType<typeof http.get>[] = []) {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
    ...extra,
  );
}

it("el cliente y la condición empiezan vacíos y sin ellos no se puede crear el recibo", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");

  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("");
  expect(within(dialog).getByLabelText(/condición/i)).toHaveValue("");
  await chooseItem(user, dialog, "Producto", "Pan");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "2");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  const crear = within(dialog).getByRole("button", { name: "Crear Recibo" });
  expect(crear).toBeDisabled();

  // Con cliente pero sin condición, sigue deshabilitado
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  expect(crear).toBeDisabled();
  await user.selectOptions(
    within(dialog).getByLabelText(/condición/i),
    "contado",
  );
  expect(crear).toBeEnabled();
});

it("al elegir un cliente muestra su documento, correo, teléfono y dirección", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).queryByText(/900123456/)).not.toBeInTheDocument();
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");

  expect(within(dialog).getByText(/900123456/)).toBeInTheDocument();
  expect(within(dialog).getByText(/uno@correo\.com/)).toBeInTheDocument();
  expect(within(dialog).getByText(/3001234567/)).toBeInTheDocument();
  expect(within(dialog).getByText(/Calle 1 # 2-3/)).toBeInTheDocument();
});

it("crea un cliente desde el recibo con el mismo formulario y queda elegido", async () => {
  let terceros: (typeof CLIENTE)[] = [CLIENTE];
  let enviado: Record<string, unknown> = {};
  const NUEVO = {
    id: 2,
    tipo: "cliente",
    nombre: "Cliente Nuevo",
    documento: "800111222",
    email: "nuevo@correo.com",
    telefono: "3109876543",
    direccion: "Carrera 4 # 5-6",
    activo: true,
    cuenta_bancaria: null,
  };
  server.use(
    thirdPartiesHandler(() => terceros),
    http.post(THIRD_PARTIES_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      terceros = [CLIENTE, NUEVO];
      return HttpResponse.json(NUEVO, { status: 201 });
    }),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear Recibo" });
  await user.click(
    within(dialog).getByRole("button", { name: "Crear cliente" }),
  );
  const clienteDialog = await screen.findByRole("dialog", {
    name: "Crear cliente",
  });

  // El tipo no se pregunta: desde un recibo siempre se crea un cliente
  expect(within(clienteDialog).queryByLabelText("Tipo")).not.toBeInTheDocument();

  await user.type(
    within(clienteDialog).getByLabelText("Nombre"),
    "Cliente Nuevo",
  );
  await user.type(
    within(clienteDialog).getByLabelText("Documento"),
    "800111222",
  );
  await user.type(
    within(clienteDialog).getByLabelText("Correo"),
    "nuevo@correo.com",
  );
  await user.type(
    within(clienteDialog).getByLabelText("Teléfono"),
    "3109876543",
  );
  await user.type(
    within(clienteDialog).getByLabelText("Dirección"),
    "Carrera 4 # 5-6",
  );
  await user.click(
    within(clienteDialog).getByRole("button", { name: "Guardar" }),
  );

  // El cliente creado queda elegido en el recibo y se ven sus datos
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Crear cliente" }),
    ).not.toBeInTheDocument(),
  );
  expect(enviado).toMatchObject({ tipo: "cliente", nombre: "Cliente Nuevo" });
  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("Cliente Nuevo");
  expect(within(dialog).getByText(/800111222/)).toBeInTheDocument();
});

it("busca un cliente por su documento y queda elegido con sus datos a la vista", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByLabelText("Buscar por documento"),
    "900123456",
  );
  await user.click(within(dialog).getByRole("button", { name: "Buscar" }));

  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("Cliente Uno");
  expect(within(dialog).getByText(/uno@correo\.com/)).toBeInTheDocument();
});

it("Enter en el campo de documento también busca", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByLabelText("Buscar por documento"),
    "900123456{Enter}",
  );

  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("Cliente Uno");
});

it("el documento se busca exacto, sin los espacios de los extremos", async () => {
  // Un cliente con el documento 1.23 y otro con 123: son distintos, no se confunden.
  const PUNTOS = { ...CLIENTE, id: 2, nombre: "Cliente Dos", documento: "1.23" };
  const EXACTO = { ...CLIENTE, id: 3, nombre: "Cliente Tres", documento: "123" };
  server.use(
    thirdPartiesHandler([CLIENTE, PUNTOS, EXACTO]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByLabelText("Buscar por documento"),
    "  123  {Enter}",
  );

  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("Cliente Tres");
});

it("si ningún cliente tiene el documento, avisa y ofrece Crear cliente con ese documento ya escrito", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByLabelText("Buscar por documento"),
    "999{Enter}",
  );

  expect(
    within(dialog).getByText("No hay un cliente con el documento 999."),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("");

  await user.click(
    within(dialog).getByRole("button", { name: "Crear cliente" }),
  );
  const clienteDialog = await screen.findByRole("dialog", {
    name: "Crear cliente",
  });
  expect(within(clienteDialog).getByLabelText("Documento")).toHaveValue("999");
});

it("el aviso de «no encontrado» desaparece al cambiar el texto del campo", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  const campo = within(dialog).getByLabelText("Buscar por documento");
  await user.type(campo, "999{Enter}");
  expect(
    within(dialog).getByText("No hay un cliente con el documento 999."),
  ).toBeInTheDocument();

  await user.type(campo, "1");

  expect(
    within(dialog).queryByText(/No hay un cliente con el documento/),
  ).not.toBeInTheDocument();
});

it("Buscar no hace nada mientras el campo de documento esté vacío", async () => {
  // Un cliente con el documento vacío no debe salir al buscar sin escribir nada
  const SIN_DOCUMENTO = { ...CLIENTE, id: 2, nombre: "Sin Documento", documento: "" };
  server.use(
    thirdPartiesHandler([CLIENTE, SIN_DOCUMENTO]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  const campo = within(dialog).getByLabelText("Buscar por documento");
  const buscar = within(dialog).getByRole("button", { name: "Buscar" });

  // Vacío o solo espacios: el botón está deshabilitado y Enter tampoco elige nada
  expect(buscar).toBeDisabled();
  await user.type(campo, "   {Enter}");
  expect(buscar).toBeDisabled();
  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("");

  // Con un documento escrito, se habilita
  await user.type(campo, "9");
  expect(buscar).toBeEnabled();
});

it("el cliente creado desde la búsqueda queda elegido, con el documento que se buscó", async () => {
  let enviado: Record<string, unknown> = {};
  let terceros = [CLIENTE];
  const NUEVO = {
    id: 2,
    tipo: "cliente",
    nombre: "Cliente Nuevo",
    documento: "999",
    email: "nuevo@correo.com",
    telefono: "3109876543",
    direccion: "Carrera 4 # 5-6",
    activo: true,
    cuenta_bancaria: null,
  };
  server.use(
    thirdPartiesHandler(() => terceros),
    http.post(THIRD_PARTIES_URL, async ({ request }) => {
      enviado = (await request.json()) as Record<string, unknown>;
      terceros = [CLIENTE, NUEVO];
      return HttpResponse.json(NUEVO, { status: 201 });
    }),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog", { name: "Crear Recibo" });
  await user.type(
    within(dialog).getByLabelText("Buscar por documento"),
    "999{Enter}",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Crear cliente" }),
  );
  const clienteDialog = await screen.findByRole("dialog", {
    name: "Crear cliente",
  });
  // El documento ya viene escrito: solo se llenan los demás datos
  await user.type(
    within(clienteDialog).getByLabelText("Nombre"),
    "Cliente Nuevo",
  );
  await user.type(
    within(clienteDialog).getByLabelText("Correo"),
    "nuevo@correo.com",
  );
  await user.type(
    within(clienteDialog).getByLabelText("Teléfono"),
    "3109876543",
  );
  await user.type(
    within(clienteDialog).getByLabelText("Dirección"),
    "Carrera 4 # 5-6",
  );
  await user.click(
    within(clienteDialog).getByRole("button", { name: "Guardar" }),
  );

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Crear cliente" }),
    ).not.toBeInTheDocument(),
  );
  expect(enviado).toMatchObject({ tipo: "cliente", documento: "999" });
  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("Cliente Nuevo");
  // Ya hay cliente elegido: el aviso de "no encontrado" deja de tener sentido
  expect(
    within(dialog).queryByText(/No hay un cliente con el documento/),
  ).not.toBeInTheDocument();
});

it("un proveedor con ese documento no se encuentra como cliente", async () => {
  const PROVEEDOR = {
    ...CLIENTE,
    id: 2,
    tipo: "proveedor",
    nombre: "Proveedor Uno",
    documento: "555",
  };
  server.use(
    thirdPartiesHandler([CLIENTE, PROVEEDOR]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(
    within(dialog).getByLabelText("Buscar por documento"),
    "555{Enter}",
  );

  expect(
    within(dialog).getByText("No hay un cliente con el documento 555."),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toHaveValue("");
});

it("producto y cantidad están en la misma fila, junto al botón Agregar", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");

  // La fila que contiene el botón Agregar contiene también Producto y Cantidad
  const fila = within(dialog).getByRole("button", { name: "Agregar" })
    .parentElement as HTMLElement;
  expect(within(fila).getByRole("combobox", { name: "Producto" })).toBeInTheDocument();
  expect(within(fila).getByLabelText("Cantidad")).toBeInTheDocument();
});

it("el desplegable ofrece los productos activos que se venden y las fichas activas", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([
        PRODUCTO,
        { ...PRODUCTO, id: 2, nombre: "Gel", se_vende: false, es_insumo: true },
        { ...PRODUCTO, id: 3, nombre: "Pan viejo", activo: false },
      ]),
    sheetsHandler([
        FICHA,
        { ...FICHA, id: 2, nombre: "Ficha apagada", activo: false },
      ]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  // La lista del selector se abre al hacer clic en el campo (historia 3aa)
  await user.click(await within(dialog).findByRole("combobox", { name: "Producto" }));
  await within(screen.getByRole("listbox")).findByRole("option", { name: "Pan" });
  const opciones = within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.textContent);

  // Sin el insumo que no se vende, sin el producto inactivo y sin la ficha inactiva
  expect(opciones).toEqual(["Pan", "Corte completo (ficha F-0001)"]);
});

it("el desplegable ofrece también las fichas que pasan de la primera página de 10", async () => {
  // Hasta la historia 7l el recibo elige entre todas las fichas, aunque el backend las mande de a 10
  const doce = Array.from({ length: 12 }, (_, index) => ({
    ...FICHA,
    id: index + 1,
    codigo: `F-${String(index + 1).padStart(4, "0")}`,
    nombre: `Ficha ${String(index + 1).padStart(2, "0")}`,
  }));
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([]),
    sheetsHandler(doce),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(await within(dialog).findByRole("combobox", { name: "Producto" }));

  expect(
    await within(screen.getByRole("listbox")).findByRole("option", {
      name: "Ficha 12 (ficha F-0012)",
    }),
  ).toBeInTheDocument();
});

it("el desplegable no ofrece las fichas que no se venden", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    sheetsHandler([
        FICHA,
        { ...FICHA, id: 2, codigo: "F-0002", nombre: "Salsa de la casa", se_vende: false },
      ]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  // La lista del selector se abre al hacer clic en el campo (historia 3aa)
  await user.click(await within(dialog).findByRole("combobox", { name: "Producto" }));
  await within(screen.getByRole("listbox")).findByRole("option", { name: "Pan" });
  const opciones = within(screen.getByRole("listbox"))
    .getAllByRole("option")
    .map((option) => option.textContent);

  // La salsa solo va dentro de otras fichas (historia 7g)
  expect(opciones).toEqual(["Pan", "Corte completo (ficha F-0001)"]);
});

it("vende una ficha: la agrega al carrito y envía lineas_fichas", async () => {
  let body: Record<string, unknown> = {};
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    sheetsHandler([FICHA]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
    http.post(RECEIPTS_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(RECIBO, { status: 201 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await chooseItem(user, dialog, "Producto", "Corte completo (ficha F-0001)");
  await user.type(within(dialog).getByLabelText("Cantidad"), "3");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  expect(
    within(dialog).getByRole("cell", { name: "Corte completo" }),
  ).toBeInTheDocument();
  await user.selectOptions(
    within(dialog).getByLabelText(/condición/i),
    "contado",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Crear Recibo" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Crear Recibo" })).not.toBeInTheDocument(),
  );
  expect(body.lineas).toEqual([]);
  expect(body.lineas_fichas).toEqual([
    { ficha_tecnica_id: 1, cantidad: "3", precio_unitario: "25000.00" },
  ]);
});

it("un producto y una ficha con el mismo id no se confunden en el carrito", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]), // id 1
    sheetsHandler([FICHA]), // id 1
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  // Desde la historia 3aa no hay producto elegido de entrada: se elige el Pan primero
  await chooseItem(user, dialog, "Producto", "Pan");
  await user.type(within(dialog).getByLabelText("Cantidad"), "1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await chooseItem(user, dialog, "Producto", "Corte completo (ficha F-0001)");
  await user.type(within(dialog).getByLabelText("Cantidad"), "1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));

  // Las dos líneas conviven: agregar la ficha no reemplazó al producto
  expect(within(dialog).getByRole("cell", { name: "Pan" })).toBeInTheDocument();
  expect(
    within(dialog).getByRole("cell", { name: "Corte completo" }),
  ).toBeInTheDocument();
});

it("escribir el código de un producto y dar Enter lo agrega al carrito con cantidad 1 y vacía el campo", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("combobox", { name: "Producto" });
  // El lector de código de barras escribe el código y da Enter, como un teclado
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");

  const fila = within(dialog).getByRole("cell", { name: "Pan" }).closest("tr");
  expect(fila).not.toBeNull();
  expect(within(fila as HTMLElement).getByRole("cell", { name: "1 und" })).toBeInTheDocument();
  expect(within(dialog).getByLabelText("Código")).toHaveValue("");
});

it("escanear el código del fabricante de un producto lo agrega al carrito con cantidad 1", async () => {
  mockBase();
  // Un server.use posterior tiene prioridad sobre el producto de mockBase
  server.use(
    itemsHandler([{ ...PRODUCTO, nombre: "Gaseosa", codigo_fabricante: "7702004003508" }]),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Código"), "7702004003508{Enter}");

  const fila = within(dialog).getByRole("cell", { name: "Gaseosa" }).closest("tr");
  expect(fila).not.toBeNull();
  expect(within(fila as HTMLElement).getByRole("cell", { name: "1 und" })).toBeInTheDocument();
});

it("dar Enter con el campo Código vacío no agrega nada", async () => {
  // PRODUCTO no tiene código del fabricante (""): un Enter vacío no debe encontrarlo
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Código"), "{Enter}");

  expect(within(dialog).queryByRole("cell", { name: "Pan" })).not.toBeInTheDocument();
});

it("el código de una ficha también la agrega al carrito con cantidad 1", async () => {
  mockBase([sheetsHandler([FICHA])]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Código"), "F-0001{Enter}");

  const fila = within(dialog)
    .getByRole("cell", { name: "Corte completo" })
    .closest("tr");
  expect(fila).not.toBeNull();
  expect(within(fila as HTMLElement).getByRole("cell", { name: "1" })).toBeInTheDocument();
});

it("escanear dos veces el mismo producto deja una sola línea con cantidad 2, y así se envía al crear el recibo", async () => {
  let body: Record<string, unknown> = {};
  mockBase([
    http.post(RECEIPTS_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(RECIBO, { status: 201 });
    }),
  ]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("combobox", { name: "Producto" });
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");

  // Una sola fila de Pan, con 2
  expect(within(dialog).getAllByRole("cell", { name: "Pan" })).toHaveLength(1);
  const fila = within(dialog).getByRole("cell", { name: "Pan" }).closest("tr");
  expect(within(fila as HTMLElement).getByRole("cell", { name: "2 und" })).toBeInTheDocument();

  await user.selectOptions(within(dialog).getByLabelText(/condición/i), "contado");
  await user.click(within(dialog).getByRole("button", { name: "Crear Recibo" }));

  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Crear Recibo" })).not.toBeInTheDocument());
  expect(body.lineas).toEqual([
    { item_id: 1, cantidad: "2", unidad: "und", precio_unitario: "5000.00" },
  ]);
});

it("el código se busca exacto, sin los espacios de los extremos", async () => {
  // P-00011 empieza igual que P-0001: son productos distintos y no se confunden.
  const PARECIDO = { ...PRODUCTO, id: 2, codigo: "P-00011", nombre: "Pan grande" };
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PARECIDO, PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Código"), "  P-0001  {Enter}");

  expect(within(dialog).getByRole("cell", { name: "Pan" })).toBeInTheDocument();
  expect(within(dialog).queryByRole("cell", { name: "Pan grande" })).not.toBeInTheDocument();
});

it("un código que no existe avisa con el código escrito y no agrega nada", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("combobox", { name: "Producto" });
  await user.type(within(dialog).getByLabelText("Código"), "X-999{Enter}");

  expect(
    within(dialog).getByText("No hay un producto o ficha a la venta con el código X-999."),
  ).toBeInTheDocument();
  expect(within(dialog).queryByRole("table")).not.toBeInTheDocument();
});

it("el código de un producto inactivo, de uno que no se vende o de una ficha que no se vende avisa y no agrega nada", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([
        PRODUCTO,
        { ...PRODUCTO, id: 2, codigo: "P-0002", nombre: "Pan viejo", activo: false },
        { ...PRODUCTO, id: 3, codigo: "P-0003", nombre: "Gel", se_vende: false, es_insumo: true },
      ]),
    sheetsHandler([
        { ...FICHA, id: 2, codigo: "F-0002", nombre: "Salsa de la casa", se_vende: false },
      ]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");

  for (const codigo of ["P-0002", "P-0003", "F-0002"]) {
    await user.type(within(dialog).getByLabelText("Código"), `${codigo}{Enter}`);
    expect(
      within(dialog).getByText(
        `No hay un producto o ficha a la venta con el código ${codigo}.`,
      ),
    ).toBeInTheDocument();
  }
  expect(within(dialog).queryByRole("table")).not.toBeInTheDocument();
});

it("el aviso de código no encontrado se borra en el siguiente intento", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("combobox", { name: "Producto" });
  await user.type(within(dialog).getByLabelText("Código"), "X-999{Enter}");
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");

  expect(
    within(dialog).queryByText(/No hay un producto o ficha a la venta/),
  ).not.toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: "Pan" })).toBeInTheDocument();
});

it("debajo del botón dice qué falta para crear el recibo", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");

  expect(
    within(dialog).getByText(
      "Falta: elegir un cliente, elegir la condición, agregar al menos un producto o ficha técnica.",
    ),
  ).toBeInTheDocument();

  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await user.selectOptions(
    within(dialog).getByLabelText(/condición/i),
    "credito",
  );
  expect(
    within(dialog).getByText(
      "Falta: indicar la fecha de vencimiento, agregar al menos un producto o ficha técnica.",
    ),
  ).toBeInTheDocument();

  await user.type(within(dialog).getByLabelText(/vencimiento/i), "2026-12-01");
  await chooseItem(user, dialog, "Producto", "Pan");
  await user.type(within(dialog).getByLabelText("Cantidad"), "2");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  // Ya no falta nada: el texto desaparece
  expect(within(dialog).queryByText(/^Falta:/)).not.toBeInTheDocument();
});

it("el detalle del recibo muestra también las fichas vendidas", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    http.get(RECEIPTS_URL, () =>
      HttpResponse.json([
        {
          ...RECIBO,
          lineas: [],
          lineas_fichas: [
            {
              id: 1,
              ficha_tecnica_id: 1,
              descripcion: "Corte completo",
              cantidad: "3.0000",
              precio_unitario: "25000.00",
              impuesto_porcentaje: "0.00",
              total_linea: "75000.00",
            },
          ],
        },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: /ver/i }));
  const dialog = await screen.findByRole("dialog");

  expect(
    within(dialog).getByText("Corte completo (ficha)"),
  ).toBeInTheDocument();
  expect(within(dialog).getByText("75000.00")).toBeInTheDocument();
});

it("muestra el error del backend si el servidor rechaza el recibo", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.post(RECEIPTS_URL, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "No hay existencias suficientes de Pan",
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Pan");
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "20");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.selectOptions(
    within(dialog).getByLabelText(/condición/i),
    "contado",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Crear Recibo" }),
  );

  expect(
    await within(dialog).findByText("No hay existencias suficientes de Pan"),
  ).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: "Pan" })).toBeInTheDocument();
});

it("muestra la lista de recibos con su número", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([RECIBO])),
  );

  renderPage();

  expect(await screen.findByText("R-0001")).toBeInTheDocument();
});

it("muestra el detalle completo de un recibo al hacer clic en Ver", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([RECIBO])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const dialog = await screen.findByRole("dialog");

  expect(within(dialog).getByText(/R-0001/)).toBeInTheDocument();
  expect(within(dialog).getByText(/Cliente Uno/)).toBeInTheDocument();
  expect(within(dialog).getByText(/2026-11-11/)).toBeInTheDocument();
  expect(within(dialog).getByRole("cell", { name: "Pan" })).toBeInTheDocument();
  expect(
    within(dialog).getByRole("cell", { name: "2" }),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("cell", { name: "5000.00" }),
  ).toBeInTheDocument();
  expect(within(dialog).getByText("10000.00")).toBeInTheDocument();
});

it("la lista muestra la condición (Contado o Crédito) y si el recibo está Activo o Cancelado", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () =>
      HttpResponse.json([
        RECIBO, // contado, emitido
        { ...RECIBO, id: 2, numero: "R-0002", condicion: "credito" },
        { ...RECIBO, id: 3, numero: "R-0003", estado: "anulado" },
      ]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  expect(
    await screen.findByRole("columnheader", { name: "Condición" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("columnheader", { name: "Estado" })).toBeInTheDocument();
  expect(screen.getAllByRole("cell", { name: "Contado" })).toHaveLength(2);
  expect(screen.getByRole("cell", { name: "Crédito" })).toBeInTheDocument();

  // Cada fila dice si está activa o cancelada
  const fila = (numero: string) =>
    screen.getByText(numero).closest("tr") as HTMLElement;
  expect(within(fila("R-0001")).getByText("Activo")).toBeInTheDocument();
  expect(within(fila("R-0002")).getByText("Activo")).toBeInTheDocument();
  expect(within(fila("R-0003")).getByText("Cancelado")).toBeInTheDocument();
  // Los valores internos del backend no se muestran
  expect(screen.queryByText("emitido")).not.toBeInTheDocument();
  expect(screen.queryByText("anulado")).not.toBeInTheDocument();

  await user.click(within(fila("R-0001")).getByRole("button", { name: "Ver" }));
  expect(
    within(await screen.findByRole("dialog")).getByText(/Estado: Activo/),
  ).toBeInTheDocument();
});

it("cancela un recibo a crédito desde el detalle tras confirmar", async () => {
  let recibo = { ...RECIBO, condicion: "credito", saldo: "10000.00" };
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([recibo])),
    http.post(`${RECEIPTS_URL}/:id/cancel`, () => {
      recibo = { ...recibo, estado: "anulado" };
      return HttpResponse.json(recibo);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Cancelar recibo" }),
  );
  const confirmDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(confirmDialog).getByRole("button", { name: "Cancelar recibo" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  await user.click(screen.getByRole("button", { name: "Ver" }));
  expect(
    within(await screen.findByRole("dialog")).getByText(/Estado: Cancelado/),
  ).toBeInTheDocument();
});

it("un recibo anulado no ofrece cancelar de nuevo", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () =>
      HttpResponse.json([{ ...RECIBO, estado: "anulado", condicion: "credito" }]),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const dialog = await screen.findByRole("dialog");

  expect(
    within(dialog).queryByRole("button", { name: "Cancelar recibo" }),
  ).not.toBeInTheDocument();
});

it("cancela un recibo desde el detalle tras confirmar", async () => {
  let recibo = { ...RECIBO };
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([recibo])),
    http.post(`${RECEIPTS_URL}/:id/cancel`, () => {
      recibo = { ...recibo, estado: "anulado" };
      return HttpResponse.json(recibo);
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Cancelar recibo" }),
  );
  const confirmDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(confirmDialog).getByRole("button", { name: "Cancelar recibo" }),
  );

  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  // El estado ya no está en la lista: se ve en el detalle
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  expect(
    within(await screen.findByRole("dialog")).getByText(/Estado: Cancelado/),
  ).toBeInTheDocument();
});

it("no cancela el recibo si cierro el diálogo de confirmación sin confirmar", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([RECIBO])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Cancelar recibo" }),
  );
  const confirmDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(confirmDialog).getByRole("button", { name: "Cancelar" }),
  );

  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  // Sigue activo: el botón de cancelar del detalle todavía está
  await user.click(screen.getByRole("button", { name: "Ver" }));
  expect(
    within(await screen.findByRole("dialog")).getByText(/Estado: Activo/),
  ).toBeInTheDocument();
});

it("cierra el detalle del recibo y vuelve al listado", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([RECIBO])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  await screen.findByRole("dialog");
  await user.click(screen.getByRole("button", { name: /cerrar/i }));

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByText("R-0001")).toBeInTheDocument();
});

// ---------- Paginación y filtros de la lista ----------
const CLIENTE_DOS = { ...CLIENTE, id: 2, nombre: "Cliente Dos" };

function recibo(id: number, terceroId = 1, fecha = "2026-11-11") {
  return {
    ...RECIBO,
    id,
    tercero_id: terceroId,
    numero: `R-${String(id).padStart(4, "0")}`,
    fecha,
    fecha_vencimiento: fecha,
  };
}

function mockLista(recibos: unknown[]) {
  server.use(
    thirdPartiesHandler([CLIENTE, CLIENTE_DOS]),
    http.get(RECEIPTS_URL, () => HttpResponse.json(recibos)),
  );
}

// 23 recibos: R-0001 ... R-0023. Los pares son del Cliente Dos (11 en total).
const VEINTITRES_RECIBOS = Array.from({ length: 23 }, (_, index) =>
  recibo(index + 1, (index + 1) % 2 === 0 ? 2 : 1),
);

it("la lista de recibos va paginada de 10 en 10, con el más reciente primero", async () => {
  mockLista(VEINTITRES_RECIBOS);
  const user = userEvent.setup();

  renderPage();

  // Misma fecha: el último creado va primero. La primera página trae R-0023 ... R-0014
  expect(await screen.findByText("R-0023")).toBeInTheDocument();
  expect(screen.getByText("R-0014")).toBeInTheDocument();
  expect(screen.queryByText("R-0013")).not.toBeInTheDocument();
  expect(screen.getByText("Mostrando 1–10 de 23")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: /página siguiente/i }));

  expect(await screen.findByText("R-0013")).toBeInTheDocument();
  expect(screen.queryByText("R-0023")).not.toBeInTheDocument();
  expect(screen.getByText("Mostrando 11–20 de 23")).toBeInTheDocument();
});

it("permite ver 50 recibos por página y solo ofrece 10 y 50", async () => {
  mockLista(VEINTITRES_RECIBOS);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0023");
  const selector = screen.getByRole("combobox", { name: /recibos por página/i });
  expect(
    within(selector)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["10", "50"]);
  await user.selectOptions(selector, "50");

  expect(screen.getByText("R-0001")).toBeInTheDocument();
  expect(screen.getByText("Mostrando 1–23 de 23")).toBeInTheDocument();
});

it("ordena por fecha de emisión, el más reciente primero, aunque se haya creado antes", async () => {
  mockLista([
    recibo(1, 1, "2026-11-10"), // creado primero pero emitido más tarde
    recibo(2, 1, "2026-11-01"),
    recibo(3, 1, "2026-11-05"),
  ]);

  renderPage();
  await screen.findByText("R-0001");

  const numeros = screen
    .getAllByRole("row")
    .slice(1) // sin el encabezado
    .map((fila) => within(fila).getAllByRole("cell")[0].textContent);
  expect(numeros).toEqual(["R-0001", "R-0003", "R-0002"]);
});

it("Filtrar por cliente busca en el backend activos e inactivos y filtra la lista", async () => {
  mockLista([recibo(1, 1), recibo(2, 2), recibo(3, 1)]);
  const peticiones: URLSearchParams[] = [];
  server.use(
    http.get(THIRD_PARTIES_URL, ({ request }) => {
      const params = new URL(request.url).searchParams;
      peticiones.push(params);
      return HttpResponse.json({ items: [CLIENTE_DOS], total: 1 });
    }),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0002");
  await chooseThirdParty(user, document.body, "Filtrar por cliente", "Cliente Dos");

  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.queryByText("R-0001")).not.toBeInTheDocument();
  expect(screen.queryByText("R-0003")).not.toBeInTheDocument();
  const ultima = peticiones.at(-1);
  expect(ultima?.get("tipo")).toBe("cliente");
  expect(ultima?.has("activo")).toBe(false);
});

it("filtra por fecha de emisión con desde y hasta inclusivos", async () => {
  mockLista([
    recibo(1, 1, "2026-11-01"),
    recibo(2, 1, "2026-11-05"),
    recibo(3, 1, "2026-11-10"),
    recibo(4, 1, "2026-11-15"),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0001");
  await user.type(screen.getByLabelText("Emitido desde"), "2026-11-05");
  await user.type(screen.getByLabelText("Emitido hasta"), "2026-11-10");

  // Los extremos (05 y 10) entran; el 01 y el 15 no
  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.getByText("R-0003")).toBeInTheDocument();
  expect(screen.queryByText("R-0001")).not.toBeInTheDocument();
  expect(screen.queryByText("R-0004")).not.toBeInTheDocument();
});

it("combina el filtro de cliente con el de fecha", async () => {
  mockLista([
    recibo(1, 1, "2026-11-01"),
    recibo(2, 2, "2026-11-01"),
    recibo(3, 2, "2026-11-20"),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0001");
  await chooseThirdParty(user, document.body, "Filtrar por cliente", "Cliente Dos");
  await user.type(screen.getByLabelText("Emitido desde"), "2026-11-10");

  expect(screen.getByText("R-0003")).toBeInTheDocument();
  expect(screen.queryByText("R-0002")).not.toBeInTheDocument();
  expect(screen.queryByText("R-0001")).not.toBeInTheDocument();
});

it("al filtrar vuelve a la primera página y pagina sobre el resultado filtrado", async () => {
  mockLista(VEINTITRES_RECIBOS);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0023");
  await user.click(screen.getByRole("button", { name: /página siguiente/i }));
  await screen.findByText("Mostrando 11–20 de 23");
  await chooseThirdParty(user, document.body, "Filtrar por cliente", "Cliente Dos");

  // Son 11 recibos del Cliente Dos: de nuevo la página 1, con 10 de esos 11
  expect(await screen.findByText("Mostrando 1–10 de 11")).toBeInTheDocument();
  expect(screen.getByText("R-0022")).toBeInTheDocument();
});

it("avisa cuando ningún recibo coincide y Limpiar filtros los restablece", async () => {
  mockLista([recibo(1, 1, "2026-11-01")]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0001");
  await user.type(screen.getByLabelText("Emitido desde"), "2026-12-01");

  expect(screen.getByText("Ningún recibo coincide con el filtro.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));

  expect(screen.getByText("R-0001")).toBeInTheDocument();
  expect(screen.getByLabelText("Emitido desde")).toHaveValue("");
  expect(screen.queryByRole("button", { name: "Limpiar filtros" })).not.toBeInTheDocument();
});

// ---------- Filtros por condición y por estado ----------
function reciboCon(
  id: number,
  terceroId: number,
  condicion: "contado" | "credito",
  estado: "emitido" | "anulado" = "emitido",
) {
  return { ...recibo(id, terceroId), condicion, estado };
}

it("filtra por condición: solo contado o solo crédito", async () => {
  mockLista([
    reciboCon(1, 1, "contado"),
    reciboCon(2, 1, "credito"),
    reciboCon(3, 2, "credito"),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0001");
  await user.selectOptions(
    screen.getByLabelText("Filtrar por condición"),
    "Crédito",
  );

  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.getByText("R-0003")).toBeInTheDocument();
  expect(screen.queryByText("R-0001")).not.toBeInTheDocument();
});

it("filtra por estado: solo activos o solo cancelados", async () => {
  mockLista([
    reciboCon(1, 1, "contado"),
    reciboCon(2, 1, "contado", "anulado"),
    reciboCon(3, 1, "credito", "anulado"),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0001");
  await user.selectOptions(
    screen.getByLabelText("Filtrar por estado"),
    "Cancelados",
  );

  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.getByText("R-0003")).toBeInTheDocument();
  expect(screen.queryByText("R-0001")).not.toBeInTheDocument();

  await user.selectOptions(screen.getByLabelText("Filtrar por estado"), "Activos");
  expect(screen.getByText("R-0001")).toBeInTheDocument();
  expect(screen.queryByText("R-0002")).not.toBeInTheDocument();
});

it("busca los recibos de un cliente y los filtra también por condición", async () => {
  mockLista([
    reciboCon(1, 1, "contado"),
    reciboCon(2, 1, "credito"),
    reciboCon(3, 2, "credito"),
    reciboCon(4, 1, "credito", "anulado"),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0001");
  await chooseThirdParty(user, document.body, "Filtrar por cliente", "Cliente Uno");
  // Todos los recibos del cliente, de cualquier condición
  expect(screen.getByText("R-0001")).toBeInTheDocument();
  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.getByText("R-0004")).toBeInTheDocument();
  expect(screen.queryByText("R-0003")).not.toBeInTheDocument();

  // Y ahora solo los de crédito de ese cliente
  await user.selectOptions(screen.getByLabelText("Filtrar por condición"), "Crédito");
  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.getByText("R-0004")).toBeInTheDocument();
  expect(screen.queryByText("R-0001")).not.toBeInTheDocument();

  // Y de esos, solo los activos
  await user.selectOptions(screen.getByLabelText("Filtrar por estado"), "Activos");
  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.queryByText("R-0004")).not.toBeInTheDocument();
});

it("al filtrar por condición o estado vuelve a la primera página", async () => {
  // 23 recibos; los pares son a crédito (11)
  mockLista(
    Array.from({ length: 23 }, (_, index) =>
      reciboCon(index + 1, 1, (index + 1) % 2 === 0 ? "credito" : "contado"),
    ),
  );
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0023");
  await user.click(screen.getByRole("button", { name: /página siguiente/i }));
  await screen.findByText("Mostrando 11–20 de 23");
  await user.selectOptions(screen.getByLabelText("Filtrar por condición"), "Crédito");

  expect(await screen.findByText("Mostrando 1–10 de 11")).toBeInTheDocument();
});

it("Limpiar filtros también restablece la condición y el estado", async () => {
  mockLista([reciboCon(1, 1, "contado"), reciboCon(2, 1, "credito", "anulado")]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0001");
  await user.selectOptions(screen.getByLabelText("Filtrar por condición"), "Crédito");
  await user.selectOptions(screen.getByLabelText("Filtrar por estado"), "Activos");
  expect(screen.getByText("Ningún recibo coincide con el filtro.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));

  expect(screen.getByText("R-0001")).toBeInTheDocument();
  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.getByLabelText("Filtrar por condición")).toHaveValue("todas");
  expect(screen.getByLabelText("Filtrar por estado")).toHaveValue("todos");
});

it("muestra el nombre del cliente de un recibo aunque ya no esté en la lista de clientes", async () => {
  // Un cliente eliminado no sale de GET /third-parties, pero su recibo conserva el nombre.
  server.use(
    thirdPartiesHandler([]),
    http.get(RECEIPTS_URL, () =>
      HttpResponse.json([{ ...RECIBO, cliente_nombre: "Cliente Eliminado" }]),
    ),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0001/ });
  expect(row).toHaveTextContent("Cliente Eliminado");
});

// --- Precio de la línea (historia 4e) ---

it("al agregar un producto o una ficha, su línea muestra el precio de venta en un campo que se puede cambiar", async () => {
  mockBase([sheetsHandler([FICHA])]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await chooseItem(user, dialog, "Producto", "Pan");
  await user.type(within(dialog).getByLabelText("Cantidad"), "2");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await chooseItem(user, dialog, "Producto", "Corte completo (ficha F-0001)");
  await user.type(within(dialog).getByLabelText("Cantidad"), "1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));

  // Empiezan con el precio de venta de cada uno (PRODUCTO y FICHA)
  const precioPan = within(dialog).getByLabelText("Precio de Pan");
  expect(precioPan).toHaveValue("5000.00");
  expect(within(dialog).getByLabelText("Precio de Corte completo")).toHaveValue("25000.00");

  await user.clear(precioPan);
  await user.type(precioPan, "4500");
  expect(within(dialog).getByLabelText("Precio de Pan")).toHaveValue("4500");
});

it("al crear el recibo se envía el precio cambiado de cada línea", async () => {
  let body: Record<string, unknown> = {};
  mockBase([
    sheetsHandler([FICHA]),
    http.post(RECEIPTS_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(RECIBO, { status: 201 });
    }),
  ]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await chooseItem(user, dialog, "Producto", "Pan");
  await user.type(within(dialog).getByLabelText("Cantidad"), "2");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await chooseItem(user, dialog, "Producto", "Corte completo (ficha F-0001)");
  await user.type(within(dialog).getByLabelText("Cantidad"), "1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
  await user.clear(within(dialog).getByLabelText("Precio de Pan"));
  await user.type(within(dialog).getByLabelText("Precio de Pan"), "4000");
  await user.clear(within(dialog).getByLabelText("Precio de Corte completo"));
  await user.type(within(dialog).getByLabelText("Precio de Corte completo"), "0");
  await user.selectOptions(within(dialog).getByLabelText(/condición/i), "contado");
  await user.click(within(dialog).getByRole("button", { name: "Crear Recibo" }));

  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Crear Recibo" })).not.toBeInTheDocument());
  expect(body.lineas).toEqual([{ item_id: 1, cantidad: "2", unidad: "und", precio_unitario: "4000" }]);
  expect(body.lineas_fichas).toEqual([
    { ficha_tecnica_id: 1, cantidad: "1", precio_unitario: "0" },
  ]);
});

it("al escanear un producto que ya está en el carrito, suma 1 y conserva el precio cambiado", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("combobox", { name: "Producto" });
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");
  await user.clear(within(dialog).getByLabelText("Precio de Pan"));
  await user.type(within(dialog).getByLabelText("Precio de Pan"), "4500");
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");

  const fila = within(dialog).getByRole("cell", { name: "Pan" }).closest("tr");
  expect(within(fila as HTMLElement).getByRole("cell", { name: "2 und" })).toBeInTheDocument();
  expect(within(dialog).getByLabelText("Precio de Pan")).toHaveValue("4500");
});

it("con un precio vacío o negativo no se puede crear el recibo y dice qué línea tiene el precio mal", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await user.selectOptions(within(dialog).getByLabelText(/condición/i), "contado");
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");
  const crear = within(dialog).getByRole("button", { name: "Crear Recibo" });
  const precio = within(dialog).getByLabelText("Precio de Pan");

  await user.clear(precio);
  expect(within(dialog).getByText("Falta: poner un precio válido a Pan.")).toBeInTheDocument();
  expect(crear).toBeDisabled();

  await user.type(precio, "-1");
  expect(within(dialog).getByText("Falta: poner un precio válido a Pan.")).toBeInTheDocument();
  expect(crear).toBeDisabled();

  // El 0 sí vale: ya no falta nada
  await user.clear(precio);
  await user.type(precio, "0");
  expect(within(dialog).queryByText(/^Falta:/)).not.toBeInTheDocument();
  expect(crear).toBeEnabled();
});

it("el campo de precio de la línea indica que está en pesos colombianos (COP)", async () => {
  mockBase();
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("combobox", { name: "Producto" });
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");

  const celda = within(dialog).getByLabelText("Precio de Pan").closest("td");
  expect(within(celda as HTMLElement).getByText("COP")).toBeInTheDocument();
});

// --- Costo y margen en el recibo (historia 4j) ---

// Abre «Crear Recibo» y devuelve la ventana, ya con los productos cargados
async function openCreateDialog(user: ReturnType<typeof userEvent.setup>) {
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByRole("combobox", { name: "Producto" });
  return dialog;
}

async function addLine(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  producto: string,
  cantidad: string,
) {
  await chooseItem(user, dialog, "Producto", producto);
  await user.type(within(dialog).getByLabelText("Cantidad"), cantidad);
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));
}

async function changePrice(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  nombre: string,
  precio: string,
) {
  const campo = within(dialog).getByLabelText(`Precio de ${nombre}`);
  await user.clear(campo);
  await user.type(campo, precio);
}

// Camisa: cuesta $32.600, se vende en $50.000 y lleva IVA del 19 %
const CAMISA = {
  ...PRODUCTO,
  id: 2,
  codigo: "P-0002",
  nombre: "Camisa",
  costo: "32600.00",
  costo_unidad: "32600.0000",
  costo_unidad_venta: "32600.0000",
  precio_venta: "50000.00",
  impuesto_id: 2,
};

it("cada línea del carrito muestra su costo unitario, su costo total y su margen, y se recalculan al cambiar la cantidad o el precio", async () => {
  mockBase([sheetsHandler([FICHA])]);
  const user = userEvent.setup();
  const dialog = await openCreateDialog(user);

  await addLine(user, dialog, "Pan", "2");
  await addLine(user, dialog, "Corte completo (ficha F-0001)", "1");

  // Pan: cuesta $2.000; 2 cuestan $4.000; (5.000 - 2.000) / 5.000 = 60 %
  expect(within(dialog).getByLabelText("Costo unitario de Pan")).toHaveTextContent("2000.0000");
  expect(within(dialog).getByLabelText("Costo total de Pan")).toHaveTextContent("4000.00");
  expect(within(dialog).getByLabelText("Margen de Pan")).toHaveTextContent("60.00 %");
  // La ficha: cuesta $9.000 y se vende en $25.000: 64 %
  expect(within(dialog).getByLabelText("Costo unitario de Corte completo")).toHaveTextContent(
    "9000.00",
  );
  expect(within(dialog).getByLabelText("Margen de Corte completo")).toHaveTextContent("64.00 %");

  // A $4.000: (4.000 - 2.000) / 4.000 = 50 %
  await changePrice(user, dialog, "Pan", "4000");
  expect(within(dialog).getByLabelText("Margen de Pan")).toHaveTextContent("50.00 %");

  // Escanear otro pan: 3 panes cuestan $6.000
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");
  expect(within(dialog).getByLabelText("Costo total de Pan")).toHaveTextContent("6000.00");
});

it("debajo del carrito se ven el subtotal, los impuestos, el total, el costo total y el margen total", async () => {
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO, CAMISA]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();
  const dialog = await openCreateDialog(user);

  await addLine(user, dialog, "Camisa", "1");
  await addLine(user, dialog, "Pan", "1");

  // Subtotal 50.000 + 5.000 = 55.000; IVA solo de la camisa: 9.500; costo 32.600 + 2.000 = 34.600;
  // margen (55.000 - 34.600) / 55.000 = 37,09 %
  expect(within(dialog).getByText("Subtotal: 55000.00")).toBeInTheDocument();
  expect(within(dialog).getByText("Impuestos: 9500.00")).toBeInTheDocument();
  expect(within(dialog).getByText("Total: 64500.00")).toBeInTheDocument();
  expect(within(dialog).getByText("Costo total: 34600.00")).toBeInTheDocument();
  expect(within(dialog).getByText("Margen total: 37.09 %")).toBeInTheDocument();

  // La camisa a $40.000: subtotal 45.000; IVA 7.600; total 52.600; (45.000 - 34.600) / 45.000
  await changePrice(user, dialog, "Camisa", "40000");
  expect(within(dialog).getByText("Subtotal: 45000.00")).toBeInTheDocument();
  expect(within(dialog).getByText("Impuestos: 7600.00")).toBeInTheDocument();
  expect(within(dialog).getByText("Total: 52600.00")).toBeInTheDocument();
  expect(within(dialog).getByText("Margen total: 23.11 %")).toBeInTheDocument();
});

it("con precio 0 el margen de la línea queda vacío", async () => {
  mockBase();
  const user = userEvent.setup();
  const dialog = await openCreateDialog(user);

  await addLine(user, dialog, "Pan", "1");
  await changePrice(user, dialog, "Pan", "0");

  expect(within(dialog).getByLabelText("Margen de Pan")).toBeEmptyDOMElement();
  expect(within(dialog).getByText("Margen total:")).toBeInTheDocument();
  // El costo sí se ve: regalarlo también cuesta
  expect(within(dialog).getByLabelText("Costo total de Pan")).toHaveTextContent("2000.00");
});

it("el carrito usa el costo de la ficha con 4 decimales, como lo copia el recibo", async () => {
  // Cuesta $10,0049: redondeado a $10,00 parecería que venderla en $10 no es pérdida
  const ficha = { ...FICHA, costo: "10.00", costo_unidad: "10.0049" };
  mockBase([sheetsHandler([ficha])]);
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Crear Recibo" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Código"), "F-0001{Enter}");
  await changePrice(user, dialog, "Corte completo", "10");

  const fila = within(dialog).getByRole("cell", { name: "Corte completo" }).closest("tr") as HTMLElement;
  expect(within(fila).getByText("Vendes a pérdida")).toBeInTheDocument();
});

it("una línea con el precio por debajo del costo dice «Vendes a pérdida» y el recibo se puede crear igual", async () => {
  let creado = false;
  mockBase([
    http.post(RECEIPTS_URL, () => {
      creado = true;
      return HttpResponse.json(RECIBO, { status: 201 });
    }),
  ]);
  const user = userEvent.setup();
  const dialog = await openCreateDialog(user);
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await user.selectOptions(within(dialog).getByLabelText(/condición/i), "contado");
  await addLine(user, dialog, "Pan", "1");
  const fila = within(dialog).getByRole("cell", { name: "Pan" }).closest("tr") as HTMLElement;

  // Al costo ($2.000) no es pérdida: el margen es 0
  await changePrice(user, dialog, "Pan", "2000");
  expect(within(fila).queryByText("Vendes a pérdida")).not.toBeInTheDocument();

  await changePrice(user, dialog, "Pan", "1500");
  expect(within(fila).getByText("Vendes a pérdida")).toBeInTheDocument();

  await user.click(within(dialog).getByRole("button", { name: "Crear Recibo" }));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: "Crear Recibo" })).not.toBeInTheDocument());
  expect(creado).toBe(true);
});

it("el detalle del recibo muestra el costo y el margen de cada línea y del total", async () => {
  const conFicha = {
    ...RECIBO,
    subtotal: "10000.00",
    costo_total: "13000.00",
    margen: "-30.00",
    lineas_fichas: [
      {
        id: 1,
        ficha_tecnica_id: 1,
        descripcion: "Corte completo",
        cantidad: "1.0000",
        precio_unitario: "0.00",
        costo_unitario: "9000.0000",
        costo_total: "9000.00",
        margen: null,
        impuesto_porcentaje: "0.00",
        total_linea: "0.00",
      },
    ],
  };
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([conFicha])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const dialog = await screen.findByRole("dialog");

  // Lo que dice el recibo guardado, no el costo actual del producto o la ficha
  expect(within(dialog).getByLabelText("Costo unitario de Pan")).toHaveTextContent("2000.0000");
  expect(within(dialog).getByLabelText("Costo total de Pan")).toHaveTextContent("4000.00");
  expect(within(dialog).getByLabelText("Margen de Pan")).toHaveTextContent("60.00 %");
  expect(within(dialog).getByLabelText("Costo unitario de Corte completo")).toHaveTextContent(
    "9000.0000",
  );
  expect(within(dialog).getByLabelText("Margen de Corte completo")).toBeEmptyDOMElement();
  expect(within(dialog).getByText("Costo total: 13000.00")).toBeInTheDocument();
  expect(within(dialog).getByText("Margen total: -30.00 %")).toBeInTheDocument();
});

it("el detalle del recibo muestra la cantidad sin ceros de sobra", async () => {
  const conDecimales = {
    ...RECIBO,
    lineas: [
      RECIBO.lineas[0],
      { ...RECIBO.lineas[0], id: 2, descripcion: "Harina", cantidad: "1.2300" },
    ],
  };
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([conDecimales])),
  );
  const user = userEvent.setup();

  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  const dialog = await screen.findByRole("dialog");

  // "2.0000" → "2" y "1.2300" → "1,23"
  const pan = within(dialog).getByRole("cell", { name: "Pan" }).closest("tr") as HTMLElement;
  expect(within(pan).getByRole("cell", { name: "2" })).toBeInTheDocument();
  const harina = within(dialog).getByRole("cell", { name: "Harina" }).closest("tr") as HTMLElement;
  expect(within(harina).getByRole("cell", { name: "1,23" })).toBeInTheDocument();
});

// --- PDF del recibo al crearlo (historia 4f) ---

// Crea un recibo de contado con 2 Pan para Cliente Uno; el servidor responde `creado`.
async function createReceipt(
  user: ReturnType<typeof userEvent.setup>,
  creado: Record<string, unknown> = RECIBO,
) {
  // Después de crearlo, la lista lo trae, como haría el servidor
  let recibos: unknown[] = [];
  mockBase();
  // Va aparte: dentro de mockBase ganaría su GET de lista vacía
  server.use(
    http.get(RECEIPTS_URL, () => HttpResponse.json(recibos)),
    http.post(RECEIPTS_URL, () => {
      recibos = [creado];
      return HttpResponse.json(creado, { status: 201 });
    }),
  );
  const dialog = await openCreateDialog(user);
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await addLine(user, dialog, "Pan", "2");
  await user.selectOptions(within(dialog).getByLabelText(/condición/i), "contado");
  await user.click(within(dialog).getByRole("button", { name: "Crear Recibo" }));
}

it("al crear un recibo pregunta si quiero imprimirlo, con «Imprimir» y «No imprimir»", async () => {
  const user = userEvent.setup();

  await createReceipt(user);

  const pregunta = await screen.findByRole("dialog", { name: "¿Imprimir el recibo R-0001?" });
  expect(within(pregunta).getByRole("button", { name: "Imprimir" })).toBeInTheDocument();
  expect(within(pregunta).getByRole("button", { name: "No imprimir" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Crear Recibo" })).not.toBeInTheDocument();
});

it("«No imprimir» cierra la pregunta y el recibo queda en la lista", async () => {
  const user = userEvent.setup();

  await createReceipt(user);
  const pregunta = await screen.findByRole("dialog", { name: "¿Imprimir el recibo R-0001?" });
  await user.click(within(pregunta).getByRole("button", { name: "No imprimir" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByRole("cell", { name: "R-0001" })).toBeInTheDocument();
});

it("«Imprimir» abre la ventana de impresión del navegador y cierra la pregunta", async () => {
  // jsdom no imprime: se reemplaza window.print (API del navegador) solo para ver que se llama
  const imprimir = vi.spyOn(window, "print").mockImplementation(() => {});
  const user = userEvent.setup();

  await createReceipt(user);
  const pregunta = await screen.findByRole("dialog", { name: "¿Imprimir el recibo R-0001?" });
  await user.click(within(pregunta).getByRole("button", { name: "Imprimir" }));

  expect(imprimir).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  imprimir.mockRestore();
});

it("Esc cierra la pregunta de imprimir, como «No imprimir»", async () => {
  const user = userEvent.setup();

  await createReceipt(user);
  await screen.findByRole("dialog", { name: "¿Imprimir el recibo R-0001?" });
  await user.keyboard("{Escape}");

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("mientras cargan los datos de la empresa, «Imprimir» no se puede pulsar", async () => {
  // La empresa nunca termina de cargar: la hoja saldría sin nombre, NIT ni logo
  server.use(http.get(COMPANY_URL, () => new Promise<never>(() => {})));
  const user = userEvent.setup();

  await createReceipt(user);
  const pregunta = await screen.findByRole("dialog", { name: "¿Imprimir el recibo R-0001?" });

  expect(within(pregunta).getByRole("button", { name: "Imprimir" })).toBeDisabled();
});

// La hoja no se ve en pantalla y la pregunta deja oculto lo de afuera: se busca con hidden
async function findPrintSheet() {
  await screen.findByRole("dialog", { name: "¿Imprimir el recibo R-0001?" });
  return screen.findByRole("region", { name: "Recibo R-0001 para imprimir", hidden: true });
}

it("la hoja para imprimir muestra los datos de la empresa y el número, la fecha y la condición del recibo", async () => {
  const user = userEvent.setup();

  await createReceipt(user);
  const hoja = await findPrintSheet();

  expect(within(hoja).getByText("Panadería La Espiga")).toBeInTheDocument();
  expect(within(hoja).getByText("NIT: 9001234567")).toBeInTheDocument();
  expect(within(hoja).getByText("Carrera 10 # 20-30")).toBeInTheDocument();
  expect(within(hoja).getByText("Teléfono: 6011234567")).toBeInTheDocument();
  expect(within(hoja).getByText("Correo: ventas@espiga.com")).toBeInTheDocument();
  expect(within(hoja).getByText("Recibo R-0001")).toBeInTheDocument();
  expect(within(hoja).getByText("Fecha: 2026-11-11")).toBeInTheDocument();
  expect(within(hoja).getByText("Condición: Contado")).toBeInTheDocument();
});

it("la hoja de un recibo a crédito muestra su fecha de vencimiento", async () => {
  const user = userEvent.setup();

  await createReceipt(user, { ...RECIBO, condicion: "credito", fecha_vencimiento: "2026-12-01" });
  const hoja = await findPrintSheet();

  expect(within(hoja).getByText("Condición: Crédito")).toBeInTheDocument();
  expect(within(hoja).getByText("Vence: 2026-12-01")).toBeInTheDocument();
});

it("la hoja de un recibo de contado no muestra vencimiento", async () => {
  const user = userEvent.setup();

  await createReceipt(user);
  const hoja = await findPrintSheet();

  expect(within(hoja).queryByText(/Vence/)).not.toBeInTheDocument();
});

it("la hoja muestra el nombre, documento, correo, teléfono y dirección del cliente", async () => {
  const user = userEvent.setup();

  await createReceipt(user);
  const hoja = await findPrintSheet();

  expect(within(hoja).getByText("Cliente: Cliente Uno")).toBeInTheDocument();
  expect(within(hoja).getByText("Documento: 900123456")).toBeInTheDocument();
  expect(within(hoja).getByText("Correo: uno@correo.com")).toBeInTheDocument();
  expect(within(hoja).getByText("Teléfono: 3001234567")).toBeInTheDocument();
  expect(within(hoja).getByText("Dirección: Calle 1 # 2-3")).toBeInTheDocument();
});

// Pan: 2 × 5.000 sin impuesto. Corte completo (ficha): 1 × 25.000 con IVA del 19 % (4.750).
const RECIBO_COMPLETO = {
  ...RECIBO,
  subtotal: "35000.00",
  impuestos_total: "4750.00",
  total: "39750.00",
  costo_total: "13000.00",
  margen: "62.86",
  notas: "Entregar el viernes",
  lineas_fichas: [
    {
      id: 1,
      ficha_tecnica_id: 1,
      descripcion: "Corte completo",
      cantidad: "1.0000",
      precio_unitario: "25000.00",
      costo_unitario: "9000.0000",
      costo_total: "9000.00",
      margen: "64.00",
      impuesto_porcentaje: "19.00",
      total_linea: "25000.00",
    },
  ],
};

it("la hoja muestra cada línea con descripción, cantidad, precio, impuesto y total, y el subtotal, los impuestos, el total y las notas", async () => {
  const user = userEvent.setup();

  await createReceipt(user, RECIBO_COMPLETO);
  const hoja = await findPrintSheet();

  const filas = within(hoja).getAllByRole("row", { hidden: true });
  const celdas = (fila: HTMLElement) =>
    within(fila).getAllByRole("cell", { hidden: true }).map((celda) => celda.textContent);
  expect(within(filas[0]).getAllByRole("columnheader", { hidden: true }).map((c) => c.textContent)).toEqual(
    ["Descripción", "Cantidad", "Precio", "Impuesto", "Total"],
  );
  expect(celdas(filas[1])).toEqual(["Pan", "2", "5.000 COP", "0 %", "10.000 COP"]);
  expect(celdas(filas[2])).toEqual(["Corte completo", "1", "25.000 COP", "19 %", "25.000 COP"]);
  expect(within(hoja).getByText("Subtotal: 35.000 COP")).toBeInTheDocument();
  expect(within(hoja).getByText("Impuestos: 4.750 COP")).toBeInTheDocument();
  expect(within(hoja).getByText("Total: 39.750 COP")).toBeInTheDocument();
  expect(within(hoja).getByText("Notas: Entregar el viernes")).toBeInTheDocument();
});

it("la hoja no muestra el costo ni el margen, ni de las líneas ni del recibo", async () => {
  const user = userEvent.setup();

  await createReceipt(user, RECIBO_COMPLETO);
  const hoja = await findPrintSheet();

  expect(within(hoja).queryByText(/costo/i)).not.toBeInTheDocument();
  expect(within(hoja).queryByText(/margen/i)).not.toBeInTheDocument();
  // Ni los valores sueltos: costo total 13.000, costos de línea 4.000 y 9.000, márgenes 62,86 y 64
  for (const valor of [/13\.000/, /4\.000/, /9\.000/, /62[.,]86/, /\b64\b/]) {
    expect(within(hoja).queryByText(valor)).not.toBeInTheDocument();
  }
});

it("la hoja para imprimir muestra el logo de la empresa cuando tiene logo", async () => {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ ...SESION, logo_version: "empresas/1/logo-abc.png" })),
  );
  const user = userEvent.setup();

  await createReceipt(user);
  const hoja = await findPrintSheet();

  const logo = await within(hoja).findByRole("img", { name: "Logo de la empresa", hidden: true });
  expect(logo).toHaveAttribute("src", "/api/v1/company/logo?v=empresas%2F1%2Flogo-abc.png");
});

it("la hoja para imprimir no muestra ninguna imagen cuando la empresa no tiene logo", async () => {
  // El beforeEach ya responde /auth/me con logo_version: ""
  const user = userEvent.setup();

  await createReceipt(user);
  const hoja = await findPrintSheet();

  expect(within(hoja).getByText("Panadería La Espiga")).toBeInTheDocument();
  expect(within(hoja).queryByRole("img", { hidden: true })).not.toBeInTheDocument();
});

it("si el logo no carga, la hoja sale sin logo y no con una imagen rota", async () => {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ ...SESION, logo_version: "empresas/1/logo-abc.png" })),
  );
  const user = userEvent.setup();

  await createReceipt(user);
  const hoja = await findPrintSheet();
  // jsdom no descarga imagenes: el evento "error" es lo que el navegador dispara cuando falla.
  fireEvent.error(await within(hoja).findByRole("img", { name: "Logo de la empresa", hidden: true }));

  expect(within(hoja).queryByRole("img", { hidden: true })).not.toBeInTheDocument();
  expect(within(hoja).getByText("Panadería La Espiga")).toBeInTheDocument();
});

// --- Imprimir desde el detalle (historia 4k) ---

// Abre el detalle del único recibo de la lista; los clientes que trae la lista los decide el test
async function openDetail(
  user: ReturnType<typeof userEvent.setup>,
  recibo: Record<string, unknown> = RECIBO,
  clientes: (typeof CLIENTE)[] = [CLIENTE],
) {
  server.use(
    thirdPartiesHandler(clientes),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([recibo])),
  );
  renderPage();
  await user.click(await screen.findByRole("button", { name: "Ver" }));
  return screen.findByRole("dialog", { name: "Recibo R-0001" });
}

it("el detalle del recibo tiene «Imprimir», que abre la ventana de impresión y deja el detalle abierto", async () => {
  const imprimir = vi.spyOn(window, "print").mockImplementation(() => {});
  const user = userEvent.setup();

  const detalle = await openDetail(user);
  await user.click(within(detalle).getByRole("button", { name: "Imprimir" }));

  expect(imprimir).toHaveBeenCalledOnce();
  expect(screen.getByRole("dialog", { name: "Recibo R-0001" })).toBeInTheDocument();
  imprimir.mockRestore();
});

it("desde el detalle, la hoja para imprimir trae los datos de la empresa, del cliente y los totales del recibo", async () => {
  const user = userEvent.setup();

  await openDetail(user);
  const hoja = await screen.findByRole("region", { name: "Recibo R-0001 para imprimir", hidden: true });

  expect(await within(hoja).findByText("Panadería La Espiga")).toBeInTheDocument();
  expect(within(hoja).getByText("Cliente: Cliente Uno")).toBeInTheDocument();
  expect(within(hoja).getByText("Documento: 900123456")).toBeInTheDocument();
  expect(within(hoja).getByText("Total: 10.000 COP")).toBeInTheDocument();
});

it("la hoja toma los datos del cliente del recibo aunque el cliente ya no esté en la lista", async () => {
  const user = userEvent.setup();

  // Un cliente eliminado no sale de GET /third-parties: la lista llega vacía
  await openDetail(user, RECIBO, []);
  const hoja = await screen.findByRole("region", { name: "Recibo R-0001 para imprimir", hidden: true });

  expect(within(hoja).getByText("Cliente: Cliente Uno")).toBeInTheDocument();
  expect(within(hoja).getByText("Documento: 900123456")).toBeInTheDocument();
  expect(within(hoja).getByText("Correo: uno@correo.com")).toBeInTheDocument();
  expect(within(hoja).getByText("Teléfono: 3001234567")).toBeInTheDocument();
  expect(within(hoja).getByText("Dirección: Calle 1 # 2-3")).toBeInTheDocument();
});

it("la hoja de un recibo cancelado dice «Cancelado»", async () => {
  const user = userEvent.setup();

  await openDetail(user, { ...RECIBO, estado: "anulado" });
  const hoja = await screen.findByRole("region", { name: "Recibo R-0001 para imprimir", hidden: true });

  expect(within(hoja).getByText("Cancelado")).toBeInTheDocument();
});

it("la hoja de un recibo activo no dice «Cancelado»", async () => {
  const user = userEvent.setup();

  await openDetail(user);
  const hoja = await screen.findByRole("region", { name: "Recibo R-0001 para imprimir", hidden: true });

  expect(within(hoja).queryByText(/Cancelado/i)).not.toBeInTheDocument();
});

// ---------- Resumen de pago (historia 5c) ----------

it("la tabla de Recibos no ofrece Resumen de pago", async () => {
  // El resumen de pago es solo de Cuentas por cobrar
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([RECIBO])),
  );

  renderPage();

  const row = await screen.findByRole("row", { name: /R-0001/ });
  expect(within(row).getByRole("button", { name: "Ver" })).toBeInTheDocument();
  expect(within(row).queryByRole("button", { name: "Resumen de pago" })).not.toBeInTheDocument();
});

// --- Vender en la unidad de venta (historia 3y) ---

// Jabón por botella de 240 ml: cuesta $25.000 la botella y se vende a $50.000; hay 12 botellas
const JABON = {
  ...PRODUCTO,
  id: 40,
  codigo: "P0040",
  nombre: "Jabón líquido",
  unidad: "ml",
  contenido: "240.0000",
  presentacion: "botella",
  costo: "25000.00",
  costo_unidad: "104.1667",
  unidad_venta: "presentacion",
  costo_unidad_venta: "25000.0000",
  precio_venta: "50000.00",
  existencias: "2880.0000", existencias_compra: "2880.0000", existencias_venta: "2880.0000",
};

it("escanear el jabón agrega 1 botella a su precio, con el costo de una botella y su margen", async () => {
  mockBase();
  // Un server.use posterior tiene prioridad sobre el producto de mockBase
  server.use(itemsHandler([JABON]));
  const user = userEvent.setup();
  const dialog = await openCreateDialog(user);

  await user.type(within(dialog).getByLabelText("Código"), "P0040{Enter}");

  const fila = within(dialog).getByRole("cell", { name: "Jabón líquido" }).closest("tr");
  expect(within(fila as HTMLElement).getByRole("cell", { name: "1 botella" })).toBeInTheDocument();
  expect(within(dialog).getByLabelText("Precio de Jabón líquido")).toHaveValue("50000.00");
  expect(within(dialog).getByLabelText("Costo unitario de Jabón líquido")).toHaveTextContent("25000.0000");
  expect(within(dialog).getByLabelText("Margen de Jabón líquido")).toHaveTextContent("50.00 %");
});

it("la línea de producto se envía con su unidad de venta", async () => {
  let body: Record<string, unknown> = {};
  mockBase([
    http.post(RECEIPTS_URL, async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json(RECIBO, { status: 201 });
    }),
  ]);
  server.use(itemsHandler([JABON]));
  const user = userEvent.setup();
  const dialog = await openCreateDialog(user);

  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await user.type(within(dialog).getByLabelText("Código"), "P0040{Enter}");
  await user.type(within(dialog).getByLabelText("Código"), "P0040{Enter}");
  await user.selectOptions(within(dialog).getByLabelText(/condición/i), "contado");
  await user.click(within(dialog).getByRole("button", { name: "Crear Recibo" }));

  await waitFor(() =>
    expect(body.lineas).toEqual([
      { item_id: 40, cantidad: "2", unidad: "presentacion", precio_unitario: "50000.00" },
    ]),
  );
});

// Tela por rollo de 27 m que se vende por metro
const TELA = {
  ...PRODUCTO,
  id: 41,
  codigo: "P0041",
  nombre: "Tela Polo Chambray",
  unidad: "m",
  contenido: "27.0000",
  presentacion: "rollo",
  unidad_venta: "m",
  precio_venta: "25000.00",
};

it("al lado de Cantidad dice en qué se vende el producto elegido, para saber qué número escribir", async () => {
  mockBase();
  server.use(itemsHandler([JABON, TELA]));
  const user = userEvent.setup();
  const dialog = await openCreateDialog(user);
  const cantidad = within(dialog).getByLabelText("Cantidad");

  await chooseItem(user, dialog, "Producto", "Tela Polo Chambray");
  expect(within(cantidad.parentElement as HTMLElement).getByText("m")).toBeInTheDocument();

  await chooseItem(user, dialog, "Producto", "Jabón líquido");
  expect(within(cantidad.parentElement as HTMLElement).getByText("botellas")).toBeInTheDocument();
});

// ---------- el cliente se busca escribiendo (historia 2r) ----------

// El backend simulado: guarda lo que pide el selector y responde los clientes que se le pasan,
// con el total que se le diga (por defecto, cuantos son).
function clientesBackend(clientes: unknown[], total = clientes.length) {
  const peticiones: URLSearchParams[] = [];
  server.use(
    http.get(THIRD_PARTIES_URL, ({ request }) => {
      const params = new URL(request.url).searchParams;
      peticiones.push(params);
      return HttpResponse.json({ items: clientes, total });
    }),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  return peticiones;
}

it("al escribir en Cliente muestra las coincidencias del backend y deja elegir una", async () => {
  const peticiones = clientesBackend([CLIENTE]);
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await typeInThirdParty(user, dialog, "Cliente", "Cliente Uno");
  // Se elige cuando ya salio la busqueda completa: sale al dejar de escribir
  await waitFor(() =>
    expect(peticiones.some((params) => params.get("search") === "Cliente Uno")).toBe(true),
  );
  await clickThirdPartyOption(user, "Cliente Uno");

  expect(within(dialog).getByText(/900123456/)).toBeInTheDocument();
  // La peticion de lo que se escribio. No es la ultima: al elegir, el selector vuelve a buscar
  // sin texto, para que al reabrir la lista se vean los demas (code review de la 2r).
  const ultima = peticiones.find((params) => params.get("search") === "Cliente Uno");
  expect(ultima?.get("tipo")).toBe("cliente");
  expect(ultima?.get("search")).toBe("Cliente Uno");
  // El recibo ofrece clientes activos e inactivos: no filtra por activo
  expect(ultima?.has("activo")).toBe(false);
});

it("con mas de 10 coincidencias avisa que escriba mas", async () => {
  const diez = Array.from({ length: 10 }, (_, index) => ({
    ...CLIENTE,
    id: index + 1,
    nombre: `Cliente ${index + 1}`,
  }));
  clientesBackend(diez, 12);
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await user.click(within(dialog).getByRole("combobox", { name: "Cliente" }));

  expect(
    await screen.findByText("Hay más coincidencias: escribe más para ver otras"),
  ).toBeInTheDocument();
});

it("buscar por documento elige un cliente que no estaba entre los primeros 10", async () => {
  const peticiones = clientesBackend([CLIENTE]);
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await user.type(within(dialog).getByLabelText("Buscar por documento"), "900123456");
  await user.click(within(dialog).getByRole("button", { name: "Buscar" }));

  expect(await within(dialog).findByText(/uno@correo\.com/)).toBeInTheDocument();
  // Al elegirlo, el selector tambien pide su nombre: se busca la peticion del documento.
  const porDocumento = peticiones.find((params) => params.has("documento"));
  expect(porDocumento?.get("documento")).toBe("900123456");
  expect(porDocumento?.get("tipo")).toBe("cliente");
});

// ---------- el filtro por cliente busca escribiendo (historia 2s) ----------

it("la × de Filtrar por cliente quita solo ese filtro", async () => {
  mockLista([
    reciboCon(1, 1, "contado"),
    reciboCon(2, 2, "credito"),
    reciboCon(3, 1, "credito"),
  ]);
  const user = userEvent.setup();

  renderPage();
  await screen.findByText("R-0001");
  await user.selectOptions(screen.getByLabelText("Filtrar por condición"), "Crédito");
  await chooseThirdParty(user, document.body, "Filtrar por cliente", "Cliente Uno");
  expect(screen.queryByText("R-0002")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Quitar el filtro por cliente" }));

  // Vuelven los de todos los clientes, pero solo los de crédito: la condición sigue puesta
  expect(screen.getByText("R-0002")).toBeInTheDocument();
  expect(screen.getByText("R-0003")).toBeInTheDocument();
  expect(screen.queryByText("R-0001")).not.toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Filtrar por cliente" })).toHaveValue("");
  expect(screen.getByLabelText("Filtrar por condición")).toHaveValue("credito");
});

// ---------- arreglos del code review de 2q, 2r y 2s ----------

// El backend simulado de clientes, con una respuesta propia para la busqueda por documento.
function clientesConDocumento(porDocumento: () => Response) {
  const peticiones: URLSearchParams[] = [];
  server.use(
    http.get(THIRD_PARTIES_URL, ({ request }) => {
      const params = new URL(request.url).searchParams;
      peticiones.push(params);
      if (params.has("documento")) {
        return porDocumento();
      }
      return HttpResponse.json({ items: [CLIENTE], total: 1 });
    }),
    itemsHandler([PRODUCTO]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  return peticiones;
}

it("si falla la busqueda por documento, avisa que no se pudo buscar", async () => {
  clientesConDocumento(() => new HttpResponse(null, { status: 500 }));
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await user.type(within(dialog).getByLabelText("Buscar por documento"), "123");
  await user.click(within(dialog).getByRole("button", { name: "Buscar" }));

  expect(
    await within(dialog).findByText("No pudimos buscar el documento. Intenta de nuevo."),
  ).toBeInTheDocument();
});

it("buscar otra vez un documento que no existia vuelve a preguntarle al backend", async () => {
  const peticiones = clientesConDocumento(() => HttpResponse.json({ items: [], total: 0 }));
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await user.type(within(dialog).getByLabelText("Buscar por documento"), "123");
  await user.click(within(dialog).getByRole("button", { name: "Buscar" }));
  await within(dialog).findByText(/no hay un cliente con el documento 123/i);
  await user.click(within(dialog).getByRole("button", { name: "Buscar" }));

  // Otro usuario pudo crearlo entre una busqueda y otra: no se responde de memoria
  await waitFor(() =>
    expect(peticiones.filter((params) => params.has("documento"))).toHaveLength(2),
  );
});

it("si salgo del campo Cliente sin elegir, vuelve a mostrar el cliente elegido", async () => {
  mockBase();
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  const campo = within(dialog).getByRole("combobox", { name: "Cliente" });
  await user.clear(campo);
  await user.type(campo, "P");
  await user.click(within(dialog).getByLabelText("Buscar por documento"));

  // Lo que se ve es lo que se va a guardar
  expect(campo).toHaveValue("Cliente Uno");
});

it("al reabrir Cliente con uno elegido, la lista muestra a los demas", async () => {
  mockBase();
  server.use(thirdPartiesHandler([CLIENTE, { ...CLIENTE, id: 2, nombre: "Cliente Dos" }]));
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await chooseThirdParty(user, dialog, "Cliente", "Cliente Uno");
  await user.click(within(dialog).getByRole("combobox", { name: "Cliente" }));

  expect(
    await within(screen.getByRole("listbox")).findByRole("option", { name: "Cliente Dos" }),
  ).toBeInTheDocument();
});

it("el campo Cliente es obligatorio", async () => {
  mockBase();
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);

  expect(within(dialog).getByRole("combobox", { name: "Cliente" })).toBeRequired();
});

// ---------- el producto se busca escribiendo (historia 3aa) ----------

// Los catálogos de la ventana, con /items como el backend (busca y pagina) y guardando qué pidió.
function productosBackend(productos: unknown[], fichas: unknown[] = []) {
  const peticiones: URLSearchParams[] = [];
  server.use(
    thirdPartiesHandler([CLIENTE]),
    itemsHandler(productos, (params) => peticiones.push(params)),
    sheetsHandler(fichas),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  return peticiones;
}

it("al escribir en Producto pide al backend los productos activos que se venden, y al elegir se agrega la línea", async () => {
  const peticiones = productosBackend([PRODUCTO]);
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await typeInItem(user, dialog, "Producto", "Pan");
  await waitFor(() =>
    expect(peticiones.some((params) => params.get("search") === "Pan")).toBe(true),
  );
  await clickItemOption(user, "Pan");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "2");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));

  expect(within(dialog).getByRole("cell", { name: "Pan" })).toBeInTheDocument();
  const delSelector = peticiones.find((params) => params.get("search") === "Pan");
  expect(delSelector?.get("pantalla")).toBe("productos");
  expect(delSelector?.get("activo")).toBe("true");
});

it("las fichas que se venden y coinciden salen junto a los productos", async () => {
  productosBackend([PRODUCTO], [FICHA]);
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await chooseItem(user, dialog, "Producto", "Corte completo (ficha F-0001)");
  await user.type(within(dialog).getByLabelText(/cantidad/i), "1");
  await user.click(within(dialog).getByRole("button", { name: "Agregar" }));

  expect(within(dialog).getByRole("cell", { name: "Corte completo" })).toBeInTheDocument();
});

it("con más de 10 productos que coinciden avisa que escriba más", async () => {
  const once = Array.from({ length: 11 }, (_, index) => ({
    ...PRODUCTO,
    id: index + 1,
    nombre: `Pan ${index + 1}`,
  }));
  productosBackend(once);
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await user.click(within(dialog).getByRole("combobox", { name: "Producto" }));

  expect(
    await screen.findByText("Hay más coincidencias: escribe más para ver otras"),
  ).toBeInTheDocument();
});

// ---------- el código se busca en el backend (historia 3ab) ----------

it("escanear un código le pide al backend los productos activos que se venden con ese código", async () => {
  const peticiones = productosBackend([
    { ...PRODUCTO, nombre: "Gaseosa", codigo_fabricante: "7702004003508" },
  ]);
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await user.type(within(dialog).getByLabelText("Código"), "7702004003508{Enter}");

  const fila = (await within(dialog).findByRole("cell", { name: "Gaseosa" })).closest("tr");
  expect(within(fila as HTMLElement).getByRole("cell", { name: "1 und" })).toBeInTheDocument();
  const delCodigo = peticiones.find((params) => params.has("codigo"));
  expect(delCodigo?.get("codigo")).toBe("7702004003508");
  expect(delCodigo?.get("pantalla")).toBe("productos");
  expect(delCodigo?.get("activo")).toBe("true");
});

it("escanear dos veces seguidas el mismo producto, aunque el backend tarde, deja una línea con cantidad 2", async () => {
  // Las dos búsquedas salen antes de que vuelva la primera: ninguna puede leer un carrito viejo
  server.use(
    thirdPartiesHandler([CLIENTE]),
    http.get(ITEMS_URL, async () => {
      await delay(40);
      return HttpResponse.json({ items: [PRODUCTO], total: 1 });
    }),
    sheetsHandler([]),
    http.get(RECEIPTS_URL, () => HttpResponse.json([])),
    http.get(BANKS_URL, () => HttpResponse.json([])),
  );
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");

  await waitFor(() => {
    const fila = within(dialog).getByRole("cell", { name: "Pan" }).closest("tr");
    expect(within(fila as HTMLElement).getByRole("cell", { name: "2 und" })).toBeInTheDocument();
  });
  expect(within(dialog).getAllByRole("cell", { name: "Pan" })).toHaveLength(1);
});

it("si falla la búsqueda del código, avisa que no se pudo buscar", async () => {
  productosBackend([PRODUCTO]);
  server.use(
    http.get(ITEMS_URL, ({ request }) =>
      new URL(request.url).searchParams.has("codigo")
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json({ items: [], total: 0 }),
    ),
  );
  const user = userEvent.setup();

  const dialog = await openCreateDialog(user);
  await user.type(within(dialog).getByLabelText("Código"), "P-0001{Enter}");

  expect(
    await within(dialog).findByText("No pudimos buscar el código. Intenta de nuevo."),
  ).toBeInTheDocument();
  expect(within(dialog).queryByRole("cell", { name: "Pan" })).not.toBeInTheDocument();
});
