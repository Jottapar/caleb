import { Field, HStack, Input } from "@chakra-ui/react";

type Props = {
  name: string;
  // «Buscar producto», «Buscar insumo» o «Buscar ficha técnica», según lo que se muestra
  searchLabel: string;
  onNameChange: (name: string) => void;
};

// El buscador de Productos e Insumos. «Filtrar por uso» se quitó en la historia 3z: solo servía
// para separar las fichas, que ahora tienen su propia pestaña.
export function ItemFilters({ name, searchLabel, onNameChange }: Props) {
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
    </HStack>
  );
}
