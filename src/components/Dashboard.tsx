import { Fragment, useState } from 'react';
import { db, seedDemoData } from '../db';
import type { Tab } from '../App';
import type { PanelItem, TxType } from '../types';
import { useData } from '../lib/data';
import { daysInMonth, elapsedDays, lastMonths, monthKey } from '../lib/dates';
import { fmt, fmtPct } from '../lib/money';
import { fxFromSettings, toBase } from '../lib/fx';
import {
  accountBalance, investedByAsset, netTotal, planTotal, savingsGoal,
  spentByCategory, totalsOfMonth,
} from '../lib/finance';
import { upcoming } from '../lib/recurrents';
import { severityRank } from '../advisor/rules';
import { CategoryBars, MonthlyBars, Progress } from './charts';
import { SeverityIcon } from './Asesor';
import { Icon, type IconName } from './icons';
import { Empty, MonthNav, TYPE_LABELS } from './ui';
import { InstalarIOS } from './InstalarIOS';
import { MetasCard } from './Metas';

const MODULES: { id: string; label: string }[] = [
  { id: 'hero', label: 'Saldo y acciones rápidas' },
  { id: 'tiles', label: 'Resumen del mes' },
  { id: 'ritmo', label: 'Ritmo del mes' },
  { id: 'asesor', label: 'Tu asesor dice' },
  { id: 'metas', label: 'Metas de ahorro' },
  { id: 'proximos', label: 'Próximos cargos' },
  { id: 'grafica', label: 'Ingresos y gastos' },
  { id: 'categorias', label: '¿En qué se va el dinero?' },
  { id: 'cuentas', label: 'Tus cuentas' },
];

/** Registrar un gasto es la acción principal y va aparte; estas la acompañan. */
const QUICK: { type: TxType; icon: IconName }[] = [
  { type: 'ingreso', icon: 'ingreso' },
  { type: 'transferencia', icon: 'mover' },
  { type: 'inversion', icon: 'invertir' },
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
  goTo: (tab: Tab) => void;
  openTx: (type: TxType) => void;
  openDomis: () => void;
}) {
  const { settings, accounts, txs, budgets, assets, categories, insights, recurrents } = useData();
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
  const saludo = hour < 12 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';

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
          <section className="hero">
            <div>
              <p className="hola">{saludo}. Tu patrimonio es</p>
              <p className="big-balance">{fmt(patrimonio, { compact: true })}</p>
              <p className="sub">
                {fmt(net, { compact: true })} en cuentas · {fmt(portfolio, { compact: true })} en inversiones
              </p>
            </div>
            <div className="hero-actions">
              <button className="btn lamp" onClick={() => openTx('gasto')}><Icon name="gasto" size={20} />Registrar gasto</button>
              <div className="quick-row">
                {QUICK.map((q) => (
                  <button key={q.type} className="quick" onClick={() => openTx(q.type)}>
                    <Icon name={q.icon} size={16} />{TYPE_LABELS[q.type]}
                  </button>
                ))}
              </div>
            </div>
          </section>
        );
      case 'tiles':
        if (txs.length === 0) return null;
        return (
          <div className="tiles">
            <div className="tile">
              <div className="label">Gastos del mes</div>
              <div className="value">{fmt(totals.expenses, { compact: true })}</div>
              <div className="delta">{plan > 0 ? `de ${fmt(plan, { compact: true })} del plan` : 'sin plan definido'}</div>
            </div>
            <div className="tile">
              <div className="label">Ahorro e inversión</div>
              <div className="value">{fmt(totals.savings, { compact: true })}</div>
              <div className="delta">{goal > 0 ? `meta: ${fmt(goal, { compact: true })}` : 'sin meta'}</div>
            </div>
            {(portfolio > 0 || investedBase > 0) && (
              <button className="tile wide" onClick={() => goTo('invertir')}>
                <span className="label">Cartera de inversión</span>
                <span className="value">{fmt(portfolio, { compact: true })}</span>
                {investedBase > 0 ? (
                  <span className={`delta ${perf >= 0 ? 'pos' : 'neg'}`}>
                    {fmt(perf, { sign: true, compact: true })} ({fmtPct(perf / investedBase, 1)}) frente a lo aportado
                  </span>
                ) : (
                  <span className="delta">sin aportaciones aún</span>
                )}
              </button>
            )}
          </div>
        );
      case 'ritmo':
        if (proj === null || plan <= 0) return null;
        return (
          <section className="card">
            <h2>Ritmo del mes</h2>
            <p className="subtle">
              A este paso cerrarás el mes en <b className={proj > plan ? 'neg' : 'pos'}>{fmt(proj, { compact: true })}</b> de un plan de {fmt(plan, { compact: true })}.
            </p>
            <Progress value={totals.expenses} max={plan} label="Gasto del mes frente al plan" />
          </section>
        );
      case 'asesor':
        if (topInsights.length === 0) return null;
        return (
          <section className="card">
            <div className="card-head">
              <h2>Tu asesor dice</h2>
              <button className="link" onClick={() => goTo('asesor')}>Ver todo</button>
            </div>
            {topInsights.map((i) => (
              <button key={i.key} className={`insight ${i.severity}`} onClick={() => goTo('asesor')}>
                <SeverityIcon severity={i.severity} />
                <span className="insight-text"><strong>{i.title}</strong><span>{i.body}</span></span>
              </button>
            ))}
          </section>
        );
      case 'metas':
        return <MetasCard compact />;
      case 'proximos':
        return (
          <section className="card">
            <div className="card-head">
              <h2>Próximos cargos</h2>
              <button className="link" onClick={openDomis}>Domiciliados</button>
            </div>
            {nextCharges.length === 0 ? (
              <Empty text="No hay cargos programados en los próximos 14 días. Domicilia tus pagos fijos y se registrarán solos." />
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
          </section>
        );
      case 'grafica':
        if (txs.length === 0) return null;
        return (
          <div className="card">
            <h2>Ingresos y gastos · últimos 6 meses</h2>
            <MonthlyBars key={month} data={points} />
          </div>
        );
      case 'categorias':
        if (txs.length === 0) return null;
        return (
          <div className="card">
            <h2>¿En qué se va el dinero?</h2>
            {topCats.length > 0
              ? <CategoryBars items={topCats} />
              : <Empty text="Sin gastos este mes, de momento." />}
          </div>
        );
      case 'cuentas': {
        const normales = accounts.filter((a) => !a.goal);
        if (normales.length === 0) return null;
        return (
          <div className="card">
            <h2>Tus cuentas</h2>
            {normales.map((a) => (
              <div className="plan-row" key={a.id}>
                <div className="top">
                  <span className="name">{a.name} <span className="footnote">{ACC_TYPE_LABEL[a.type]} · {a.currency}</span></span>
                  <span className="nums"><b>{fmt(accountBalance(a, txs), { currency: a.currency })}</b></span>
                </div>
              </div>
            ))}
            <p className="footnote">Total en {fx.base}: <b>{fmt(net)}</b> (con tus tipos de cambio de Ajustes).</p>
          </div>
        );
      }
      default:
        return null;
    }
  }

  // El patrimonio no depende del mes: si abre el panel, el selector de mes va debajo.
  const heroFirst = layout[0].id === 'hero' && !layout[0].hidden;
  const welcome = txs.length === 0 && (
    <section className="card welcome">
      <h2>Te damos la bienvenida a Faro</h2>
      <p className="subtle">
        Apunta un gasto y Faro empieza a trabajar. Todo se guarda solo en este dispositivo, sin cuentas ni IA.
      </p>
      <div className="btn-row">
        <button className="btn primary" onClick={() => openTx('gasto')}>Registrar mi primer gasto</button>
        <button className="btn" onClick={() => seedDemoData()}>Ver con datos de ejemplo</button>
      </div>
    </section>
  );
  // En iPhone y iPad, cómo instalarla: sin quitar de la vista el saldo, las acciones ni el resumen.
  const install = <InstalarIOS dismissable />;
  const shown = (id: string) => layout.some((p) => p.id === id && !p.hidden);
  const installAfter = txs.length > 0 && shown('tiles') ? 'tiles' : shown('hero') ? 'hero' : null;
  const monthNav = <MonthNav month={month} setMonth={setMonth} />;

  return (
    <div className="panel">
      {!heroFirst && welcome}
      {!heroFirst && monthNav}
      {!installAfter && install}

      {layout.map((p, idx) => {
        const def = MODULES.find((m) => m.id === p.id)!;
        if (p.hidden && !editing) return null;
        const content = renderModule(p.id);
        if (!content && !editing) return null;
        return (
          <Fragment key={p.id}>
            <div className={`mod mod-${p.id} ${p.hidden ? 'dimmed' : ''}`}>
              {editing && (
                <div className="mod-controls">
                  <span>{def.label}</span>
                  <button className="icon-btn" onClick={() => move(p.id, -1)} disabled={idx === 0} aria-label={`Subir ${def.label}`}><Icon name="arriba" size={18} /></button>
                  <button className="icon-btn" onClick={() => move(p.id, 1)} disabled={idx === layout.length - 1} aria-label={`Bajar ${def.label}`}><Icon name="abajo" size={18} /></button>
                  <button className="icon-btn" onClick={() => toggle(p.id)} aria-label={`${p.hidden ? 'Mostrar' : 'Ocultar'} ${def.label}`}><Icon name={p.hidden ? 'ocultar' : 'ver'} size={18} /></button>
                </div>
              )}
              {content ?? <div className="card"><p className="subtle">Este módulo aparecerá cuando tenga datos que enseñar.</p></div>}
            </div>
            {idx === 0 && heroFirst && (
              <>
                {installAfter === 'hero' && install}
                {welcome}
                {monthNav}
              </>
            )}
            {p.id === installAfter && !(idx === 0 && heroFirst) && install}
          </Fragment>
        );
      })}

      <div className="panel-foot">
        <button className="btn small" aria-pressed={editing} onClick={() => setEditing(!editing)}>
          {editing ? 'Listo' : 'Personalizar panel'}
        </button>
      </div>
    </div>
  );
}
