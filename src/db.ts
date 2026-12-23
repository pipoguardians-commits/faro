import Dexie, { type Table } from 'dexie';
import type {
  Account, Asset, Budget, Category, Insight, Recurrent, Settings, Transaction,
} from './types';
import { toISO, todayISO } from './lib/dates';
import { defaultFx } from './lib/fx';

class FaroDB extends Dexie {
  settings!: Table<Settings, string>;
  accounts!: Table<Account, string>;
  categories!: Table<Category, string>;
  transactions!: Table<Transaction, string>;
  budgets!: Table<Budget, string>;
  assets!: Table<Asset, string>;
  insights!: Table<Insight, string>;
  recurrents!: Table<Recurrent, string>;

  constructor() {
    super('faroDB');
    this.version(1).stores({
      settings: 'id',
      accounts: 'id',
      categories: 'id, group',
      transactions: 'id, date, type, accountId, categoryId, assetId',
      budgets: 'id, categoryId',
      assets: 'id',
      insights: 'key, month, ruleId',
    });
    this.version(2).stores({
      settings: 'id',
      accounts: 'id',
      categories: 'id, group',
      transactions: 'id, date, type, accountId, categoryId, assetId, recurrentId',
      budgets: 'id, categoryId',
      assets: 'id',
      insights: 'key, month, ruleId',
      recurrents: 'id',
    }).upgrade(async (tx) => {
      const s = await tx.table('settings').get('app');
      const base = (s?.currency as string) ?? 'MXN';
      if (s) await tx.table('settings').update('app', { fx: defaultFx(base) });
      await tx.table('accounts').toCollection().modify((a: Account) => {
        if (!a.currency) a.currency = base;
      });
      await tx.table('assets').toCollection().modify((x: Asset) => {
        if (!x.currency) x.currency = base;
      });
    });
    this.on('populate', (tx) => {
      tx.table('settings').add(defaultSettings());
      tx.table('accounts').bulkAdd(defaultAccounts('MXN'));
      tx.table('categories').bulkAdd(defaultCategories());
    });
  }
}

export const db = new FaroDB();

export const uid = () => crypto.randomUUID();

function defaultSettings(): Settings {
  return { id: 'app', currency: 'MXN', fx: defaultFx('MXN'), notifEnabled: false, createdAt: todayISO() };
}

function defaultAccounts(currency: string): Account[] {
  return [
    { id: 'acc-corriente', name: 'Cuenta principal', type: 'corriente', currency, initialBalance: 0 },
    { id: 'acc-efectivo', name: 'Efectivo', type: 'efectivo', currency, initialBalance: 0 },
    { id: 'acc-ahorro', name: 'Ahorro', type: 'ahorro', currency, initialBalance: 0 },
  ];
}

function defaultCategories(): Category[] {
  return [
    { id: 'cat-vivienda', name: 'Vivienda', group: 'necesidad', emoji: '🏠', builtin: true },
    { id: 'cat-alimentacion', name: 'Alimentación', group: 'necesidad', emoji: '🛒', builtin: true },
    { id: 'cat-transporte', name: 'Transporte', group: 'necesidad', emoji: '🚌', builtin: true },
    { id: 'cat-salud', name: 'Salud', group: 'necesidad', emoji: '🩺', builtin: true },
    { id: 'cat-servicios', name: 'Servicios', group: 'necesidad', emoji: '💡', builtin: true },
    { id: 'cat-educacion', name: 'Educación', group: 'necesidad', emoji: '📚', builtin: true },
    { id: 'cat-restaurantes', name: 'Restaurantes', group: 'estilo', emoji: '🍽️', builtin: true },
    { id: 'cat-ocio', name: 'Ocio', group: 'estilo', emoji: '🎬', builtin: true },
    { id: 'cat-compras', name: 'Compras', group: 'estilo', emoji: '🛍️', builtin: true },
    { id: 'cat-suscripciones', name: 'Suscripciones', group: 'estilo', emoji: '📺', builtin: true },
    { id: 'cat-viajes', name: 'Viajes', group: 'estilo', emoji: '✈️', builtin: true },
    { id: 'cat-otros', name: 'Otros gastos', group: 'estilo', emoji: '✨', builtin: true },
    { id: 'cat-nomina', name: 'Nómina', group: 'ingreso', emoji: '💼', builtin: true },
    { id: 'cat-extras', name: 'Ingresos extra', group: 'ingreso', emoji: '💶', builtin: true },
  ];
}

/** Meta de ahorro e inversión: pseudocategoría dentro del plan mensual. */
export const SAVINGS_BUDGET_ID = '_ahorro';

// ---------------------------------------------------------------------------
// Exportar / importar copia de seguridad
// ---------------------------------------------------------------------------

export async function exportData(): Promise<string> {
  const [settings, accounts, categories, transactions, budgets, assets, recurrents] = await Promise.all([
    db.settings.toArray(), db.accounts.toArray(), db.categories.toArray(),
    db.transactions.toArray(), db.budgets.toArray(), db.assets.toArray(), db.recurrents.toArray(),
  ]);
  return JSON.stringify(
    { app: 'faro', version: 2, exportedAt: new Date().toISOString(), settings, accounts, categories, transactions, budgets, assets, recurrents },
    null, 2,
  );
}

export async function importData(json: string): Promise<void> {
  const data = JSON.parse(json);
  if (data?.app !== 'faro' || !Array.isArray(data.transactions)) {
    throw new Error('El archivo no parece una copia de seguridad de Faro.');
  }
  const tables = [db.settings, db.accounts, db.categories, db.transactions, db.budgets, db.assets, db.insights, db.recurrents];
  await db.transaction('rw', tables, async () => {
    await Promise.all(tables.map((t) => t.clear()));
    const settings = (data.settings ?? [defaultSettings()]).map((s: Settings) => ({
      ...s,
      fx: s.fx ?? defaultFx(s.currency ?? 'MXN'),
    }));
    const base = settings[0]?.currency ?? 'MXN';
    await db.settings.bulkAdd(settings);
    await db.accounts.bulkAdd((data.accounts ?? []).map((a: Account) => ({ ...a, currency: a.currency ?? base })));
    await db.categories.bulkAdd(data.categories ?? []);
    await db.transactions.bulkAdd(data.transactions ?? []);
    await db.budgets.bulkAdd(data.budgets ?? []);
    await db.assets.bulkAdd((data.assets ?? []).map((x: Asset) => ({ ...x, currency: x.currency ?? base })));
    await db.recurrents.bulkAdd(data.recurrents ?? []);
  });
}

export async function wipeAllData(): Promise<void> {
  await db.delete();
  location.reload();
}

// ---------------------------------------------------------------------------
// Datos de ejemplo (deterministas) para explorar la app · base MXN
// ---------------------------------------------------------------------------

const e = (units: number) => Math.round(units * 100);

export async function seedDemoData(): Promise<void> {
  let s = 42;
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const vary = (base: number, spread: number) => e(base + (rnd() * 2 - 1) * spread);

  const now = new Date();
  const today = todayISO();
  const txs: Transaction[] = [];
  const fondoId = 'asset-fondo';
  const etfId = 'asset-sp500';

  const add = (d: Date, t: Omit<Transaction, 'id' | 'date'>) => {
    if (d > now) return;
    txs.push({ id: uid(), date: toISO(d), ...t });
  };

  for (let back = 3; back >= 0; back--) {
    const y = now.getFullYear();
    const m = now.getMonth() - back;
    const day = (dd: number) => new Date(y, m, dd);

    add(day(1), { type: 'ingreso', amount: e(18500), accountId: 'acc-corriente', categoryId: 'cat-nomina', note: 'Nómina', recurrentId: 'rec-nomina' });
    add(day(1), { type: 'gasto', amount: e(7500), accountId: 'acc-corriente', categoryId: 'cat-vivienda', note: 'Renta', recurrentId: 'rec-renta' });
    add(day(2), { type: 'gasto', amount: vary(430, 90), accountId: 'acc-corriente', categoryId: 'cat-servicios', note: 'Luz (CFE)' });
    add(day(3), { type: 'gasto', amount: e(599), accountId: 'acc-corriente', categoryId: 'cat-servicios', note: 'Internet', recurrentId: 'rec-internet' });
    add(day(3), { type: 'gasto', amount: e(549), accountId: 'acc-corriente', categoryId: 'cat-suscripciones', note: 'Gimnasio', recurrentId: 'rec-gym' });
    add(day(5), { type: 'transferencia', amount: e(1500), accountId: 'acc-corriente', toAccountId: 'acc-ahorro', note: 'Ahorro mensual', recurrentId: 'rec-ahorro' });
    add(day(5), { type: 'inversion', amount: e(2500), accountId: 'acc-corriente', assetId: fondoId, note: 'Aportación al fondo', recurrentId: 'rec-fondo' });
    add(day(6), { type: 'transferencia', amount: e(800), accountId: 'acc-corriente', toAccountId: 'acc-meta-vacaciones', note: 'Para vacaciones', recurrentId: 'rec-vacaciones' });
    add(day(8), { type: 'transferencia', amount: e(600), accountId: 'acc-corriente', toAccountId: 'acc-meta-iphone', note: 'Para el iPhone' });
    for (const dd of [4, 11, 18, 25]) {
      add(day(dd), { type: 'gasto', amount: vary(1120, 200), accountId: 'acc-corriente', categoryId: 'cat-alimentacion', note: 'Supermercado' });
    }
    add(day(7), { type: 'gasto', amount: e(300), accountId: 'acc-corriente', categoryId: 'cat-transporte', note: 'Tarjeta de transporte' });
    add(day(9), { type: 'gasto', amount: e(219), accountId: 'acc-corriente', categoryId: 'cat-suscripciones', note: 'Netflix', recurrentId: 'rec-netflix' });
    add(day(12), { type: 'gasto', amount: e(129), accountId: 'acc-corriente', categoryId: 'cat-suscripciones', note: 'Spotify', recurrentId: 'rec-spotify' });
    add(day(10), { type: 'gasto', amount: vary(420, 140), accountId: 'acc-corriente', categoryId: 'cat-restaurantes', note: 'Cena fuera' });
    add(day(20), { type: 'gasto', amount: vary(240, 90), accountId: 'acc-efectivo', categoryId: 'cat-restaurantes', note: 'Comida corrida' });
    add(day(15), { type: 'gasto', amount: vary(260, 110), accountId: 'acc-corriente', categoryId: 'cat-ocio', note: 'Cine' });
    add(day(22), { type: 'gasto', amount: vary(520, 240), accountId: 'acc-corriente', categoryId: 'cat-compras', note: 'Compras varias' });

    if (back === 2) {
      add(day(14), { type: 'ingreso', amount: e(1200), accountId: 'acc-corriente', categoryId: 'cat-extras', note: 'Venta segunda mano' });
      add(day(16), { type: 'inversion', amount: e(100), accountId: 'acc-usd', assetId: etfId, note: 'Compra ETF' });
    }
    if (back === 1) {
      add(day(19), { type: 'gasto', amount: e(3899), accountId: 'acc-corriente', categoryId: 'cat-compras', note: 'Zapatillas running' });
    }
  }

  const accounts: Account[] = [
    { id: 'acc-corriente', name: 'Cuenta Nómina', type: 'corriente', currency: 'MXN', initialBalance: e(19500) },
    { id: 'acc-efectivo', name: 'Efectivo', type: 'efectivo', currency: 'MXN', initialBalance: e(1600) },
    { id: 'acc-ahorro', name: 'Ahorro', type: 'ahorro', currency: 'MXN', initialBalance: e(18000) },
    { id: 'acc-usd', name: 'Dólares', type: 'corriente', currency: 'USD', initialBalance: e(420) },
    {
      id: 'acc-meta-vacaciones', name: 'Vacaciones', type: 'ahorro', currency: 'MXN', initialBalance: 0,
      goal: { emoji: '🏖️', target: e(15000), targetDate: toISO(new Date(now.getFullYear(), now.getMonth() + 5, 15)), createdAt: toISO(new Date(now.getFullYear(), now.getMonth() - 3, 6)) },
    },
    {
      id: 'acc-meta-iphone', name: 'Nuevo iPhone', type: 'ahorro', currency: 'MXN', initialBalance: 0,
      goal: { emoji: '📱', target: e(26000), createdAt: toISO(new Date(now.getFullYear(), now.getMonth() - 3, 8)) },
    },
  ];

  const fondoInvertido = txs.filter((t) => t.assetId === fondoId).reduce((a, t) => a + t.amount, 0);
  const assets: Asset[] = [
    { id: fondoId, name: 'Fondo indexado global', kind: 'fondo', currency: 'MXN', currentValue: Math.round(fondoInvertido * 1.055), valueUpdatedAt: today },
    { id: etfId, name: 'ETF S&P 500', kind: 'fondo', currency: 'USD', currentValue: e(108), valueUpdatedAt: today },
  ];

  const budgets: Budget[] = [
    ['cat-vivienda', 8000], ['cat-alimentacion', 6000], ['cat-transporte', 700],
    ['cat-salud', 500], ['cat-servicios', 1300], ['cat-restaurantes', 1500],
    ['cat-ocio', 800], ['cat-compras', 1200], ['cat-suscripciones', 950],
    [SAVINGS_BUDGET_ID, 4800],
  ].map(([catId, units]) => ({
    id: `default|${catId}`, month: 'default' as const, categoryId: catId as string, amount: e(units as number),
  }));

  // Domiciliados coherentes con los movimientos ya sembrados:
  // lastPosted = la última ocurrencia que quedó registrada arriba.
  const start = toISO(new Date(now.getFullYear(), now.getMonth() - 3, 1));
  const lastFor = (day: number) => {
    const d = now.getDate() >= day
      ? new Date(now.getFullYear(), now.getMonth(), day)
      : new Date(now.getFullYear(), now.getMonth() - 1, day);
    return toISO(d);
  };
  const recBase = { freq: 'mensual' as const, weekday: 0, month: 1, startDate: start, active: true };
  const recurrents: Recurrent[] = [
    { id: 'rec-nomina', name: 'Nómina', type: 'ingreso', amount: e(18500), accountId: 'acc-corriente', categoryId: 'cat-nomina', ...recBase, day: 1, lastPosted: lastFor(1) },
    { id: 'rec-renta', name: 'Renta', type: 'gasto', amount: e(7500), accountId: 'acc-corriente', categoryId: 'cat-vivienda', ...recBase, day: 1, lastPosted: lastFor(1) },
    { id: 'rec-internet', name: 'Internet', type: 'gasto', amount: e(599), accountId: 'acc-corriente', categoryId: 'cat-servicios', ...recBase, day: 3, lastPosted: lastFor(3) },
    { id: 'rec-gym', name: 'Gimnasio', type: 'gasto', amount: e(549), accountId: 'acc-corriente', categoryId: 'cat-suscripciones', ...recBase, day: 3, lastPosted: lastFor(3) },
    { id: 'rec-ahorro', name: 'Ahorro mensual', type: 'transferencia', amount: e(1500), accountId: 'acc-corriente', toAccountId: 'acc-ahorro', ...recBase, day: 5, lastPosted: lastFor(5) },
    { id: 'rec-fondo', name: 'Aportación al fondo', type: 'inversion', amount: e(2500), accountId: 'acc-corriente', assetId: fondoId, ...recBase, day: 5, lastPosted: lastFor(5) },
    { id: 'rec-vacaciones', name: 'Para vacaciones', type: 'transferencia', amount: e(800), accountId: 'acc-corriente', toAccountId: 'acc-meta-vacaciones', ...recBase, day: 6, lastPosted: lastFor(6) },
    { id: 'rec-netflix', name: 'Netflix', type: 'gasto', amount: e(219), accountId: 'acc-corriente', categoryId: 'cat-suscripciones', ...recBase, day: 9, lastPosted: lastFor(9) },
    { id: 'rec-spotify', name: 'Spotify', type: 'gasto', amount: e(129), accountId: 'acc-corriente', categoryId: 'cat-suscripciones', ...recBase, day: 12, lastPosted: lastFor(12) },
  ];

  const tables = [db.settings, db.transactions, db.assets, db.budgets, db.accounts, db.insights, db.recurrents];
  await db.transaction('rw', tables, async () => {
    await Promise.all([db.transactions.clear(), db.assets.clear(), db.budgets.clear(), db.accounts.clear(), db.insights.clear(), db.recurrents.clear()]);
    await db.settings.update('app', { currency: 'MXN', fx: defaultFx('MXN') });
    await db.accounts.bulkAdd(accounts);
    await db.transactions.bulkAdd(txs);
    await db.assets.bulkAdd(assets);
    await db.budgets.bulkAdd(budgets);
    await db.recurrents.bulkAdd(recurrents);
  });
}
