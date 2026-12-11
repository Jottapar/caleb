import { Field, HStack, Input } from "@chakra-ui/react";

type Props = {
  cliente: string;
  onClienteChange: (cliente: string) => void;
  numero: string;
  onNumeroChange: (numero: string) => void;
};

// Filtros de Cuentas por cobrar (historia 5e). Propio de esta pantalla, no compartido con
// terceros: la 5f le va a sumar el filtro de estado de pago.
export function AccountsReceivableFilters({
  cliente,
  onClienteChange,
  numero,
  onNumeroChange,
}: Props) {
  return (
    <HStack gap="4" align="end" wrap="wrap">
      <Field.Root maxW="sm">
        <Field.Label>Buscar cliente</Field.Label>
        <Input
          type="search"
          placeholder="Escribe un nombre"
          value={cliente}
          onChange={(event) => onClienteChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root maxW="xs">
        <Field.Label>Buscar número</Field.Label>
        <Input
          type="search"
          placeholder="Escribe un número"
          value={numero}
          onChange={(event) => onNumeroChange(event.target.value)}
        />
      </Field.Root>
    </HStack>
  );
}
