// El margen y el redondeo del carrito (historia 4j). Lo que vale es lo que calcula el backend al
// crear el recibo; esto es para que el usuario lo vea mientras arma el carrito.

// Redondea a 2 decimales. El EPSILON evita que 1.005 quede en 1.00 por cómo JavaScript guarda
// los decimales.
export function round2(valor: number) {
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

// Margen % = (precio − costo) / precio × 100, como texto con 2 decimales ("34.80").
// Con precio 0 no se puede dividir: el margen queda vacío (null). Negativo = venta a pérdida.
export function margin(precio: number, costo: number): string | null {
  if (precio === 0) {
    return null;
  }
  return round2(((precio - costo) / precio) * 100).toFixed(2);
}

// "34.80" → "34.80 %"; vacío si no hay margen. Sirve para el del carrito y para el del backend.
export function formatMargin(margen: string | null) {
  return margen === null ? "" : `${margen} %`;
}
