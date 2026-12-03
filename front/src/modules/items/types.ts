import type { TechnicalSheet } from "../technicalSheets";

// Tal como lo devuelve GET/POST /items (ItemRead en el backend)
export type Item = {
  id: number;
  codigo: string;
  nombre: string;
  unidad: string;
  // Cuanto trae el producto, en su unidad (250 ml), y lo que cuesta ese contenido ($19.000)
  contenido: string;
  costo: string;
  // El costo de una unidad (1 ml = $76): lo calcula el backend, el front nunca divide
  costo_unidad: string;
  precio_venta: string;
  impuesto_id: number;
  se_vende: boolean;
  es_insumo: boolean;
  activo: boolean;
  // La ruta de la imagen ('' si no tiene). Cambia con cada imagen nueva: es la version de la miniatura.
  imagen_ruta: string;
  existencias: string;
};

export type ItemCreate = {
  nombre: string;
  impuesto_id: number;
  codigo?: string;
  unidad?: string;
  contenido: string;
  costo?: string;
  precio_venta?: string;
  cantidad_inicial?: string;
  se_vende?: boolean;
  es_insumo?: boolean;
};

export type ItemUpdate = {
  nombre?: string;
  codigo?: string;
  contenido?: string;
  costo?: string;
  precio_venta?: string;
  impuesto_id?: number;
  se_vende?: boolean;
  es_insumo?: boolean;
  activo?: boolean;
};

export type StockCartLine = {
  itemId: number;
  nombre: string;
  unidad: string;
  cantidad: string;
};

// Una fila de la tabla de Productos: puede ser un producto o una ficha tecnica.
// `kind` dice cual es, y TypeScript deja leer los campos de cada uno solo despues de revisarlo.
export type ProductRow = { kind: "item"; item: Item } | { kind: "sheet"; sheet: TechnicalSheet };
