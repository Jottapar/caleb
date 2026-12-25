import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { ExpenseTypesPage } from "./ExpenseTypesPage";

const URL = "/api/v1/expense-types";

type TestExpenseType = { id: number; nombre: string; activo: boolean };

// Una "base" en memoria: el GET devuelve lo que haya, el POST agrega y el DELETE quita.
function serveExpenseTypes(tipos: TestExpenseType[]) {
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
  renderWithProviders([{ path: "/", element: <ExpenseTypesPage /> }]);
}

it("muestra los tipos de gasto de la empresa", async () => {
  serveExpenseTypes([
    { id: 1, nombre: "Administrativo", activo: true },
    { id: 2, nombre: "Marketing", activo: true },
    { id: 3, nombre: "Financiero", activo: true },
  ]);

  renderPage();

  expect(await screen.findByText("Administrativo")).toBeInTheDocument();
  expect(screen.getByText("Marketing")).toBeInTheDocument();
  expect(screen.getByText("Financiero")).toBeInTheDocument();
});

it("agrega el tipo nuevo a la lista después de crearlo", async () => {
  serveExpenseTypes([{ id: 1, nombre: "Administrativo", activo: true }]);
  renderPage();
  await screen.findByText("Administrativo");

  await userEvent.type(screen.getByLabelText(/nombre/i), "Arriendo");
  await userEvent.click(screen.getByRole("button", { name: /crear/i }));

  expect(await screen.findByText("Arriendo")).toBeInTheDocument();
  expect(screen.getByLabelText(/nombre/i)).toHaveValue("");
});

it("muestra el mensaje de la API cuando rechaza el nombre", async () => {
  serveExpenseTypes([{ id: 2, nombre: "Marketing", activo: true }]);
  server.use(
    http.post(URL, () =>
      HttpResponse.json(
        { error: "already_exists", message: "Tipo de gasto con nombre=marketing ya existe" },
        { status: 409 },
      ),
    ),
  );
  renderPage();
  await screen.findByText("Marketing");

  await userEvent.type(screen.getByLabelText(/nombre/i), "marketing");
  await userEvent.click(screen.getByRole("button", { name: /crear/i }));

  expect(
    await screen.findByText("Tipo de gasto con nombre=marketing ya existe"),
  ).toBeInTheDocument();
});

it("elimina un tipo de gasto al confirmar en el diálogo", async () => {
  serveExpenseTypes([
    { id: 1, nombre: "Administrativo", activo: true },
    { id: 2, nombre: "Marketing", activo: true },
  ]);
  renderPage();
  await screen.findByText("Marketing");

  await userEvent.click(screen.getByRole("button", { name: /eliminar marketing/i }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  await waitFor(() => expect(screen.queryByText("Marketing")).not.toBeInTheDocument());
  expect(screen.getByText("Administrativo")).toBeInTheDocument();
});

it("muestra el motivo cuando el tipo de gasto no se puede eliminar", async () => {
  serveExpenseTypes([{ id: 2, nombre: "Marketing", activo: true }]);
  server.use(
    http.delete(`${URL}/:id`, () =>
      HttpResponse.json(
        {
          error: "business_error",
          message: "No se puede eliminar el tipo de gasto Marketing porque tiene gastos",
        },
        { status: 422 },
      ),
    ),
  );
  renderPage();
  await screen.findByText("Marketing");

  await userEvent.click(screen.getByRole("button", { name: /eliminar marketing/i }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: /eliminar/i }));

  expect(
    await within(dialog).findByText(
      "No se puede eliminar el tipo de gasto Marketing porque tiene gastos",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("Marketing")).toBeInTheDocument();
});
