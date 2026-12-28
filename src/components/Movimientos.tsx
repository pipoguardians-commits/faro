import { useMemo, useState } from 'react';
import type { Transaction, TxType } from '../types';
import { dayLabel } from '../lib/dates';
import { fmt } from '../lib/money';
import { useData } from '../lib/data';
import { fxFromSettings } from '../lib/fx';
import { inMonth, totalsOfMonth } from '../lib/finance';
import { Icon } from './icons';
import { Empty, MonthNav } from './ui';
import { TransactionForm } from './TransactionForm';

type Filter = 'todos' | TxType;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'gasto', label: 'Gastos' },
  { id: 'ingreso', label: 'Ingresos' },
  { id: 'transferencia', label: 'Movidos' },
  { id: 'inversion', label: 'Inversiones' },
];

/** Minúsculas y sin acentos, para que «nomina» encuentre «Nómina». */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function Movimientos({ month, setMonth, openDomis }: {
  month: string;
  setMonth: (m: string) => void;
  openDomis: () => void;
}) {
  const { settings, txs, accounts, categories, assets, recurrents } = useData();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('todos');
  const [editId, setEditId] = useState<string | null>(null);


  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const totals = totalsOfMonth(txs, accounts, month, fxFromSettings(settings));
  const needle = plain(query.trim());
  const monthTxs = inMonth(txs, month);

  const list = monthTxs
    .filter((t) => filter === 'todos' || t.type === filter)
    .filter((t) => !needle || plain(`${title(t)} ${subtitle(t)}`).includes(needle))
    .sort((a, b) => b.date.localeCompare(a.date));

  const groups: { date: string; items: Transaction[] }[] = [];
  for (const t of list) {
    const g = groups[groups.length - 1];
    if (g && g.date === t.date) g.items.push(t);
    else groups.push({ date: t.date, items: [t] });
  }

  function title(t: Transaction): string {
    return t.note || catById.get(t.categoryId ?? '')?.name
      || (t.type === 'transferencia' ? 'Transferencia' : t.type === 'inversion' ? 'Aportación' : 'Movimiento');
  }

  function icon(t: Transaction): string {
    if (t.type === 'transferencia') {
      const dest = accById.get(t.toAccountId ?? '');
      return dest?.goal?.emoji ?? '↔️';
    }
    if (t.type === 'inversion') return '📈';
    return catById.get(t.categoryId ?? '')?.emoji ?? '💶';
  }

  function subtitle(t: Transaction): string {
    const acc = accById.get(t.accountId)?.name ?? '¿?';
    if (t.type === 'transferencia') return `${acc} → ${accById.get(t.toAccountId ?? '')?.name ?? '¿?'}`;
    if (t.type === 'inversion') return `${acc} → ${assetById.get(t.assetId ?? '')?.name ?? 'activo'}`;
    const cat = catById.get(t.categoryId ?? '')?.name;
    return cat ? `${cat} · ${acc}` : acc;
  }

  function amountEl(t: Transaction) {
    const cur = { currency: accById.get(t.accountId)?.currency };
    if (t.type === 'ingreso') return <span className="amt in">+{fmt(t.amount, cur)}</span>;
    if (t.type === 'gasto') return <span className="amt">−{fmt(t.amount, cur)}</span>;
    return <span className="amt neutral">{fmt(t.amount, cur)}</span>;
  }

  return (
    <>
      <MonthNav month={month} setMonth={setMonth} />

      <dl className="readout card">
        <div><dt>Ingresos</dt><dd className="pos">{fmt(totals.income, { compact: true })}</dd></div>
        <div><dt>Gastos</dt><dd>{fmt(totals.expenses, { compact: true })}</dd></div>
        <div><dt>Ahorro</dt><dd>{fmt(totals.savings, { compact: true })}</dd></div>
      </dl>

      <div className="toolbar">
        <label className="search">
          <Icon name="buscar" size={20} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar" aria-label="Buscar movimientos de este mes" />
        </label>
        <button className="btn" onClick={openDomis}>
          <Icon name="repetir" size={18} />Domiciliados{recurrents.length > 0 ? ` (${recurrents.filter((r) => r.active).length})` : ''}
        </button>
      </div>

      <div className="chips scroll" role="group" aria-label="Filtrar por tipo">
        {FILTERS.map((f) => (
          <button key={f.id} className="chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>
        ))}
      </div>

      {groups.length === 0 && (
        <div className="card">
          {monthTxs.length === 0 ? (
            <Empty text="Aún no hay movimientos este mes. Pulsa + para registrar el primero." />
          ) : (
            <>
              <Empty text="Ningún movimiento de este mes coincide con tu búsqueda." />
              <button className="btn center" onClick={() => { setQuery(''); setFilter('todos'); }}>Quitar filtros</button>
            </>
          )}
        </div>
      )}

      {groups.map((g) => (
        <section key={g.date}>
          <h2 className="day-head">{dayLabel(g.date)}</h2>
          <div className="card list">
            {g.items.map((t) => (
              <button key={t.id} className="tx-row" onClick={() => setEditId(t.id)}>
                <span className="ico" aria-hidden="true">{icon(t)}</span>
                <span className="mid">
                  <span className="t">{title(t)}</span>
                  <span className="s">
                    {t.recurrentId && <Icon name="repetir" size={13} aria-hidden={undefined} role="img" aria-label="Domiciliado" />}
                    {subtitle(t)}
                  </span>
                </span>
                {amountEl(t)}
              </button>
            ))}
          </div>
        </section>
      ))}

      {editId && <TransactionForm txId={editId} onClose={() => setEditId(null)} />}
    </>
  );
}
