import type { ExpensePayable } from "../expenses";
import type { ItemCreate } from "../items";

// Tal como lo devuelve POST /purchase-invoices (PurchaseInvoiceRead en el backend)
export type PurchaseInvoice = {
  id: number;
  tercero_id: number;
  proveedor_nombre: string; // el nombre actual del proveedor, también si está eliminado
  proveedor_cuenta: SupplierAccount | null; // null si el proveedor no tiene cuenta (historia 9f)
  numero_documento: string; // "FAC-100", o el consecutivo "FCC0001" si no se escribió
  fecha: string; // "2026-12-14": la pone el backend (hoy en Colombia)
  condicion: string; // contado, credito
  fecha_vencimiento: string;
  estado: string; // emitido, anulado
  subtotal: string;
  impuestos_total: string;
  total: string;
  notas: string;
  pagado: string; // la suma de los pagos activos (historia 9c); la calcula el backend
  saldo: string; // la deuda (historia 9): el total menos los pagos activos; la calcula el backend
  vencida: boolean; // todavía debe y su vencimiento ya pasó (historia 9g); la calcula el backend
  pagos: PurchaseInvoicePayment[]; // los activos, del más viejo al más nuevo (historia 9c)
  lineas: PurchaseInvoiceItem[];
  created_at: string; // → "2026-12-05T15:00:00Z": cuándo se registró (historia 9i)
};

// Una fila de Cuentas por pagar (historia 9i): una compra o un gasto a crédito, con lo que la tabla
// y los filtros necesitan. Los dos llegan con nombres distintos (proveedor_nombre/tercero_nombre,
// total/monto) y la página los pasa a esta forma.
export type PayableRow = {
  key: string; // → "compra-1", "gasto-1": los id se repiten entre compras y gastos
  tipo: "Compra" | "Gasto";
  nombre: string; // el proveedor o el acreedor
  numero_documento: string;
  fecha: string;
  fecha_vencimiento: string;
  total: string;
  saldo: string;
  vencida: boolean; // la de la compra (9g) o el `vencido` del gasto (9k); los calcula el backend
  created_at: string;
  compra: PurchaseInvoice | null; // null en un gasto
  gasto: ExpensePayable | null; // null en una compra; un gasto pendiente lleva «Abono» (historia 9j)
};

// Un pago activo de la compra, para su resumen de pago (historia 9c)
export type PurchaseInvoicePayment = {
  id: number; // para quitarlo desde el resumen (historia 9o)
  fecha: string;
  monto: string;
  falta: string; // lo que quedaba por pagar justo después de este pago; lo calcula el backend
  // Historia 9f: copias en texto. medio → "Efectivo", "Bancolombia" o "Sin registrar"
  medio: string;
  numero_cuenta: string; // "" si no se pagó desde la cuenta del proveedor
  referencia: string; // "" si no se escribió
};

// La cuenta bancaria del proveedor, para ofrecerla al abonar (historia 9f)
export type SupplierAccount = {
  banco: string; // el nombre del banco → "Bancolombia"
  numero_cuenta: string;
};

// Un ítem de la compra, con el nombre y el costo copiados al comprar
export type PurchaseInvoiceItem = {
  id: number;
  item_id: number;
  descripcion: string;
  cantidad: string; // "50.0000", en la unidad de la línea
  unidad: string; // "kg", "g"... o "presentacion"
  costo_unitario: string; // antes de impuesto, por la unidad de la línea
  total_linea: string;
};

// Un producto o insumo creado desde la compra (historia 8g): se guarda con la compra, en la
// misma petición. No lleva cantidad inicial: lo que entra es la cantidad de la línea.
// Lo que se tiene hoy no viaja con el ítem: va en la línea de la compra
export type PurchaseInvoiceNewItem = Omit<ItemCreate, "cantidad_inicial" | "unidad_inicial">;

// Una línea del carrito de la compra, tal como se escribió (cantidad y costo en la unidad de la
// línea). La conversión a la unidad del producto la hace el backend.
export type PurchaseInvoiceCartLine = {
  // Negativo si es un ítem nuevo de esta compra, que todavía no tiene id: -1 es el primero de
  // `itemsNuevos`, -2 el segundo… (ver useCreatePurchaseInvoice)
  itemId: number;
  nombre: string;
  cantidad: string;
  unidad: string; // "kg", "g"... o "presentacion"
  costoUnitario: string;
};

export type PurchaseInvoiceCreate = {
  terceroId: number;
  numeroDocumento: string; // "" = el backend pone el consecutivo FCC
  condicion: string;
  fechaVencimiento: string; // solo se envía si es a crédito
  notas: string;
  impuestosTotal: string;
  lineas: PurchaseInvoiceCartLine[];
  itemsNuevos: PurchaseInvoiceNewItem[];
};

// Lo que se corrige del encabezado de una compra (historia 8d): PATCH /purchase-invoices/{id}.
// El número de factura no va: no se edita. Las líneas y el impuesto (historia 8n) van siempre:
// si llegan iguales, el backend no rehace nada.
export type PurchaseInvoiceUpdate = {
  tercero_id: number;
  notas: string;
  impuestos_total: string;
  lineas: {
    item_id: number;
    cantidad: string; // en la unidad de la línea
    unidad: string;
    costo_unitario: string;
  }[];
  condicion: string; // contado, credito (historia 8o)
  fecha_vencimiento?: string; // "2027-01-15"; solo se envía a crédito
};
