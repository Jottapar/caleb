// Lista fija de unidades de medida, agrupadas por familia (reglas en "02. Reglas del Negocio",
// «Unidades de medida»). El backend tiene las mismas abreviaturas y es quien valida; aqui va
// ademas como se muestra cada una, para que «mg» y «ml» no se confundan.
//   abreviatura → lo que se guarda y viaja a la API ("l")
//   simbolo     → como se ve en pantalla ("L": la «l» minuscula se confunde con el 1)
export const UNIT_FAMILIES = [
  {
    familia: "Peso",
    unidades: [
      { abreviatura: "mg", simbolo: "mg", nombre: "Miligramo", plural: "Miligramos" },
      { abreviatura: "g", simbolo: "g", nombre: "Gramo", plural: "Gramos" },
      { abreviatura: "kg", simbolo: "kg", nombre: "Kilogramo", plural: "Kilogramos" },
      { abreviatura: "lb", simbolo: "lb", nombre: "Libra", plural: "Libras" },
    ],
  },
  {
    familia: "Volumen",
    unidades: [
      { abreviatura: "ml", simbolo: "ml", nombre: "Mililitro", plural: "Mililitros" },
      { abreviatura: "l", simbolo: "L", nombre: "Litro", plural: "Litros" },
    ],
  },
  {
    familia: "Longitud",
    unidades: [
      { abreviatura: "cm", simbolo: "cm", nombre: "Centímetro", plural: "Centímetros" },
      { abreviatura: "m", simbolo: "m", nombre: "Metro", plural: "Metros" },
    ],
  },
  {
    familia: "Unidad",
    unidades: [{ abreviatura: "und", simbolo: "und", nombre: "Unidad", plural: "Unidades" }],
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
