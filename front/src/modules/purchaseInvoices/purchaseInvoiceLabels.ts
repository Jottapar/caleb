import { formatQuantity } from "../../shared/lib/formatters";
import { PRESENTATION, unitSymbol } from "../../shared/lib/units";
import { boughtByPackage, type Item } from "../items";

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

// "50.0000" en "kg" → "50 kg"; en presentaciones, cuántas fueron: "12 presentaciones",
// "1 presentación". La línea no guarda cuánto traía cada presentación, solo cuántas fueron.
// Lo usan el detalle (historia 8i) y el aviso de producto repetido al escanear (historia 8f).
export function quantityLabel(cantidad: string, unidad: string) {
  if (unidad === PRESENTATION) {
    return `${formatQuantity(cantidad)} ${Number(cantidad) === 1 ? "presentación" : "presentaciones"}`;
  }
  return `${formatQuantity(cantidad)} ${unitSymbol(unidad)}`;
}

// Solo para mostrar mientras se arma o se corrige la compra: el total que vale lo calcula el
// backend. Redondea a centavos, como el backend redondea cada línea.
export function lineTotal(linea: { cantidad: string; costoUnitario: string }) {
  return (
    Math.round(Number(linea.cantidad) * Number(linea.costoUnitario) * 100) / 100
  );
}

// La línea va fija en cómo se compra el producto (historia 8c): en presentaciones si se compra
// por empaque («12 botellas»), o en su unidad si se compra por medida («25 kg»). No se elige.
// La usan registrar una compra y corregir sus líneas (historia 8n).
export function purchaseUnit(product: Pick<Item, "presentacion" | "contenido" | "unidad">) {
  return boughtByPackage(product) ? PRESENTATION : product.unidad;
}

// Una compra está pagada cuando ya no debe nada (historia 9b). No se guarda: se deduce de la deuda
// que manda el backend. `saldo` llega como texto ("0.00"): se pasa a número para compararlo con 0.
// La usan la columna «Pago» y el filtro de estado de pago (historia 9e) de Cuentas por pagar.
// Se compara con `<=` y no con `===`: si por un error la deuda llegara negativa (se pagó de más),
// la compra tampoco debe nada, y no debe ofrecer un «Abono» que el backend siempre rechazaría.
export function isPaid(compra: { saldo: string }) {
  return Number(compra.saldo) <= 0;
}
