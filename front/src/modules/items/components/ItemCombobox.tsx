import { Combobox, createListCollection, Text } from "@chakra-ui/react";
import { useState } from "react";

import { normalizeText } from "../../../shared/lib/normalizeText";
import { useDebouncedValue } from "../../../shared/lib/useDebouncedValue";
import { useItemsPage } from "../hooks/useItemsPage";
import { itemKey } from "../itemKey";
import type { Item } from "../types";

// Una opción que no viene del backend: una ficha que se vende en el recibo, o un ítem nuevo que
// todavía no está guardado en la compra. `key` la distingue de los ítems ("sheet-1", "new--1").
export type LocalOption = { key: string; nombre: string; label?: string };

// Lo que muestra el campo cuando ya hay algo elegido: un ítem (`item-<id>`) o una opción local.
export type ItemComboboxSelected = { key: string; nombre: string } | null;

type Props<L extends LocalOption> = {
  label: string; // → "Producto", "Producto o insumo", "Insumo"
  placeholder: string;
  pantalla: "productos" | "insumos" | "todos";
  onlyActive?: boolean; // true: solo ofrece los activos
  withoutManufacturerCode?: boolean; // true: solo los que no tienen código del fabricante
  // El texto de cada ítem en la lista, si no es solo el nombre: «Harina · P0012» (historia 3ab).
  // Quien lo pasa también pone ese texto en `selected.nombre`, que es lo que muestra el campo.
  itemLabel?: (item: Item) => string;
  selected: ItemComboboxSelected;
  onSelectItem: (item: Item) => void;
  localOptions?: L[]; // se filtran aquí con el mismo texto y van después de los ítems
  onSelectLocal?: (option: L) => void;
  // Lo que dice la lista cuando no se ha escrito nada y no hay ninguno (no «No hay coincidencias»)
  emptyText?: string;
};

// El selector de producto o insumo que busca mientras se escribe (historia 3aa), igual al de
// terceros: la lista de ítems llega de a 10 (historia 3z) y se le pide al backend la primera
// página con lo escrito. Si hay más coincidencias que las que caben, avisa que se escriba más.
export function ItemCombobox<L extends LocalOption>({
  label,
  placeholder,
  pantalla,
  onlyActive,
  withoutManufacturerCode,
  itemLabel,
  selected,
  onSelectItem,
  localOptions = [],
  onSelectLocal,
  emptyText,
}: Props<L>) {
  const [search, setSearch] = useState(selected?.nombre ?? "");
  // Si lo elegido cambia desde afuera (un escaneo, un ítem nuevo, limpiar la línea), el campo
  // muestra su nombre. Se ajusta durante el render, sin efecto.
  const [shownKey, setShownKey] = useState(selected?.key ?? null);
  if ((selected?.key ?? null) !== shownKey) {
    setShownKey(selected?.key ?? null);
    setSearch(selected?.nombre ?? "");
  }

  // Mientras el campo muestra el nombre de lo elegido se busca sin texto: al reabrir la lista
  // se ven los demás. Al backend va lo escrito cuando se deja de escribir, no cada letra.
  const term = selected && search === selected.nombre ? "" : search;
  const debouncedTerm = useDebouncedValue(term);
  const found = useItemsPage(
    pantalla,
    1,
    debouncedTerm,
    onlyActive ? true : undefined,
    withoutManufacturerCode,
  );

  const items = found.data?.items ?? [];
  const locales = localOptions.filter((option) =>
    normalizeText(option.label ?? option.nombre).includes(normalizeText(term)),
  );
  const options: LocalOption[] = [
    ...items.map((item) => ({
      key: itemKey(item),
      nombre: item.nombre,
      label: itemLabel?.(item),
    })),
    ...locales,
  ];
  // Lo elegido siempre está entre las opciones, aunque la búsqueda no lo traiga
  if (selected && !options.some((option) => option.key === selected.key)) {
    options.unshift({ key: selected.key, nombre: selected.nombre });
  }
  const collection = createListCollection({
    items: options,
    itemToString: (option) => option.label ?? option.nombre,
    itemToValue: (option) => option.key,
  });
  const hayMas = (found.data?.total ?? 0) > items.length;
  const sinNinguno = found.data !== undefined && found.data.total === 0 && term === "";

  return (
    <Combobox.Root
      collection={collection}
      value={selected ? [selected.key] : []}
      inputValue={search}
      onInputValueChange={(details) => setSearch(details.inputValue)}
      onValueChange={(details) => {
        const key = details.value[0];
        const item = items.find((candidate) => itemKey(candidate) === key);
        if (item) {
          onSelectItem(item);
          return;
        }
        const local = localOptions.find((option) => option.key === key);
        if (local) {
          onSelectLocal?.(local);
        }
      }}
      loading={found.isFetching}
      openOnClick
    >
      <Combobox.Label>{label}</Combobox.Label>
      <Combobox.Control>
        <Combobox.Input
          placeholder={placeholder}
          // Si se sale sin elegir una opción, el campo vuelve a mostrar lo elegido (o queda
          // vacío): lo que se ve siempre es lo que se usa
          onBlur={() => setSearch(selected?.nombre ?? "")}
        />
        <Combobox.IndicatorGroup>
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
            <Combobox.Empty>
              {sinNinguno && emptyText ? emptyText : "No hay coincidencias"}
            </Combobox.Empty>
          )}
          {collection.items.map((option) => (
            <Combobox.Item key={option.key} item={option}>
              <Combobox.ItemText>{option.label ?? option.nombre}</Combobox.ItemText>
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
