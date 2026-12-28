// Tal como lo devuelve GET /entry-types (EntryTypeRead en el backend)
export type EntryType = {
  id: number;
  nombre: string;
  activo: boolean;
};
