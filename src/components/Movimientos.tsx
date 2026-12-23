import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Transaction, TxType } from '../types';
import { dayLabel } from '../lib/dates';
import { fmt } from '../lib/money';
import { inMonth } from '../lib/finance';
import { Empty, MonthNav } from './ui';
import { TransactionForm } from './TransactionForm';

type Filter = 'todos' | TxType;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'gasto', label: 'Gastos' },
  { id: 'ingreso', label: 'Ingresos' },
  { id: 'transferencia', label: 'Transfer.' },
  { id: 'inversion', label: 'Inversiones' },
];

export function Movimientos({ month, setMonth, openDomis }: {
  month: string;
  setMonth: (m: string) => void;
  openDomis: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('todos');
  const [editId, setEditId] = useState<string | null>(null);

  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const assets = useLiveQuery(() => db.assets.toArray(), []) ?? [];
  const recurrents = useLiveQuery(() => db.recurrents.toArray(), []) ?? [];

  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const list = inMonth(txs, month)
    .filter((t) => filter === 'todos' || t.type === filter)
    .sort((a, b) => b.date.localeCompare(a.date));

  const groups: { date: string; items: Transaction[] }[] = [];
  for (const t of list) {
    const g = groups[groups.length - 1];
    if (g && g.date === t.date) g.items.push(t);
    else groups.push({ date: t.date, items: [t] });
  }

  function icon(t: Transaction): string {
    if (t.type === 'transferencia') {
      const dest = accById.get(t.toAccountId ?? '');
      return dest?.goal?.emoji ?? '🔁';
    }
    if (t.type === 'inversion') return '📈';
    return catById.get(t.categoryId ?? '')?.emoji ?? '💶';
  }

  function subtitle(t: Transaction): string {
    const acc = accById.get(t.accountId)?.name ?? '¿?';
    const pre = t.recurrentId ? '🔁 ' : '';
    if (t.type === 'transferencia') return `${pre}${acc} → ${accById.get(t.toAccountId ?? '')?.name ?? '¿?'}`;
    if (t.type === 'inversion') return `${pre}${acc} → ${assetById.get(t.assetId ?? '')?.name ?? 'activo'}`;
    const cat = catById.get(t.categoryId ?? '')?.name;
    return pre + (cat ? `${cat} · ${acc}` : acc);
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

      <div className="chips">
        {FILTERS.map((f) => (
          <button key={f.id} className={`chip ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
        <button className="chip" onClick={openDomis} style={{ marginLeft: 'auto' }}>
          🔁 Domiciliados{recurrents.length > 0 ? ` (${recurrents.filter((r) => r.active).length})` : ''}
        </button>
      </div>

      {groups.length === 0 && (
        <div className="card">
          <Empty icon="🗒️" text="No hay movimientos con este filtro. Pulsa ＋ para registrar el primero." />
        </div>
      )}

      {groups.map((g) => (
        <div key={g.date}>
          <div className="day-head">{dayLabel(g.date)}</div>
          {g.items.map((t) => (
            <button key={t.id} className="tx-row" onClick={() => setEditId(t.id)}>
              <span className="ico">{icon(t)}</span>
              <span className="mid">
                <div className="t">{t.note || catById.get(t.categoryId ?? '')?.name || (t.type === 'transferencia' ? 'Transferencia' : t.type === 'inversion' ? 'Aportación' : 'Movimiento')}</div>
                <div className="s">{subtitle(t)}</div>
              </span>
              {amountEl(t)}
            </button>
          ))}
        </div>
      ))}

      {editId && <TransactionForm txId={editId} onClose={() => setEditId(null)} />}
    </>
  );
}
