import { Button, Field, HStack, Input, NativeSelect } from "@chakra-ui/react";

import type { EntryType } from "../../entryTypes";

type Props = {
  entryTypes: EntryType[];
  texto: string;
  onTextoChange: (texto: string) => void;
  tipoEntradaId: string; // "" significa todos los tipos
  onTipoEntradaIdChange: (tipoEntradaId: string) => void;
  desde: string; // fecha "AAAA-MM-DD"; "" significa sin límite
  onDesdeChange: (fecha: string) => void;
  hasta: string;
  onHastaChange: (fecha: string) => void;
  onClear: () => void;
};

// Filtros de la lista de entradas (historia 11f): solo pinta los campos; el estado y el filtro
// viven en la página.
export function EntryFilters({
  entryTypes,
  texto,
  onTextoChange,
  tipoEntradaId,
  onTipoEntradaIdChange,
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
          placeholder="Descripción o referencia"
          value={texto}
          onChange={(event) => onTextoChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Tipo de entrada</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={tipoEntradaId}
            onChange={(event) => onTipoEntradaIdChange(event.target.value)}
          >
            <option value="">Todos</option>
            {entryTypes.map((tipo) => (
              <option key={tipo.id} value={tipo.id}>
                {tipo.nombre}
              </option>
            ))}
          </NativeSelect.Field>
        </NativeSelect.Root>
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Desde</Field.Label>
        <Input type="date" value={desde} onChange={(event) => onDesdeChange(event.target.value)} />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Hasta</Field.Label>
        <Input type="date" value={hasta} onChange={(event) => onHastaChange(event.target.value)} />
      </Field.Root>
      <Button variant="outline" onClick={onClear}>
        Limpiar filtros
      </Button>
    </HStack>
  );
}
