/** Todos los importes se guardan en céntimos (enteros) para evitar errores de coma flotante. */

export type CategoryGroup = 'necesidad' | 'estilo' | 'ingreso';

export interface Category {
  id: string;
  name: string;
  group: CategoryGroup;
  emoji: string;
  builtin?: boolean;
}

export type AccountType = 'corriente' | 'efectivo' | 'ahorro' | 'tarjeta';

/** Meta de ahorro ("cajita"): una cuenta de ahorro con objetivo. */
export interface GoalMeta {
  emoji: string;
  target: number; // céntimos, en la moneda de la cuenta
  targetDate?: string; // 'YYYY-MM-DD'
  createdAt: string;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  currency: string; // código ISO: MXN, USD, EUR…
  initialBalance: number; // céntimos
  goal?: GoalMeta; // si existe, la cuenta es una meta de ahorro
}

export type TxType = 'gasto' | 'ingreso' | 'transferencia' | 'inversion';

export interface Transaction {
  id: string;
  date: string; // 'YYYY-MM-DD'
  type: TxType;
  amount: number; // céntimos, en la moneda de la cuenta ORIGEN, siempre positivo
  /** Importe recibido en destino cuando la moneda difiere (transferencias/inversiones). */
  amountTo?: number;
  accountId: string; // cuenta origen
  toAccountId?: string; // destino (transferencias)
  categoryId?: string; // gastos e ingresos
  assetId?: string; // inversiones
  note?: string;
  recurrentId?: string; // si lo generó un pago domiciliado
}

export type AssetKind = 'acciones' | 'fondo' | 'cripto' | 'inmueble' | 'otro';

export interface Asset {
  id: string;
  name: string;
  kind: AssetKind;
  currency: string; // moneda en la que cotiza el activo
  currentValue: number; // céntimos (en su moneda), actualizado a mano
  valueUpdatedAt: string; // 'YYYY-MM-DD'
}

export interface Budget {
  id: string; // `default|${categoryId}`
  month: 'default';
  categoryId: string; // id de categoría o '_ahorro' (meta de ahorro e inversión)
  amount: number; // céntimos, en la moneda base
}

export type RecurrentFreq = 'mensual' | 'semanal' | 'anual';

/** Pago domiciliado: se registra solo cuando llega su fecha. */
export interface Recurrent {
  id: string;
  name: string;
  type: TxType;
  amount: number; // céntimos, moneda de la cuenta origen
  amountTo?: number; // para transferencias/inversiones entre monedas
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  assetId?: string;
  freq: RecurrentFreq;
  day: number; // mensual/anual: día del mes (1-31, se ajusta al último día si no existe)
  weekday: number; // semanal: 0=domingo … 6=sábado
  month: number; // anual: 1-12
  startDate: string; // primera fecha válida
  endDate?: string;
  active: boolean;
  lastPosted?: string; // fecha de la última ocurrencia registrada
}

export interface PanelItem {
  id: string;
  hidden?: boolean;
}

export interface Settings {
  id: 'app';
  currency: string; // moneda BASE (los totales y el plan se expresan aquí)
  /** Tipos de cambio manuales: 1 unidad de `code` = fx[code] unidades de la base. */
  fx: Record<string, number>;
  panelLayout?: PanelItem[];
  notifEnabled: boolean;
  createdAt: string;
}

export type Severity = 'info' | 'aviso' | 'critico';

export interface Insight {
  key: string; // única: `${ruleId}:${month}` (+ sufijos)
  ruleId: string;
  month: string; // 'YYYY-MM'
  severity: Severity;
  title: string;
  body: string;
  calc: string; // la fórmula exacta: transparencia total, sin IA
  createdAt: string;
  read: boolean;
  notified: boolean;
}
