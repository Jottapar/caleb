import { Combobox, createListCollection } from "@chakra-ui/react";

import { normalizeText } from "../../../shared/lib/normalizeText";

// Lo único que el buscador necesita de un producto: con qué id elegirlo y qué nombre mostrar
type Product = { id: number; nombre: string };

type Props<T extends Product> = {
  products: T[];
  itemId: string; // el id del producto elegido, o "" si no hay ninguno
  busqueda: string; // lo que se ve escrito en el campo
  onBusquedaChange: (busqueda: string) => void;
  onSelect: (product: T | null) => void;
};

// «Producto o insumo» de la compra (historia 8m): se escribe parte del nombre y se elige de la
// lista. Los que contienen lo escrito, sin mayúsculas ni tildes, igual que el buscador de
// Productos. Lo usan registrar una compra y corregir sus líneas (historia 8n).
export function ProductCombobox<T extends Product>({
  products,
  itemId,
  busqueda,
  onBusquedaChange,
  onSelect,
}: Props<T>) {
  const encontrados = createListCollection({
    items: products.filter((candidate) =>
      normalizeText(candidate.nombre).includes(normalizeText(busqueda)),
    ),
    itemToString: (candidate) => candidate.nombre,
    itemToValue: (candidate) => candidate.id.toString(),
  });

  return (
    <Combobox.Root
      collection={encontrados}
      value={itemId ? [itemId] : []}
      onInputValueChange={(details) => onBusquedaChange(details.inputValue)}
      onValueChange={(details) => {
        const elegido = products.find(
          (candidate) => candidate.id.toString() === details.value[0],
        );
        onSelect(elegido ?? null);
      }}
      openOnClick
    >
      <Combobox.Label>Producto o insumo</Combobox.Label>
      <Combobox.Control>
        <Combobox.Input placeholder="Elige un ítem" />
        <Combobox.IndicatorGroup>
          <Combobox.Trigger />
        </Combobox.IndicatorGroup>
      </Combobox.Control>
      <Combobox.Positioner>
        <Combobox.Content>
          <Combobox.Empty>No hay productos con ese nombre</Combobox.Empty>
          {encontrados.items.map((candidate) => (
            <Combobox.Item key={candidate.id} item={candidate}>
              <Combobox.ItemText>{candidate.nombre}</Combobox.ItemText>
            </Combobox.Item>
          ))}
        </Combobox.Content>
      </Combobox.Positioner>
    </Combobox.Root>
  );
}
