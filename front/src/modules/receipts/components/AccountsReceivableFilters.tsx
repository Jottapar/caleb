import { Field, HStack, Input, NativeSelect } from "@chakra-ui/react";

// "todos" no es un estado de pago: es la ausencia de filtro (historia 5f).
export type PaymentFilter = "todos" | "pendientes" | "pagados";

type Props = {
  cliente: string;
  onClienteChange: (cliente: string) => void;
  numero: string;
  onNumeroChange: (numero: string) => void;
  pago: PaymentFilter;
  onPagoChange: (pago: PaymentFilter) => void;
};

// Filtros de Cuentas por cobrar (historia 5e). Propio de esta pantalla, no compartido con
// terceros: la 5f le va a sumar el filtro de estado de pago.
export function AccountsReceivableFilters({
  cliente,
  onClienteChange,
  numero,
  onNumeroChange,
  pago,
  onPagoChange,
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
      <Field.Root width="auto">
        <Field.Label>Estado de pago</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={pago}
            onChange={(event) => onPagoChange(event.target.value as PaymentFilter)}
          >
            <option value="todos">Todos</option>
            <option value="pendientes">Pendientes</option>
            <option value="pagados">Pagados</option>
          </NativeSelect.Field>
        </NativeSelect.Root>
      </Field.Root>
    </HStack>
  );
}
