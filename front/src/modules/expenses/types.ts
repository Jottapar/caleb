// Lo que se envia a POST /expenses (ExpenseCreate en el backend)
export type ExpenseCreate = {
  tipo_gasto_id: number;
  tercero_id: number;
  numero_documento: string;
  descripcion: string;
  monto: string; // → "200000": texto, como lo escribio el usuario; el backend lo vuelve decimal
  fecha: string; // → "2026-12-01"
  condicion: string; // contado o credito
  fecha_vencimiento?: string; // → "2026-12-31"; solo se envía a crédito
};

// Tal como lo devuelve GET /expenses (ExpenseRead en el backend)
export type Expense = {
  id: number;
  tipo_gasto_id: number;
  tipo_gasto_nombre: string; // → "Marketing"
  tercero_id: number;
  tercero_nombre: string; // el nombre actual del acreedor, también si está eliminado
  numero_documento: string;
  descripcion: string;
  monto: string; // → "200000.00": decimal como texto
  fecha: string; // → "2026-12-01"
  condicion: string; // contado o credito
  fecha_vencimiento: string;
  adjunto_ruta: string; // la ruta del documento en el bucket; "" si no tiene
};

// Un gasto a crédito tal como lo devuelve GET /expenses/accounts-payable (ExpensePayableRead en el
// backend, historia 9i): el gasto con lo pagado y la deuda, calculados por el backend
export type ExpensePayable = Expense & {
  pagado: string; // → "300000.00": la suma de los pagos activos
  saldo: string; // → "500000.00": la deuda, el monto menos lo pagado
  created_at: string; // → "2026-12-05T15:00:00Z": cuándo se registró, para desempatar el orden
  // La cuenta del acreedor, para ofrecerla al abonar (historia 9j). null si no tiene
  acreedor_cuenta: { banco: string; numero_cuenta: string } | null;
  pagos: ExpensePayablePayment[]; // los activos, del más viejo al más nuevo (historia 9m)
  vencido: boolean; // todavía debe y su vencimiento ya pasó (historia 9k); lo calcula el backend
};

// Un abono activo del gasto, para su resumen de pago (historia 9m). Lo que falta lo calcula el
// backend. medio → "Efectivo", "Bancolombia"; numero_cuenta "" si no se pagó desde la cuenta
export type ExpensePayablePayment = {
  id: number; // para quitarlo desde el resumen (historia 9o)
  fecha: string;
  monto: string;
  falta: string;
  medio: string;
  numero_cuenta: string;
  referencia: string;
};

// Lo que se envia a PATCH /expenses/{id} (ExpenseUpdate en el backend, historia 10c). El numero de
// factura y la condicion no van: el gasto queda como se creo. El vencimiento, solo a credito.
export type ExpenseUpdate = Pick<
  ExpenseCreate,
  "tipo_gasto_id" | "tercero_id" | "descripcion" | "monto" | "fecha" | "fecha_vencimiento"
>;
