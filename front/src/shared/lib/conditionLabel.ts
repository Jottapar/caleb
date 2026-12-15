// Cómo se escribe en pantalla la condición de un recibo o una compra. En la base el valor sigue
// siendo `contado`/`credito`; solo cambia lo que el usuario lee. Un valor desconocido se muestra
// tal cual.
const CONDICION_LABEL: Record<string, string> = {
  contado: "Contado",
  credito: "Crédito",
};

// "credito" → "Crédito"
export function condicionLabel(condicion: string) {
  return CONDICION_LABEL[condicion] ?? condicion;
}
