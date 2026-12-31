// La clave con que va un ítem del backend en un selector, para no chocar con las opciones locales
// (una ficha en el recibo, un ítem nuevo en la compra) que tengan el mismo id. → "item-5"
export function itemKey(item: { id: number }) {
  return `item-${item.id}`;
}
