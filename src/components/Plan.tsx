import { useLiveQuery } from 'dexie-react-hooks';
import { db, SAVINGS_BUDGET_ID } from '../db';
import { daysInMonth, elapsedDays, monthKey } from '../lib/dates';
import { centsToInput, fmt, parseAmount } from '../lib/money';
import { fxFromSettings } from '../lib/fx';
import {
  budgetMap, expenseCategories, planTotal, savingsGoal, spentByCategory, totalsOfMonth,
} from '../lib/finance';
import { Progress } from './charts';
import { MonthNav } from './ui';
import { MetasCard } from './Metas';

function BudgetCell({ categoryId, amount }: { categoryId: string; amount: number }) {
  async function save(text: string) {
    const cents = text.trim() === '' ? 0 : parseAmount(text);
    if (!isFinite(cents) || cents <= 0) {
      await db.budgets.delete(`default|${categoryId}`);
    } else {
      await db.budgets.put({ id: `default|${categoryId}`, month: 'default', categoryId, amount: cents });
    }
  }
  return (
    <input
      key={`${categoryId}:${amount}`}
      className="budget-input"
      inputMode="decimal"
      placeholder="—"
      defaultValue={amount > 0 ? centsToInput(amount) : ''}
      onBlur={(e) => save(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      aria-label="Presupuesto mensual"
    />
  );
}

export function Plan({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const settings = useLiveQuery(() => db.settings.get('app'), []);
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const budgets = useLiveQuery(() => db.budgets.toArray(), []) ?? [];

  const fx = fxFromSettings(settings);
  const spent = spentByCategory(txs, month, accounts, fx);
  const budgetByCat = budgetMap(budgets);
  const plan = planTotal(budgets);
  const goal = savingsGoal(budgets);
  const totals = totalsOfMonth(txs, accounts, month, fx);

  const isCurrent = month === monthKey();
  const d = elapsedDays(month);
  const proj = isCurrent && d >= 5 && plan > 0 ? Math.round((totals.expenses * daysInMonth(month)) / d) : null;

  const rows = expenseCategories(categories)
    .map((c) => ({ cat: c, spent: spent.get(c.id) ?? 0, budget: budgetByCat.get(c.id) ?? 0 }))
    .sort((a, b) => b.spent - a.spent || b.budget - a.budget || a.cat.name.localeCompare(b.cat.name));

  return (
    <>
      <MonthNav month={month} setMonth={setMonth} />

      <div className="card">
        <h2>Resumen del plan</h2>
        {plan > 0 ? (
          <div className="plan-row" style={{ borderBottom: 'none', paddingTop: 4 }}>
            <div className="top">
              <span className="name">Gasto total</span>
              <span className="nums"><b>{fmt(totals.expenses)}</b> de {fmt(plan)}</span>
            </div>
            <Progress value={totals.expenses} max={plan} />
            {proj !== null && (
              <span className="footnote">
                Proyección a fin de mes: <b style={{ color: proj > plan ? 'var(--crit)' : 'var(--good-text)' }}>{fmt(proj)}</b> ({fmt(totals.expenses)} en {d} días × {daysInMonth(month)}/{d})
              </span>
            )}
          </div>
        ) : (
          <p className="subtle" style={{ margin: 0 }}>
            Pon un presupuesto a tus categorías aquí abajo y Faro vigilará tu ritmo de gasto y te avisará antes de pasarte. 💙
          </p>
        )}
      </div>

      <div className="card">
        <h2>💎 Ahorro e inversión</h2>
        <div className="plan-row" style={{ borderBottom: 'none' }}>
          <div className="top">
            <span className="name">Este mes llevas</span>
            <span className="nums">
              <b>{fmt(totals.savings)}</b>{goal > 0 ? <> de {fmt(goal)} de meta</> : null}
              {' · meta: '}<BudgetCell categoryId={SAVINGS_BUDGET_ID} amount={goal} />
            </span>
          </div>
          {goal > 0 && <Progress value={totals.savings} max={goal} />}
          <span className="footnote">
            Suma tus aportaciones a inversiones y las transferencias a cuentas de ahorro o metas. Todo movimiento que hagas se integra aquí solo.
          </span>
        </div>
      </div>

      <MetasCard />

      <div className="card">
        <h2>Presupuesto por categoría</h2>
        {rows.map(({ cat, spent: s, budget: b }) => {
          const pct = b > 0 ? s / b : 0;
          return (
            <div className="plan-row" key={cat.id}>
              <div className="top">
                <span className="name">{cat.emoji} {cat.name}</span>
                <span className="nums">
                  <b>{fmt(s, { compact: true })}</b>{' '}
                  / <BudgetCell categoryId={cat.id} amount={b} />
                </span>
              </div>
              {b > 0 && <Progress value={s} max={b} />}
              {b > 0 && pct >= 1 && (
                <span className="state over">⚠ Excedido en {fmt(s - b)}</span>
              )}
              {b > 0 && pct >= 0.8 && pct < 1 && (
                <span className="state warn">Al {Math.round(pct * 100)} % del presupuesto</span>
              )}
            </div>
          );
        })}
        <p className="footnote" style={{ marginBottom: 0 }}>
          Escribe el presupuesto de cada categoría en {fx.base} (tu moneda base). Déjalo vacío para no ponerle límite. Los gastos en otras divisas se convierten con tus tipos de cambio de Ajustes.
        </p>
      </div>
    </>
  );
}
