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
