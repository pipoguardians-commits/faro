import type { Account, Budget, Category, Transaction } from '../types';
import { SAVINGS_BUDGET_ID } from '../db';
import { toBase, type Fx } from './fx';

export function inMonth(txs: Transaction[], mk: string): Transaction[] {
  return txs.filter((t) => t.date.slice(0, 7) === mk);
}

export interface MonthTotals {
  /** Todos en moneda base. */
  income: number;
  expenses: number;
  /** inversiones + transferencias a cuentas de ahorro (metas incluidas) */
  savings: number;
}

const currencyOf = (accounts: Account[]) => {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return (accountId: string) => byId.get(accountId)?.currency ?? '';
};

export function totalsOfMonth(txs: Transaction[], accounts: Account[], mk: string, fx: Fx): MonthTotals {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let income = 0, expenses = 0, savings = 0;
  for (const t of inMonth(txs, mk)) {
    const inBase = toBase(t.amount, byId.get(t.accountId)?.currency ?? fx.base, fx);
    if (t.type === 'ingreso') income += inBase;
    else if (t.type === 'gasto') expenses += inBase;
    else if (t.type === 'inversion') savings += inBase;
    else if (t.type === 'transferencia' && t.toAccountId && byId.get(t.toAccountId)?.type === 'ahorro') savings += inBase;
  }
  return { income, expenses, savings };
}

/** Saldo de la cuenta, en SU moneda. */
export function accountBalance(acc: Account, txs: Transaction[]): number {
  let b = acc.initialBalance;
  for (const t of txs) {
    if (t.accountId === acc.id) {
      if (t.type === 'ingreso') b += t.amount;
      else b -= t.amount; // gasto, transferencia (origen) e inversión salen de la cuenta
    }
    if (t.toAccountId === acc.id && t.type === 'transferencia') b += t.amountTo ?? t.amount;
  }
  return b;
}

export function liquidTotal(accounts: Account[], txs: Transaction[], fx: Fx): number {
  return accounts
    .filter((a) => a.type === 'corriente' || a.type === 'efectivo' || a.type === 'ahorro')
    .reduce((sum, a) => sum + toBase(accountBalance(a, txs), a.currency, fx), 0);
}

export function netTotal(accounts: Account[], txs: Transaction[], fx: Fx): number {
  return accounts.reduce((sum, a) => sum + toBase(accountBalance(a, txs), a.currency, fx), 0);
}

/** Gasto por categoría del mes, en moneda base. */
export function spentByCategory(txs: Transaction[], mk: string, accounts: Account[], fx: Fx): Map<string, number> {
  const cur = currencyOf(accounts);
  const map = new Map<string, number>();
  for (const t of inMonth(txs, mk)) {
    if (t.type === 'gasto' && t.categoryId) {
      map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + toBase(t.amount, cur(t.accountId), fx));
    }
  }
  return map;
}

/** Aportado a cada activo, en la moneda DEL ACTIVO (amountTo si cruzó divisas). */
export function investedByAsset(txs: Transaction[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of txs) {
    if (t.type === 'inversion' && t.assetId) {
      map.set(t.assetId, (map.get(t.assetId) ?? 0) + (t.amountTo ?? t.amount));
    }
  }
  return map;
}

export function budgetMap(budgets: Budget[]): Map<string, number> {
  return new Map(budgets.filter((b) => b.amount > 0).map((b) => [b.categoryId, b.amount]));
}

/** Total del plan de gasto mensual (sin contar la meta de ahorro), en base. */
export function planTotal(budgets: Budget[]): number {
  return budgets
    .filter((b) => b.categoryId !== SAVINGS_BUDGET_ID)
    .reduce((sum, b) => sum + b.amount, 0);
}

export function savingsGoal(budgets: Budget[]): number {
  return budgets.find((b) => b.categoryId === SAVINGS_BUDGET_ID)?.amount ?? 0;
}

export function expenseCategories(categories: Category[]): Category[] {
  return categories.filter((c) => c.group !== 'ingreso');
}

/** Cuentas que son metas de ahorro ("cajitas"). */
export function goalAccounts(accounts: Account[]): Account[] {
  return accounts.filter((a) => a.goal);
}

/** Cuenta propuesta en los formularios: la del día a día, no la de ahorro ni una meta. */
export function defaultAccountId(accounts: Account[]): string {
  const pick = accounts.find((a) => a.type === 'corriente') ?? accounts.find((a) => !a.goal) ?? accounts[0];
  return pick?.id ?? '';
}
