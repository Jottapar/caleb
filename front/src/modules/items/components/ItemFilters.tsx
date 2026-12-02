import { Field, HStack, Input, NativeSelect } from "@chakra-ui/react";

// "todos" no es un uso: es la ausencia de filtro.
// Los insumos tienen su propia pantalla: aquí no se filtran.
export type UseFilter = "todos" | "se_vende" | "fichas";

type Props = {
  name: string;
  // «Buscar producto» o «Buscar insumo», según la pantalla
  searchLabel: string;
  onNameChange: (name: string) => void;
  // Sin estos dos no se dibuja el filtro de uso: Insumos solo busca por nombre.
  use?: UseFilter;
  onUseChange?: (use: UseFilter) => void;
};

export function ItemFilters({ name, searchLabel, use, onNameChange, onUseChange }: Props) {
  return (
    <HStack gap="4" align="end" wrap="wrap">
      <Field.Root maxW="sm">
        <Field.Label>{searchLabel}</Field.Label>
        <Input
          type="search"
          placeholder="Escribe un nombre"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
        />
      </Field.Root>

      {use && onUseChange && (
        <Field.Root width="auto">
          <Field.Label>Filtrar por uso</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={use}
              onChange={(event) => onUseChange(event.target.value as UseFilter)}
            >
              <option value="todos">Todos</option>
              <option value="se_vende">Se venden</option>
              <option value="fichas">Fichas técnicas</option>
            </NativeSelect.Field>
          </NativeSelect.Root>
        </Field.Root>
      )}
    </HStack>
  );
}
