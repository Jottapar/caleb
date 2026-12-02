// Lista fija de unidades de medida, agrupadas por familia (reglas en "02. Reglas del Negocio",
// «Unidades de medida»). El backend tiene las mismas abreviaturas y es quien valida; aqui va
// ademas el nombre completo, para que «mg» y «ml» no se confundan en la lista desplegable.
export const UNIT_FAMILIES = [
  {
    familia: "Peso",
    unidades: [
      { abreviatura: "mg", nombre: "Miligramo" },
      { abreviatura: "g", nombre: "Gramo" },
      { abreviatura: "kg", nombre: "Kilogramo" },
      { abreviatura: "lb", nombre: "Libra" },
    ],
  },
  {
    familia: "Volumen",
    unidades: [
      { abreviatura: "ml", nombre: "Mililitro" },
      { abreviatura: "l", nombre: "Litro" },
    ],
  },
  {
    familia: "Longitud",
    unidades: [
      { abreviatura: "cm", nombre: "Centímetro" },
      { abreviatura: "m", nombre: "Metro" },
    ],
  },
  {
    familia: "Unidad",
    unidades: [{ abreviatura: "und", nombre: "Unidad" }],
  },
];
