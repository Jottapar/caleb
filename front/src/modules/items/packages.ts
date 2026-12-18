import { PRESENTATION, unitSymbol } from "../../shared/lib/units";
import type { Item } from "./types";

// El nombre del empaque con que se compra un producto (decisión del 2026-12-17). Es texto libre:
// las sugerencias solo ahorran escribir, y no entra en ningún cálculo.
export const PACKAGE_SUGGESTIONS = [
  "botella",
  "frasco",
  "bolsa",
  "caja",
  "paquete",
  "rollo",
  "bulto",
  "galón",
];

// Lo que pasa con la tilde de la última sílaba al agregar «es»: galón → galones
const WITHOUT_ACCENT: Record<string, string> = { á: "a", é: "e", í: "i", ó: "o", ú: "u" };

// El plural para las frases del formulario: botella → botellas, galón → galones, lápiz → lápices.
// Es la regla general del español, no un diccionario. Con varias palabras («bolsa grande») no se
// sabe cuáles cambian, así que se deja como está.
export function pluralize(word: string) {
  const palabra = word.trim();
  if (palabra === "" || palabra.includes(" ")) {
    return palabra;
  }
  const ultima = palabra.slice(-1).toLowerCase();
  if ("aeiouáéíóú".includes(ultima)) {
    return `${palabra}s`;
  }
  if (ultima === "z") {
    return `${palabra.slice(0, -1)}ces`;
  }
  const sinTilde = palabra.replace(
    /[áéíóú](?=[^aeiouáéíóú]*$)/,
    (vocal) => WITHOUT_ACCENT[vocal],
  );
  return `${sinTilde}es`;
}

// Se compra por empaque si tiene nombre de empaque o su contenido no es 1; si no, por su medida
// (los de antes quedan sin nombre, para completarlo). La misma regla del backend.
export function boughtByPackage(item: Pick<Item, "presentacion" | "contenido">) {
  return item.presentacion !== "" || Number(item.contenido) !== 1;
}

// Cómo se nombra lo que se compra: el empaque («rollo», «rollos» con `plural`) o el símbolo de su
// unidad («kg»). Un empaque sin nombre (de antes) se dice «presentación».
export function purchaseUnitLabel(
  item: Pick<Item, "presentacion" | "contenido" | "unidad">,
  plural = false,
) {
  if (!boughtByPackage(item)) {
    return unitSymbol(item.unidad);
  }
  const nombre = item.presentacion || "presentación";
  return plural ? pluralize(nombre) : nombre;
}

// Cómo se nombra la unidad en que se vende un producto (historia 3y): su empaque («botella», o
// «botellas» con `plural`) o el símbolo de su unidad («m», «lb»). Un producto vendido por empaque
// sin nombre de empaque (de antes) se dice «presentación».
export function saleUnitLabel(
  item: Pick<Item, "unidad_venta" | "presentacion">,
  plural = false,
) {
  if (item.unidad_venta !== PRESENTATION) {
    return unitSymbol(item.unidad_venta);
  }
  const nombre = item.presentacion || "presentación";
  return plural ? pluralize(nombre) : nombre;
}
