import { Field, HStack, Input, NativeSelect } from "@chakra-ui/react";

// "todos" no es un estado de pago: es la ausencia de filtro (historia 9e).
export type PaymentFilter = "todos" | "pendientes" | "pagados";

type Props = {
  proveedor: string;
  onProveedorChange: (proveedor: string) => void;
  factura: string;
  onFacturaChange: (factura: string) => void;
  compraDesde: string; // fecha "AAAA-MM-DD"; "" significa sin límite
  onCompraDesdeChange: (fecha: string) => void;
  compraHasta: string;
  onCompraHastaChange: (fecha: string) => void;
  venceDesde: string;
  onVenceDesdeChange: (fecha: string) => void;
  venceHasta: string;
  onVenceHastaChange: (fecha: string) => void;
  pago: PaymentFilter;
  onPagoChange: (pago: PaymentFilter) => void;
};

// Filtros de Cuentas por pagar (historia 9d). Desde la 9l alcanzan a compras y gastos: «Buscar
// proveedor o acreedor» y «Fecha desde/hasta» (antes «Buscar proveedor» y «Compra desde/hasta»).
// Las props conservan sus nombres de la 9d. Propio de esta pantalla: buscar por proveedor y por
// número, filtrar por dos rangos de fechas, el de la compra y el de vencimiento, y por estado de
// pago (historia 9e).
export function AccountsPayableFilters({
  proveedor,
  onProveedorChange,
  factura,
  onFacturaChange,
  compraDesde,
  onCompraDesdeChange,
  compraHasta,
  onCompraHastaChange,
  venceDesde,
  onVenceDesdeChange,
  venceHasta,
  onVenceHastaChange,
  pago,
  onPagoChange,
}: Props) {
  return (
    <HStack gap="4" align="end" wrap="wrap">
      <Field.Root maxW="sm">
        <Field.Label>Buscar proveedor o acreedor</Field.Label>
        <Input
          type="search"
          placeholder="Escribe un nombre"
          value={proveedor}
          onChange={(event) => onProveedorChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root maxW="xs">
        <Field.Label>Buscar factura</Field.Label>
        <Input
          type="search"
          placeholder="Escribe un número"
          value={factura}
          onChange={(event) => onFacturaChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Fecha desde</Field.Label>
        <Input
          type="date"
          value={compraDesde}
          onChange={(event) => onCompraDesdeChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Fecha hasta</Field.Label>
        <Input
          type="date"
          value={compraHasta}
          onChange={(event) => onCompraHastaChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Vence desde</Field.Label>
        <Input
          type="date"
          value={venceDesde}
          onChange={(event) => onVenceDesdeChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Vence hasta</Field.Label>
        <Input
          type="date"
          value={venceHasta}
          onChange={(event) => onVenceHastaChange(event.target.value)}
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
