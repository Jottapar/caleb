import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { EntryTypesPage } from "./EntryTypesPage";

const URL = "/api/v1/entry-types";

type TestEntryType = { id: number; nombre: string; activo: boolean };

// Una "base" en memoria: el GET devuelve lo que haya, el POST agrega y el DELETE quita.
function serveEntryTypes(tipos: TestEntryType[]) {
  server.use(
    http.get(URL, () => HttpResponse.json(tipos)),
    http.post(URL, async ({ request }) => {
      const { nombre } = (await request.json()) as { nombre: string };
      const nuevo = { id: tipos.length + 1, nombre, activo: true };
      tipos.push(nuevo);
      return HttpResponse.json(nuevo, { status: 201 });
    }),
    http.delete(`${URL}/:id`, ({ params }) => {
      tipos.splice(
        tipos.findIndex((tipo) => tipo.id === Number(params.id)),
        1,
      );
      return new HttpResponse(null, { status: 204 });
    }),
  );
}

function renderPage() {
  renderWithProviders([{ path: "/", element: <EntryTypesPage /> }]);
}

it("muestra los tipos de entrada de la empresa", async () => {
  serveEntryTypes([
    { id: 1, nombre: "Préstamo", activo: true },
    { id: 2, nombre: "Aporte de socio", activo: true },
    { id: 3, nombre: "Otro", activo: true },
  ]);

  renderPage();

  expect(await screen.findByText("Préstamo")).toBeInTheDocument();
  expect(screen.getByText("Aporte de socio")).toBeInTheDocument();
  expect(screen.getByText("Otro")).toBeInTheDocument();
});

it("agrega el tipo nuevo a la lista después de crearlo", async () => {
  serveEntryTypes([{ id: 1, nombre: "Préstamo", activo: true }]);
  renderPage();
  await screen.findByText("Préstamo");

  await userEvent.type(screen.getByLabelText(/nombre/i), "Venta de activo");
  await userEvent.click(screen.getByRole("button", { name: /crear/i }));

  expect(await screen.findByText("Venta de activo")).toBeInTheDocument();
  expect(screen.getByLabelText(/nombre/i)).toHaveValue("");
});

it("muestra el mensaje de la API cuando rechaza el nombre", async () => {
  serveEntryTypes([{ id: 1, nombre: "Préstamo", activo: true }]);
  server.use(
    http.post(URL, () =>
      HttpResponse.json(
        { error: "already_exists", message: "Tipo de entrada con nombre=préstamo ya existe" },
        { status: 409 },
      ),
    ),
  );
  renderPage();
  await screen.findByText("Préstamo");

  await userEvent.type(screen.getByLabelText(/nombre/i), "préstamo");
  await userEvent.click(screen.getByRole("button", { name: /crear/i }));

  expect(
    await screen.findByText("Tipo de entrada con nombre=préstamo ya existe"),
  ).toBeInTheDocument();
});

it("elimina un tipo de entrada al confirmar en el diálogo", async () => {
  serveEntryTypes([
    { id: 1, nombre: "Préstamo", activo: true },
    { id: 2, nombre: "Aporte de socio", activo: true },
  ]);
  renderPage();
  await screen.findByText("Aporte de socio");

  await userEvent.click(screen.getByRole("button", { name: /eliminar aporte de socio/i }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  await waitFor(() => expect(screen.queryByText("Aporte de socio")).not.toBeInTheDocument());
  expect(screen.getByText("Préstamo")).toBeInTheDocument();
});

it("muestra el motivo cuando el tipo de entrada no se puede eliminar", async () => {
  serveEntryTypes([{ id: 1, nombre: "Préstamo", activo: true }]);
  server.use(
    http.delete(`${URL}/:id`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "No se puede eliminar el tipo de entrada Préstamo porque tiene entradas",
        },
        { status: 422 },
      ),
    ),
  );
  renderPage();
  await screen.findByText("Préstamo");

  await userEvent.click(screen.getByRole("button", { name: /eliminar préstamo/i }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(
    await within(dialog).findByText(
      "No se puede eliminar el tipo de entrada Préstamo porque tiene entradas",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("Préstamo")).toBeInTheDocument();
});
