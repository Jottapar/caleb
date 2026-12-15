// Cómo se escribe en pantalla el estado de una compra. En la base sigue siendo `emitido`/`anulado`;
// solo cambia lo que el usuario lee. En femenino («la compra»), por eso no se comparte con recibos.

const ESTADO_LABEL: Record<string, string> = {
  emitido: "Activa",
  anulado: "Cancelada",
};

// "anulado" → "Cancelada". Un valor desconocido se muestra tal cual.
export function estadoLabel(estado: string) {
  return ESTADO_LABEL[estado] ?? estado;
}

// Verde para una compra activa, rojo para una cancelada, para que se note de un vistazo.
export function estadoColor(estado: string) {
  return estado === "anulado" ? "red" : "green";
}
