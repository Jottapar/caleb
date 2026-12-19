import { Field, HStack, Input } from "@chakra-ui/react";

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
};

// Filtros de Cuentas por pagar (historia 9d). Propio de esta pantalla: buscar por proveedor y por
// número, y filtrar por dos rangos de fechas, el de la compra y el de vencimiento.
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
}: Props) {
  return (
    <HStack gap="4" align="end" wrap="wrap">
      <Field.Root maxW="sm">
        <Field.Label>Buscar proveedor</Field.Label>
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
        <Field.Label>Compra desde</Field.Label>
        <Input
          type="date"
          value={compraDesde}
          onChange={(event) => onCompraDesdeChange(event.target.value)}
        />
      </Field.Root>
      <Field.Root width="auto">
        <Field.Label>Compra hasta</Field.Label>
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
    </HStack>
  );
}
