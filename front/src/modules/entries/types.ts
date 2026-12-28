// Lo que recibe POST /entries (EntryCreate en el backend)
export type EntryCreate = {
  tipo_entrada_id: number;
  fecha: string; // → "2026-12-01"
  monto: string; // → "10000000": solo dígitos, como lo escribió el usuario
  medio: string; // → "Efectivo" o el nombre de un banco
  descripcion: string;
  referencia: string;
};

// Tal como lo devuelve GET /entries (EntryRead en el backend)
export type Entry = {
  id: number;
  tipo_entrada_id: number;
  tipo_entrada_nombre: string; // → "Préstamo"
  fecha: string; // → "2026-12-01"
  monto: string; // → "10000000.00"
  medio: string;
  descripcion: string;
  referencia: string;
};
