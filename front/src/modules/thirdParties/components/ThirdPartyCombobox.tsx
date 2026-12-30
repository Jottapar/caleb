import { Combobox, createListCollection, Text } from "@chakra-ui/react";
import { useState } from "react";

import { useDebouncedValue } from "../../../shared/lib/useDebouncedValue";
import { useThirdPartiesPage } from "../hooks/useThirdPartiesPage";
import type { ThirdParty, ThirdPartyType } from "../types";

// Lo minimo para mostrar al tercero ya elegido: al corregir una compra o un gasto se conoce su
// id y el nombre que trae el documento, aunque hoy este inactivo y la busqueda no lo traiga.
export type ThirdPartyOption = { id: number; nombre: string };

type Props = {
  label: string; // → "Cliente", "Proveedor", "Acreedor"
  placeholder: string; // → "Selecciona un cliente"
  tipo: ThirdPartyType;
  onlyActive?: boolean; // true: solo ofrece los activos (compra y gasto)
  required?: boolean; // lo marca obligatorio, también para el lector de pantalla
  selected: ThirdPartyOption | null;
  onSelect: (tercero: ThirdParty) => void;
  // Solo en los filtros (historia 2s): con esto aparece una × que vacia el campo, y vacio
  // significa «todos». Los formularios no lo pasan: ahi el tercero se cambia, no se quita.
  onClear?: () => void;
  clearLabel?: string; // → "Quitar el filtro por cliente" (lo lee el lector de pantalla)
};

// El selector de tercero que busca mientras se escribe (historia 2r). La lista de terceros
// llega de a 10 (historia 2q): se le pide al backend la primera pagina con lo escrito. Si hay
// mas coincidencias que las que caben, avisa que se escriba mas.
export function ThirdPartyCombobox({
  label,
  placeholder,
  tipo,
  onlyActive,
  required,
  selected,
  onSelect,
  onClear,
  clearLabel,
}: Props) {
  const [search, setSearch] = useState(selected?.nombre ?? "");
  // Si el elegido cambia desde afuera (la busqueda por documento, «Crear cliente»), el campo
  // muestra su nombre. Se ajusta durante el render, sin efecto.
  const [shownId, setShownId] = useState(selected?.id ?? null);
  if ((selected?.id ?? null) !== shownId) {
    setShownId(selected?.id ?? null);
    setSearch(selected?.nombre ?? "");
  }

  // Mientras el campo muestra el nombre del elegido, se busca sin texto: al reabrir la lista se
  // ven los demas, no solo el elegido. En cuanto se escribe otra cosa, se busca eso.
  const term = selected && search === selected.nombre ? "" : search;
  // Al backend va lo escrito cuando se deja de escribir, no cada letra
  const debouncedTerm = useDebouncedValue(term);
  const found = useThirdPartiesPage(tipo, 1, debouncedTerm, onlyActive || undefined);
  const items: ThirdPartyOption[] = found.data?.items ?? [];
  // El elegido siempre esta entre las opciones, aunque la busqueda no lo traiga (inactivo).
  const options =
    selected && !items.some((item) => item.id === selected.id) ? [selected, ...items] : items;
  const collection = createListCollection({
    items: options,
    itemToString: (item) => item.nombre,
    itemToValue: (item) => item.id.toString(),
  });
  const hayMas = (found.data?.total ?? 0) > (found.data?.items.length ?? 0);

  return (
    <Combobox.Root
      collection={collection}
      value={selected ? [selected.id.toString()] : []}
      inputValue={search}
      onInputValueChange={(details) => setSearch(details.inputValue)}
      onValueChange={(details) => {
        // La × deja el valor vacio
        if (details.value.length === 0) {
          onClear?.();
          return;
        }
        const elegido = found.data?.items.find(
          (item) => item.id.toString() === details.value[0],
        );
        if (elegido) {
          onSelect(elegido);
        }
      }}
      loading={found.isFetching}
      openOnClick
      required={required}
    >
      <Combobox.Label>{label}</Combobox.Label>
      <Combobox.Control>
        <Combobox.Input
          placeholder={placeholder}
          // Si se sale sin elegir una opcion, el campo vuelve a mostrar al elegido (o queda vacio):
          // lo que se ve siempre es lo que se guarda
          onBlur={() => setSearch(selected?.nombre ?? "")}
        />
        <Combobox.IndicatorGroup>
          {onClear && <Combobox.ClearTrigger aria-label={clearLabel} />}
          <Combobox.Trigger />
        </Combobox.IndicatorGroup>
      </Combobox.Control>
      <Combobox.Positioner>
        <Combobox.Content>
          {found.isError ? (
            <Text px="2" py="1" textStyle="sm" color="fg.error">
              No pudimos cargar la lista. Intenta de nuevo.
            </Text>
          ) : (
            <Combobox.Empty>No hay coincidencias</Combobox.Empty>
          )}
          {collection.items.map((item) => (
            <Combobox.Item key={item.id} item={item}>
              <Combobox.ItemText>{item.nombre}</Combobox.ItemText>
            </Combobox.Item>
          ))}
          {hayMas && (
            <Text px="2" py="1" textStyle="sm" color="fg.muted">
              Hay más coincidencias: escribe más para ver otras
            </Text>
          )}
        </Combobox.Content>
      </Combobox.Positioner>
    </Combobox.Root>
  );
}
