// Lo que se envia a POST /expenses (ExpenseCreate en el backend)
export type ExpenseCreate = {
  tipo_gasto_id: number;
  tercero_id: number;
  numero_documento: string;
  descripcion: string;
  monto: string; // → "200000": texto, como lo escribio el usuario; el backend lo vuelve decimal
  fecha: string; // → "2026-12-01"
};
