import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, seedDemoData } from '../db';
import type { PanelItem, TxType } from '../types';
import { daysInMonth, elapsedDays, lastMonths, monthKey } from '../lib/dates';
import { fmt, fmtPct } from '../lib/money';
import { fxFromSettings, toBase } from '../lib/fx';
import {
  accountBalance, investedByAsset, netTotal, planTotal, savingsGoal,
  spentByCategory, totalsOfMonth,
} from '../lib/finance';
import { upcoming } from '../lib/recurrents';
import { severityRank } from '../advisor/rules';
import { CategoryBars, MonthlyBars } from './charts';
import { Empty, MonthNav } from './ui';
import { MetasCard } from './Metas';

const MODULES: { id: string; label: string }[] = [
  { id: 'hero', label: 'Saldo y acciones rápidas' },
  { id: 'tiles', label: 'Resumen del mes' },
  { id: 'ritmo', label: 'Ritmo del mes' },
  { id: 'asesor', label: 'Tu asesor dice…' },
  { id: 'metas', label: 'Metas de ahorro' },
  { id: 'proximos', label: 'Próximos cargos' },
  { id: 'grafica', label: 'Ingresos y gastos' },
  { id: 'categorias', label: '¿En qué se va el dinero?' },
  { id: 'cuentas', label: 'Tus cuentas' },
];

const ACC_TYPE_LABEL: Record<string, string> = {
  corriente: 'Corriente', efectivo: 'Efectivo', ahorro: 'Ahorro', tarjeta: 'Tarjeta',
};

function resolveLayout(stored?: PanelItem[]): PanelItem[] {
  const known = new Set(MODULES.map((m) => m.id));
  const kept = (stored ?? []).filter((p) => known.has(p.id));
  const missing = MODULES.filter((m) => !kept.some((p) => p.id === m.id)).map((m) => ({ id: m.id }));
  return [...kept, ...missing];
}

export function Dashboard({ month, setMonth, goTo, openTx, openDomis }: {
  month: string;
  setMonth: (m: string) => void;
  goTo: (tab: string) => void;
  openTx: (type: TxType) => void;
  openDomis: () => void;
}) {
  const settings = useLiveQuery(() => db.settings.get('app'), []);
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const budgets = useLiveQuery(() => db.budgets.toArray(), []) ?? [];
  const assets = useLiveQuery(() => db.assets.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const insights = useLiveQuery(() => db.insights.toArray(), []) ?? [];
  const recurrents = useLiveQuery(() => db.recurrents.toArray(), []) ?? [];
  const [editing, setEditing] = useState(false);

  const fx = fxFromSettings(settings);
  const totals = totalsOfMonth(txs, accounts, month, fx);
  const plan = planTotal(budgets);
  const goal = savingsGoal(budgets);
  const net = netTotal(accounts, txs, fx);

  const invested = investedByAsset(txs);
  const investedBase = assets.reduce((a, x) => a + toBase(invested.get(x.id) ?? 0, x.currency, fx), 0);
  const portfolio = assets.reduce((a, x) => a + toBase(x.currentValue, x.currency, fx), 0);
  const perf = portfolio - investedBase;
  const patrimonio = net + portfolio;

  const layout = resolveLayout(settings?.panelLayout);
  const saveLayout = (l: PanelItem[]) => db.settings.update('app', { panelLayout: l });
  const move = (id: string, delta: number) => {
    const idx = layout.findIndex((p) => p.id === id);
    const j = idx + delta;
    if (idx < 0 || j < 0 || j >= layout.length) return;
    const next = [...layout];
    [next[idx], next[j]] = [next[j], next[idx]];
    saveLayout(next);
  };
  const toggle = (id: string) => {
    saveLayout(layout.map((p) => (p.id === id ? { ...p, hidden: !p.hidden } : p)));
  };

  const hour = new Date().getHours();
  const saludo = hour < 12 ? '¡Buenos días! ☀️' : hour < 20 ? '¡Buenas tardes! 👋' : '¡Buenas noches! 🌙';

  const catById = new Map(categories.map((c) => [c.id, c]));
  const spent = spentByCategory(txs, month, accounts, fx);
  const topCats = [...spent.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([catId, value]) => {
      const c = catById.get(catId);
      return { label: c ? `${c.emoji} ${c.name}` : 'Otros', value };
    });

  const points = lastMonths(month, 6).map((mk) => {
    const t = totalsOfMonth(txs, accounts, mk, fx);
    const [y, m] = mk.split('-').map(Number);
    return {
      mk,
      label: new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'short' }),
      ingresos: t.income,
      gastos: t.expenses,
    };
  });

  const isCurrent = month === monthKey();
  const d = elapsedDays(month);
  const proj = isCurrent && d >= 5 ? Math.round((totals.expenses * daysInMonth(month)) / d) : null;

  const topInsights = [...insights]
    .filter((i) => i.month === monthKey())
    .sort((a, b) => severityRank(b.severity) - severityRank(a.severity) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3);

  const nextCharges = upcoming(recurrents, 14).slice(0, 5);
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  function renderModule(id: string) {
    switch (id) {
      case 'hero':
        return (
          <div className="hero">
            <div className="hola">{saludo}</div>
            <div className="big-balance">{fmt(patrimonio, { compact: true })}</div>
            <div className="sub">
              {fmt(net, { compact: true })} en cuentas · {fmt(portfolio, { compact: true })} en inversiones
            </div>
            <div className="quick-row">
              <button className="quick" onClick={() => openTx('gasto')}><span className="qi">💸</span>Gasto</button>
              <button className="quick" onClick={() => openTx('ingreso')}><span className="qi">💰</span>Ingreso</button>
              <button className="quick" onClick={() => openTx('transferencia')}><span className="qi">🔁</span>Mover</button>
              <button className="quick" onClick={() => openTx('inversion')}><span className="qi">📈</span>Invertir</button>
            </div>
          </div>
        );
      case 'tiles':
        return (
          <div className="tiles">
            <div className="tile">
              <div className="label">Gastos del mes</div>
              <div className="value">{fmt(totals.expenses, { compact: true })}</div>
              <div className="delta">{plan > 0 ? `plan: ${fmt(plan, { compact: true })}` : 'sin plan definido'}</div>
            </div>
            <div className="tile">
              <div className="label">Ahorro e inversión</div>
              <div className="value">{fmt(totals.savings, { compact: true })}</div>
              <div className="delta">{goal > 0 ? `meta: ${fmt(goal, { compact: true })}` : 'sin meta'}</div>
            </div>
            <div className="tile" style={{ gridColumn: '1 / -1' }}>
              <div className="label">Cartera de inversión</div>
              <div className="value">{fmt(portfolio, { compact: true })}</div>
              {investedBase > 0 ? (
                <div className={`delta ${perf >= 0 ? 'up' : 'down'}`}>
                  {fmt(perf, { sign: true, compact: true })} ({fmtPct(investedBase > 0 ? perf / investedBase : 0, 1)}) frente a lo aportado
                </div>
              ) : (
                <div className="delta">sin aportaciones aún</div>
              )}
            </div>
          </div>
        );
      case 'ritmo':
        if (proj === null || plan <= 0) return null;
        return (
          <div className="card">
            <h2>Ritmo del mes</h2>
            <p className="subtle" style={{ margin: '0 0 10px' }}>
              Proyección a fin de mes: <b style={{ color: proj > plan ? 'var(--crit)' : 'var(--good-text)' }}>{fmt(proj)}</b> de un plan de {fmt(plan)}.
            </p>
            <div className="progress"><i className={proj > plan ? 'over' : ''} style={{ width: `${Math.min(100, (totals.expenses / plan) * 100)}%` }} /></div>
          </div>
        );
      case 'asesor':
        if (topInsights.length === 0) return null;
        return (
          <div className="card">
            <h2>🧭 Tu asesor dice…</h2>
            {topInsights.map((i) => (
              <button key={i.key} className={`insight ${i.severity}`} style={{ width: '100%', textAlign: 'left', cursor: 'pointer', font: 'inherit' }} onClick={() => goTo('asesor')}>
                <div className="head">
                  <h3>{i.title}</h3>
                  <span className="sev">{i.severity === 'critico' ? '⛔' : i.severity === 'aviso' ? '⚠️' : 'ℹ️'}</span>
                </div>
                <p>{i.body}</p>
              </button>
            ))}
          </div>
        );
      case 'metas':
        return <MetasCard compact />;
      case 'proximos':
        return (
          <div className="card">
            <h2>📅 Próximos cargos</h2>
            {nextCharges.length === 0 ? (
              <Empty icon="🪄" text="No hay cargos programados en los próximos 14 días. Domicilia tus pagos fijos y se registrarán solos." />
            ) : nextCharges.map((u) => {
              const acc = accById.get(u.rec.accountId);
              return (
                <div className="up-row" key={u.rec.id + u.date}>
                  <span className="up-date"><b>{Number(u.date.slice(8, 10))}</b>{MONTHS_SHORT[Number(u.date.slice(5, 7)) - 1]}</span>
                  <span className="up-mid">
                    <span className="t">{u.rec.name}</span>
                    <span className="s">{acc?.name ?? ''}</span>
                  </span>
                  <span className={`up-amt ${u.rec.type === 'ingreso' ? 'pos' : ''}`}>
                    {u.rec.type === 'ingreso' ? '+' : '−'}{fmt(u.rec.amount, { currency: acc?.currency })}
                  </span>
                </div>
              );
            })}
            <div className="btn-row" style={{ marginTop: 12 }}>
              <button className="btn small" onClick={openDomis}>🔁 Gestionar domiciliados</button>
            </div>
          </div>
        );
      case 'grafica':
        return (
          <div className="card">
            <h2>Ingresos y gastos · últimos 6 meses</h2>
            {txs.length > 0 ? <MonthlyBars data={points} /> : <Empty icon="📊" text="Registra tus primeros movimientos y aquí verás la evolución." />}
          </div>
        );
      case 'categorias':
        return (
          <div className="card">
            <h2>¿En qué se va el dinero?</h2>
            {topCats.length > 0
              ? <CategoryBars items={topCats} />
              : <Empty icon="🧾" text="Sin gastos este mes (de momento). 🙌" />}
          </div>
        );
      case 'cuentas': {
        const normales = accounts.filter((a) => !a.goal);
        if (normales.length === 0) return null;
        return (
          <div className="card">
            <h2>💳 Tus cuentas</h2>
            {normales.map((a) => (
              <div className="plan-row" key={a.id}>
                <div className="top">
                  <span className="name">{a.name} <span className="footnote">· {ACC_TYPE_LABEL[a.type]} · {a.currency}</span></span>
                  <span className="nums"><b>{fmt(accountBalance(a, txs), { currency: a.currency })}</b></span>
                </div>
              </div>
            ))}
            <p className="footnote" style={{ marginBottom: 0 }}>Total en {fx.base}: <b>{fmt(net)}</b> (con tus tipos de cambio de Ajustes).</p>
          </div>
        );
      }
      default:
        return null;
    }
  }

  return (
    <>
      <MonthNav month={month} setMonth={setMonth} />

      {txs.length === 0 && (
        <div className="card">
          <h2>🚀 Bienvenido a Faro</h2>
          <p className="subtle" style={{ marginTop: 0 }}>
            Tu dinero, tus reglas: todo se guarda en tu dispositivo y el asesor funciona con matemáticas, no con IA.
          </p>
          <div className="btn-row">
            <button className="btn primary" onClick={() => openTx('gasto')}>Registrar mi primer gasto</button>
            <button className="btn" onClick={() => seedDemoData()}>🧪 Ver con datos de ejemplo</button>
          </div>
        </div>
      )}

      {layout.map((p) => {
        const def = MODULES.find((m) => m.id === p.id)!;
        if (p.hidden && !editing) return null;
        const content = renderModule(p.id);
        if (!content && !editing) return null;
        return (
          <div className={`mod ${p.hidden ? 'dimmed' : ''}`} key={p.id}>
            {editing && (
              <div className="mod-controls">
                <span className="footnote" style={{ marginRight: 'auto' }}>{def.label}</span>
                <button className="mini-btn" onClick={() => move(p.id, -1)} disabled={layout.indexOf(p) === 0} aria-label="Subir">↑</button>
                <button className="mini-btn" onClick={() => move(p.id, 1)} disabled={layout.indexOf(p) === layout.length - 1} aria-label="Bajar">↓</button>
                <button className="mini-btn" onClick={() => toggle(p.id)} aria-label={p.hidden ? 'Mostrar' : 'Ocultar'}>{p.hidden ? '🚫' : '👁'}</button>
              </div>
            )}
            {content ?? (editing ? <div className="card"><p className="subtle" style={{ margin: 0 }}>Este módulo aparecerá cuando tenga datos que enseñar.</p></div> : null)}
          </div>
        );
      })}

      <div className="btn-row" style={{ justifyContent: 'center' }}>
        <button className="btn small" onClick={() => setEditing(!editing)}>
          {editing ? '✅ Listo' : '🎛️ Personalizar panel'}
        </button>
      </div>
      {editing && <p className="edit-hint">Reordena con ↑ ↓, oculta con 👁. Tu panel, a tu manera.</p>}
    </>
  );
}
