// Sin "ambos": quien es dos cosas (cliente y proveedor, proveedor y acreedor) se registra una vez
// con cada tipo. El acreedor es a quien se le paga un gasto, no mercancía (historia 2m).
export type ThirdPartyType = "cliente" | "proveedor" | "acreedor";

export type AccountType = "ahorros" | "corriente";

// Tal como lo devuelve GET /banks (BankRead en el backend)
export type Bank = {
  id: number;
  nombre: string;
};

// La cuenta como la devuelve la API, con el nombre del banco ya resuelto
export type BankAccount = {
  banco_id: number;
  banco_nombre: string; // → "Bancolombia"
  tipo_cuenta: AccountType;
  numero_cuenta: string; // texto, no numero: puede empezar por cero
};

// La cuenta como se envia al crear o editar: los tres campos van juntos
export type BankAccountData = {
  banco_id: number;
  tipo_cuenta: AccountType;
  numero_cuenta: string;
};

// Tal como lo devuelve GET /third-parties (ThirdPartyRead en el backend)
export type ThirdParty = {
  id: number;
  tipo: ThirdPartyType;
  nombre: string;
  documento: string;
  email: string;
  telefono: string;
  direccion: string;
  activo: boolean;
  cuenta_bancaria: BankAccount | null;
};

export type ThirdPartyCreate = {
  tipo: ThirdPartyType;
  nombre: string;
  documento: string;
  email: string;
  telefono: string;
  direccion: string;
  // null: sin cuenta. Al editar, null borra la cuenta que hubiera.
  cuenta_bancaria: BankAccountData | null;
};

// Una pagina de la lista de terceros (historia 2q): los de esta pagina y cuantos hay en total
// con los filtros puestos. → { items: [...10 terceros], total: 23 }
export type ThirdPartyPage = {
  items: ThirdParty[];
  total: number;
};
