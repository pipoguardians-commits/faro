import { db, SAVINGS_BUDGET_ID } from '../db';
import { daysInMonth, elapsedDays, monthKey } from '../lib/dates';
import { centsToInput, fmt, parseAmount } from '../lib/money';
import { useData } from '../lib/data';
import { showToast } from '../lib/feedback';
import { fxFromSettings } from '../lib/fx';
import {
  budgetMap, expenseCategories, planTotal, savingsGoal, spentByCategory, totalsOfMonth,
} from '../lib/finance';
import { Progress } from './charts';
import { MonthNav } from './ui';
import { MetasCard } from './Metas';

function BudgetCell({ categoryId, amount, name }: { categoryId: string; amount: number; name: string }) {
  const saved = amount > 0 ? centsToInput(amount) : '';
  async function save(input: HTMLInputElement) {
    const text = input.value.trim();
    if (text === saved) return;
    const cents = text === '' ? 0 : parseAmount(text);
    if (!isFinite(cents) || cents < 0) {
      // Un importe que no se entiende no debe borrar el presupuesto que ya había.
      input.value = saved;
      showToast('No se entiende ese importe. Escríbelo sin separador de miles: 1500.50');
      return;
    }
    if (cents === 0) {
      await db.budgets.delete(`default|${categoryId}`);
      showToast(`${name}: sin límite`);
    } else {
      await db.budgets.put({ id: `default|${categoryId}`, month: 'default', categoryId, amount: cents });
      showToast(`${name}: ${fmt(cents)} al mes`);
    }
  }
  return (
    <input
      key={`${categoryId}:${amount}`}
      className="budget-input"
      inputMode="decimal"
      placeholder="Sin límite"
      defaultValue={saved}
      onBlur={(e) => save(e.target)}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      aria-label={`Presupuesto mensual: ${name}`}
    />
  );
}

export function Plan({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {

  const { settings, txs, accounts, categories, budgets } = useData();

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

      <section className="card">
        <h2>Gasto del mes</h2>
        {plan > 0 ? (
          <>
            <p className="plan-total"><b>{fmt(totals.expenses, { compact: true })}</b> gastados de {fmt(plan, { compact: true })}</p>
            <Progress value={totals.expenses} max={plan} label="Gasto total frente al plan" />
            {proj !== null && (
              <p className="footnote">
                Proyección a fin de mes: <b className={proj > plan ? 'neg' : 'pos'}>{fmt(proj)}</b> ({fmt(totals.expenses)} en {d} días × {daysInMonth(month)}/{d})
              </p>
            )}
          </>
        ) : (
          <p className="subtle">
            Pon un presupuesto a tus categorías aquí abajo y Faro te avisará antes de pasarte.
          </p>
        )}
      </section>

      <section className="card">
        <h2>Ahorro e inversión</h2>
        <p className="plan-total"><b>{fmt(totals.savings, { compact: true })}</b> guardados este mes</p>
        {goal > 0 && <Progress goal value={totals.savings} max={goal} label="Ahorro del mes frente a la meta" />}
        <div className="plan-row">
          <div className="top">
            <span className="name">Meta mensual</span>
            <BudgetCell categoryId={SAVINGS_BUDGET_ID} amount={goal} name="Meta de ahorro" />
          </div>
        </div>
        <p className="footnote">Suma tus aportaciones a inversiones y lo que mueves a cuentas de ahorro o metas.</p>
      </section>

      <MetasCard />

      <div className="card">
        <h2>Presupuesto por categoría</h2>
        {rows.map(({ cat, spent: s, budget: b }) => {
          const pct = b > 0 ? s / b : 0;
          return (
            <div className="plan-row" key={cat.id}>
              <div className="top">
                <span className="name"><span aria-hidden="true">{cat.emoji}</span> {cat.name}</span>
                <BudgetCell categoryId={cat.id} amount={b} name={cat.name} />
              </div>
              {b > 0 && <Progress value={s} max={b} label={`Gasto en ${cat.name}`} />}
              {(b > 0 || s > 0) && (
                <div className="state">
                  <span>{fmt(s, { compact: true })} gastados</span>
                  {b > 0 && pct > 1 && <b className="neg">Excedido en {fmt(s - b, { compact: true })}</b>}
                  {b > 0 && pct <= 1 && <span>{pct >= 0.8 ? <b>Al {Math.round(pct * 100)} %</b> : null} Quedan {fmt(b - s, { compact: true })}</span>}
                </div>
              )}
            </div>
          );
        })}
        <p className="footnote">
          Escribe el presupuesto en {fx.base}, tu moneda base, o déjalo vacío para no poner límite. Los gastos en otras divisas se convierten con tus tipos de cambio de Ajustes.
        </p>
      </div>
    </>
  );
}
