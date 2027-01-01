// Tal como lo devuelve GET/POST /technical-sheets (TechnicalSheetRead en el backend)
export type TechnicalSheet = {
  id: number;
  codigo: string; // → "F0001", lo genera el backend
  nombre: string;
  precio_venta: string;
  impuesto_id: number;
  // Falso: no se ofrece en el recibo, solo va dentro de otras fichas (historia 7g)
  se_vende: boolean;
  activo: boolean;
  // La ruta de la imagen ('' si no tiene). Cambia con cada imagen nueva: es la version de la miniatura.
  imagen_ruta: string;
  costo: string; // calculado por el backend con los costos actuales, no se guarda
  costo_unidad: string; // el mismo costo con 4 decimales, como lo copia el recibo al vender
  insumos: SheetItemLine[];
  servicios: SheetServiceLine[];
  fichas: SheetChildLine[]; // las fichas que lleva dentro (un solo nivel)
};

export type SheetItemLine = {
  item_id: number;
  codigo: string;
  nombre: string;
  cantidad: string; // → "250.0000", en `unidad`
  unidad: string; // en la que se escribio la cantidad ("g")
  unidad_insumo: string; // en la que estan el costo y las existencias del insumo ("kg")
  // El costo de una unidad del insumo (costo / contenido, 4 decimales), en `unidad_insumo`.
  // No es el costo de todo el contenido: no se vuelve a multiplicar por el contenido.
  costo_unitario: string;
};

export type SheetServiceLine = {
  servicio_id: number;
  codigo: string;
  nombre: string;
  cantidad: string;
  costo_unitario: string;
};

export type SheetChildLine = {
  ficha_hija_id: number;
  codigo: string;
  nombre: string;
  cantidad: string; // cuanto de la hija lleva UNA unidad de la padre
  costo_unitario: string; // el costo actual de la hija, calculado con sus propias lineas
};

export type TechnicalSheetCreate = {
  nombre: string;
  impuesto_id: number;
  precio_venta: string;
  se_vende: boolean;
  insumos: { item_id: number; cantidad: string; unidad: string }[];
  servicios: { servicio_id: number; cantidad: string }[];
  fichas: { ficha_hija_id: number; cantidad: string }[];
};

// Lo minimo que la ventana necesita de un producto para ofrecerlo como insumo.
// Se declara aqui y no se importa `Item` para que technicalSheets no dependa de items.
// El selector de insumo que arma quien abre la ficha (historia 3aa): technicalSheets no depende
// de items. Recibe el insumo elegido (o null) y a quién avisar cuando se elige otro.
export type SupplyPicker = (
  selected: Supply | null,
  onSelect: (supply: Supply) => void,
) => import("react").ReactNode;

export type Supply = {
  id: number;
  codigo: string;
  nombre: string;
  costo_unidad: string; // el costo de una unidad (costo / contenido), calculado por el backend
  unidad: string; // en la que estan su costo y sus existencias ("kg")
};

// Una página de GET /technical-sheets (historia 7k): las fichas de esa página y cuántas hay en
// total con los filtros puestos. → { items: [...10 fichas], total: 23 }
export type TechnicalSheetPage = {
  items: TechnicalSheet[];
  total: number;
};
