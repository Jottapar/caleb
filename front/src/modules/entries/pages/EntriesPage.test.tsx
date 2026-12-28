import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";

import { renderWithProviders } from "../../../shared/test/renderWithProviders";
import { server } from "../../../shared/test/server";
import { EntriesPage } from "./EntriesPage";

const URL = "/api/v1/entries";

// El catálogo que necesita el formulario: tipos de entrada de la empresa y bancos activos.
function serveCatalogs() {
  server.use(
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

it("registra la entrada con un banco, muestra «Entrada registrada» y vacía el formulario", async () => {
  serveCatalogs();
  let enviado: unknown;
  server.use(
    http.post(URL, async ({ request }) => {
      enviado = await request.json();
      return HttpResponse.json({ id: 1 }, { status: 201 });
    }),
  );
  renderPage();
  await screen.findByRole("option", { name: "Préstamo" });
  await screen.findByRole("option", { name: "Bancolombia" });

  await userEvent.selectOptions(screen.getByLabelText(/tipo de entrada/i), "Préstamo");
  await userEvent.type(screen.getByLabelText(/fecha/i), "2026-12-01");
  await userEvent.type(screen.getByLabelText(/monto/i), "10000000");
  await userEvent.selectOptions(screen.getByLabelText(/medio/i), "Bancolombia");
  await userEvent.type(screen.getByLabelText(/descripción/i), "Préstamo del banco");
  await userEvent.click(screen.getByRole("button", { name: /registrar entrada/i }));

  expect(await screen.findByText("Entrada registrada")).toBeInTheDocument();
  expect(enviado).toEqual({
    tipo_entrada_id: 1,
    fecha: "2026-12-01",
    monto: "10000000",
    medio: "Bancolombia",
    descripcion: "Préstamo del banco",
    referencia: "",
  });
  expect(screen.getByLabelText(/monto/i)).toHaveValue("");
  expect(screen.getByLabelText(/tipo de entrada/i)).toHaveValue("");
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
  renderPage();
  await screen.findByRole("option", { name: "Préstamo" });

  await userEvent.click(screen.getByRole("button", { name: /registrar entrada/i }));

  expect(
    await screen.findByText("La fecha de la entrada no puede ser posterior a hoy"),
  ).toBeInTheDocument();
  expect(screen.queryByText("Entrada registrada")).not.toBeInTheDocument();
});
