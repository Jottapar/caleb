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
