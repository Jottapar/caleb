import { Button, Field, HStack, Input, NativeSelect } from "@chakra-ui/react";

import type { ExpenseType } from "../../expenseTypes";

type Props = {
  expenseTypes: ExpenseType[];
  texto: string;
  onTextoChange: (texto: string) => void;
  tipoGastoId: string; // "" significa todos los tipos
  onTipoGastoIdChange: (tipoGastoId: string) => void;
  desde: string; // fecha "AAAA-MM-DD"; "" significa sin límite
  onDesdeChange: (fecha: string) => void;
  hasta: string;
  onHastaChange: (fecha: string) => void;
  onClear: () => void;
};

// Filtros de la lista de gastos (historia 10i): solo pinta los campos; el estado y el filtro
// viven en la página.
export function ExpenseFilters({
  expenseTypes,
  texto,
  onTextoChange,
  tipoGastoId,
  onTipoGastoIdChange,
  desde,
  onDesdeChange,
  hasta,
  onHastaChange,
  onClear,
}: Props) {
  return (
    <HStack gap="4" align="end" wrap="wrap">
      <Field.Root maxW="sm">
        <Field.Label>Buscar</Field.Label>
        <Input
          type="search"
          placeholder="Descripción, acreedor o factura"
          value={texto}
          onChange={(event) => onTextoChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Tipo de gasto</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={tipoGastoId}
            onChange={(event) => onTipoGastoIdChange(event.target.value)}
          >
            <option value="">Todos</option>
            {expenseTypes.map((tipo) => (
              <option key={tipo.id} value={tipo.id}>
                {tipo.nombre}
              </option>
            ))}
          </NativeSelect.Field>
        </NativeSelect.Root>
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Desde</Field.Label>
        <Input
          type="date"
          value={desde}
          onChange={(event) => onDesdeChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Hasta</Field.Label>
        <Input
          type="date"
          value={hasta}
          onChange={(event) => onHastaChange(event.target.value)}
        />
      </Field.Root>
      <Button variant="outline" onClick={onClear}>
        Limpiar filtros
      </Button>
    </HStack>
  );
}
