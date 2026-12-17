// Lista fija de unidades de medida, agrupadas por familia (reglas en "02. Reglas del Negocio",
// «Unidades de medida»). El backend tiene las mismas abreviaturas y es quien valida; aqui va
// ademas como se muestra cada una, para que «mg» y «ml» no se confundan.
//   abreviatura → lo que se guarda y viaja a la API ("l")
//   valor       → cuanto vale en la mas pequeña de su familia (1 kg = 1.000.000 mg), igual que en el backend
//   simbolo     → como se ve en pantalla ("L": la «l» minuscula se confunde con el 1)
export const UNIT_FAMILIES = [
  {
    familia: "Peso",
    unidades: [
      { abreviatura: "mg", valor: 1, simbolo: "mg", nombre: "Miligramo", plural: "Miligramos" },
      { abreviatura: "g", valor: 1_000, simbolo: "g", nombre: "Gramo", plural: "Gramos" },
      { abreviatura: "kg", valor: 1_000_000, simbolo: "kg", nombre: "Kilogramo", plural: "Kilogramos" },
      { abreviatura: "lb", valor: 500_000, simbolo: "lb", nombre: "Libra", plural: "Libras" },
    ],
  },
  {
    familia: "Volumen",
    unidades: [
      { abreviatura: "ml", valor: 1, simbolo: "ml", nombre: "Mililitro", plural: "Mililitros" },
      { abreviatura: "l", valor: 1_000, simbolo: "L", nombre: "Litro", plural: "Litros" },
    ],
  },
  {
    familia: "Longitud",
    unidades: [
      { abreviatura: "cm", valor: 1, simbolo: "cm", nombre: "Centímetro", plural: "Centímetros" },
      { abreviatura: "m", valor: 100, simbolo: "m", nombre: "Metro", plural: "Metros" },
    ],
  },
  {
    familia: "Unidad",
    unidades: [{ abreviatura: "und", valor: 1, simbolo: "und", nombre: "Unidad", plural: "Unidades" }],
  },
];

const ALL_UNITS = UNIT_FAMILIES.flatMap(({ unidades }) => unidades);

// "l" → "L"  |  "kg" → "kg". Si llega una unidad que no está en la lista, se muestra tal cual.
export function unitSymbol(abreviatura: string) {
  return ALL_UNITS.find((unit) => unit.abreviatura === abreviatura)?.simbolo ?? abreviatura;
}

// "l" → "(L) Litros"  |  "kg" → "(kg) Kilogramos"
export function unitLabel(abreviatura: string) {
  const unit = ALL_UNITS.find((candidate) => candidate.abreviatura === abreviatura);
  return unit ? `(${unit.simbolo}) ${unit.plural}` : abreviatura;
}

// Las unidades de la misma familia que `abreviatura`: "kg" → mg, g, kg y lb.
// Si la unidad no está en la lista, no hay familia y se devuelve una lista vacía.
export function unitsOfFamily(abreviatura: string) {
  return (
    UNIT_FAMILIES.find(({ unidades }) =>
      unidades.some((unit) => unit.abreviatura === abreviatura),
    )?.unidades ?? []
  );
}

// Pasa una cantidad de una unidad a otra de su misma familia: (250, "g", "kg") → 0.25.
// Solo para mostrar el costo mientras se arma una ficha: el calculo que vale lo hace el backend.
export function convertQuantity(cantidad: number, de: string, a: string) {
  const origen = ALL_UNITS.find((unit) => unit.abreviatura === de);
  const destino = ALL_UNITS.find((unit) => unit.abreviatura === a);
  return origen && destino ? (cantidad * origen.valor) / destino.valor : cantidad;
}

// Una cantidad escrita en presentaciones: cuántas veces viene el contenido del producto («12 ×
// Shampoo 250 ml»). No está en la lista de unidades: solo la aceptan la línea de compra y la
// cantidad inicial de un producto, y el backend la convierte (decisiones del 2026-12-12 y 2026-12-17).
export const PRESENTATION = "presentacion";

// Cómo se nombra una unidad dentro de una frase: ("kg") → "kilogramo", ("kg", true) → "kilogramos".
// Si la unidad no está en la lista, se devuelve la abreviatura tal cual.
export function unitWord(abreviatura: string, plural = false) {
  const unit = ALL_UNITS.find((candidate) => candidate.abreviatura === abreviatura);
  if (!unit) {
    return abreviatura;
  }
  return (plural ? unit.plural : unit.nombre).toLowerCase();
}
