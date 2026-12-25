import { Heading, Stack, Text } from "@chakra-ui/react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { useExpenseTypes } from "../../expenseTypes";
import { useThirdParties } from "../../thirdParties";
import { ExpenseForm } from "../components/ExpenseForm";
import { useCreateExpense } from "../hooks/useCreateExpense";

const GENERIC_ERROR = "No se pudo registrar el gasto. Intenta de nuevo.";

export function ExpensesPage() {
  const expenseTypes = useExpenseTypes();
  const thirdParties = useThirdParties();
  const createExpense = useCreateExpense();

  // Un gasto solo se le registra a un acreedor activo, igual que la compra con los proveedores
  const creditors = (thirdParties.data ?? []).filter(
    (thirdParty) => thirdParty.tipo === "acreedor" && thirdParty.activo,
  );

  return (
    <Stack gap="6">
      <Heading size="xl">Gastos</Heading>

      {(expenseTypes.isPending || thirdParties.isPending) && (
        <Text color="fg.muted">Cargando el formulario…</Text>
      )}
      {(expenseTypes.isError || thirdParties.isError) && (
        <Text color="fg.error">
          No pudimos cargar los tipos de gasto o los acreedores. Intenta de nuevo.
        </Text>
      )}
      {expenseTypes.data && thirdParties.data && (
        <ExpenseForm
          expenseTypes={expenseTypes.data}
          creditors={creditors}
          onSubmit={(data, onSaved) => {
            createExpense.reset();
            createExpense.mutate(data, { onSuccess: onSaved });
          }}
          isSubmitting={createExpense.isPending}
          errorMessage={
            createExpense.isError ? (backendMessage(createExpense.error) ?? GENERIC_ERROR) : null
          }
        />
      )}
      {createExpense.isSuccess && (
        <Text role="status" color="fg.success">
          Gasto registrado
        </Text>
      )}
    </Stack>
  );
}
