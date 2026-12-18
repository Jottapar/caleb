// Tal como lo devuelve GET/POST /receipts (ReceiptRead en el backend)
export type ReceiptItemLine = {
  id: number;
  item_id: number;
  descripcion: string;
  cantidad: string;
  precio_unitario: string;
  costo_unitario: string; // → "63.3333": copia del costo de una unidad al vender (historia 4j)
  costo_total: string; // costo_unitario × cantidad, calculado por el backend
  margen: string | null; // → "34.80" (%); null si el precio es 0
  impuesto_porcentaje: string;
  total_linea: string;
};

// Una ficha técnica vendida en el recibo (recibo_lineas_fichas en el backend)
export type ReceiptSheetLine = {
  id: number;
  ficha_tecnica_id: number;
  descripcion: string;
  cantidad: string;
  precio_unitario: string;
  costo_unitario: string; // → "63.3333": copia del costo de una unidad al vender (historia 4j)
  costo_total: string; // costo_unitario × cantidad, calculado por el backend
  margen: string | null; // → "34.80" (%); null si el precio es 0
  impuesto_porcentaje: string;
  total_linea: string;
};

// Un pago activo del recibo, para su resumen de pago (historia 5c)
export type ReceiptPayment = {
  fecha: string;
  monto: string;
  falta: string; // lo que quedaba por pagar justo después de este pago, calculado por el backend
  // Historia 6b: copias en texto. medio → "Efectivo", "Bancolombia" o "Sin registrar"
  medio: string;
  numero_cuenta: string; // "" si no se pagó desde la cuenta del cliente
  referencia: string; // "" si no se escribió
};

// La cuenta bancaria del cliente del recibo, para ofrecerla al abonar (historia 6b)
export type ClientAccount = {
  banco: string; // → "Bancolombia"
  numero_cuenta: string;
};

export type Receipt = {
  id: number;
  tercero_id: number;
  cliente_nombre: string; // → "Carlos" (se conserva aunque el cliente se elimine)
  // Los datos actuales del cliente, aunque se haya eliminado (historia 4k)
  cliente_documento: string;
  cliente_email: string;
  cliente_telefono: string;
  cliente_direccion: string;
  cliente_cuenta: ClientAccount | null; // null si el cliente no tiene cuenta
  numero: string;
  fecha: string;
  condicion: string;
  fecha_vencimiento: string;
  estado: string;
  subtotal: string;
  impuestos_total: string;
  total: string;
  costo_total: string; // suma del costo de las líneas (historia 4j)
  margen: string | null; // con el subtotal y el costo total; null si el subtotal es 0
  notas: string;
  pagado: string; // suma de los pagos activos, calculada por el backend (historia 5c)
  saldo: string;
  // Lo calcula el backend (historia 5g): emitido, debe y su vencimiento ya pasó
  vencido: boolean;
  pagos: ReceiptPayment[]; // los activos, del más viejo al más nuevo (historia 5c)
  lineas: ReceiptItemLine[];
  lineas_fichas: ReceiptSheetLine[];
};

// Una línea del carrito: un producto o una ficha técnica. El tipo (`kind`) hace falta porque un
// producto y una ficha pueden tener el mismo id.
export type ReceiptCartLine = {
  kind: "item" | "sheet";
  id: number;
  nombre: string;
  cantidad: string;
  // La unidad de venta del producto al agregarlo ("presentacion", "m"); "" en una ficha (historia 3y)
  unidad: string;
  precio: string; // → "5000.00": antes de impuesto; empieza con el precio de venta y se puede cambiar
};
