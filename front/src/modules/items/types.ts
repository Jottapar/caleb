import type { TechnicalSheet } from "../technicalSheets";

// Tal como lo devuelve GET/POST /items (ItemRead en el backend)
export type Item = {
  id: number;
  codigo: string;
  // El código de barras del fabricante ('' si no tiene; historia 3v)
  codigo_fabricante: string;
  // La casilla «No trae código de barras» (historia 3w): el código o la casilla, nunca las dos
  sin_codigo_fabricante: boolean;
  nombre: string;
  unidad: string;
  // Cuanto trae el producto, en su unidad (250 ml), y lo que cuesta ese contenido ($19.000)
  contenido: string;
  // El nombre del empaque con que se compra ("botella"); "" si se compra por medida. Solo texto.
  presentacion: string;
  costo: string;
  // El costo de una unidad (1 ml = $76): lo calcula el backend, el front nunca divide
  costo_unidad: string;
  // Cómo se vende (historia 3y): "presentacion" (su empaque) o una unidad de su familia ("m")
  unidad_venta: string;
  // El costo de una unidad de venta (una botella = "25000.0000"): lo calcula el backend
  costo_unidad_venta: string;
  // El precio de una unidad de venta, como se escribió ($50.000 la botella)
  precio_venta: string;
  impuesto_id: number;
  se_vende: boolean;
  es_insumo: boolean;
  activo: boolean;
  // La ruta de la imagen ('' si no tiene). Cambia con cada imagen nueva: es la version de la miniatura.
  imagen_ruta: string;
  existencias: string;
  // Las existencias en lo que se compra ("2.00" rollos) y en lo que se vende ("100.00" m), con
  // dos decimales: las calcula el backend (historia 3y)
  existencias_compra: string;
  existencias_venta: string;
};

export type ItemCreate = {
  nombre: string;
  impuesto_id: number;
  unidad?: string;
  presentacion?: string;
  contenido: string;
  costo?: string;
  unidad_venta?: string;
  precio_venta?: string;
  cantidad_inicial?: string;
  // En qué viene la cantidad inicial: "presentacion" (12 botellas) o una unidad de la familia ("m").
  // Obligatoria: el backend no la supone.
  unidad_inicial: string;
  se_vende?: boolean;
  es_insumo?: boolean;
  codigo_fabricante?: string;
  sin_codigo_fabricante?: boolean;
};

export type ItemUpdate = {
  nombre?: string;
  presentacion?: string;
  contenido?: string;
  costo?: string;
  unidad_venta?: string;
  precio_venta?: string;
  impuesto_id?: number;
  se_vende?: boolean;
  es_insumo?: boolean;
  activo?: boolean;
  codigo_fabricante?: string;
  sin_codigo_fabricante?: boolean;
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

// Una página de la tabla de Productos o de Insumos (historia 3z): los de esta página y cuántos
// hay en total con los filtros puestos. → { items: [...10 ítems], total: 23 }
export type ItemPage = {
  items: Item[];
  total: number;
};
