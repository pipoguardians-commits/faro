import { createContext, useContext } from 'react';
import { db } from '../db';

/** Lee todas las tablas de una vez: las pantallas comparten esta lectura y nunca pintan a medias. */
export async function readAll() {
  const [settings, accounts, txs, budgets, assets, categories, insights, recurrents] = await Promise.all([
    db.settings.get('app'), db.accounts.toArray(), db.transactions.toArray(), db.budgets.toArray(),
    db.assets.toArray(), db.categories.toArray(), db.insights.toArray(), db.recurrents.toArray(),
  ]);
  return { settings, accounts, txs, budgets, assets, categories, insights, recurrents };
}

export type FaroData = Awaited<ReturnType<typeof readAll>>;

export const DataContext = createContext<FaroData | null>(null);

export function useData(): FaroData {
  const data = useContext(DataContext);
  if (!data) throw new Error('useData necesita DataContext');
  return data;
}
