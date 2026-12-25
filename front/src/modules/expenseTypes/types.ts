// Tal como lo devuelve GET /expense-types (ExpenseTypeRead en el backend)
export type ExpenseType = {
  id: number;
  nombre: string;
  activo: boolean;
};
