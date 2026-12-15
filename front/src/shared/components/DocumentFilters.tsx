import { Button, Field, HStack, Input, NativeSelect } from "@chakra-ui/react";

// "todas" no es una condición: es la ausencia de filtro.
export type ConditionFilter = "todas" | "contado" | "credito";

type Tercero = { id: number; nombre: string };
type StatusOption<S extends string> = { value: S; label: string };

type Props<S extends string> = {
  terceroLabel: string; // "Filtrar por cliente" o "Filtrar por proveedor"
  terceros: Tercero[];
  // La primera opción es la de «sin filtro» ("Todos" en recibos, "Todas" en compras)
  estadoOptions: StatusOption<S>[];
  desdeLabel: string; // "Emitido desde" o "Fecha desde"
  hastaLabel: string;
  terceroId: string; // "" significa todos los terceros
  desde: string; // fecha "AAAA-MM-DD"; "" significa sin límite
  hasta: string;
  condicion: ConditionFilter;
  estado: S;
  onTerceroChange: (terceroId: string) => void;
  onDesdeChange: (fecha: string) => void;
  onHastaChange: (fecha: string) => void;
  onCondicionChange: (condicion: ConditionFilter) => void;
  onEstadoChange: (estado: S) => void;
  onClear: () => void;
};

// Los filtros de una lista de documentos: recibos (historia 4) y compras (historia 8j).
// Cada página pone sus etiquetas; los filtros y su comportamiento son los mismos.
export function DocumentFilters<S extends string>({
  terceroLabel,
  terceros,
  estadoOptions,
  desdeLabel,
  hastaLabel,
  terceroId,
  desde,
  hasta,
  condicion,
  estado,
  onTerceroChange,
  onDesdeChange,
  onHastaChange,
  onCondicionChange,
  onEstadoChange,
  onClear,
}: Props<S>) {
  const hayFiltros = Boolean(
    terceroId ||
    desde ||
    hasta ||
    condicion !== "todas" ||
    estado !== estadoOptions[0].value,
  );

  return (
    <HStack gap="4" align="end" wrap="wrap">
      <Field.Root width="auto" minW="48">
        <Field.Label>{terceroLabel}</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={terceroId}
            onChange={(event) => onTerceroChange(event.target.value)}
          >
            <option value="">Todos</option>
            {terceros.map((tercero) => (
              <option key={tercero.id} value={tercero.id}>
                {tercero.nombre}
              </option>
            ))}
          </NativeSelect.Field>
        </NativeSelect.Root>
      </Field.Root>

      <Field.Root width="auto">
        <Field.Label>Filtrar por condición</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={condicion}
            onChange={(event) =>
              onCondicionChange(event.target.value as ConditionFilter)
            }
          >
            <option value="todas">Todas</option>
            <option value="contado">Contado</option>
            <option value="credito">Crédito</option>
          </NativeSelect.Field>
        </NativeSelect.Root>
      </Field.Root>

      <Field.Root width="auto">
        <Field.Label>Filtrar por estado</Field.Label>
        <NativeSelect.Root>
          <NativeSelect.Field
            value={estado}
            onChange={(event) => onEstadoChange(event.target.value as S)}
          >
            {estadoOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect.Field>
        </NativeSelect.Root>
      </Field.Root>

      <Field.Root width="auto">
        <Field.Label>{desdeLabel}</Field.Label>
        <Input
          type="date"
          value={desde}
          onChange={(event) => onDesdeChange(event.target.value)}
        />
      </Field.Root>

      <Field.Root width="auto">
        <Field.Label>{hastaLabel}</Field.Label>
        <Input
          type="date"
          value={hasta}
          onChange={(event) => onHastaChange(event.target.value)}
        />
      </Field.Root>

      {hayFiltros && (
        <Button variant="ghost" onClick={onClear}>
          Limpiar filtros
        </Button>
      )}
    </HStack>
  );
}
