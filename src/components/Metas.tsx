import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db';
import type { Account } from '../types';
import { monthsBetween, todayISO } from '../lib/dates';
import { centsToInput, fmt, parseAmount } from '../lib/money';
import { accountBalance, goalAccounts } from '../lib/finance';
import { Progress } from './charts';
import { Empty, Modal } from './ui';
import { TransactionForm } from './TransactionForm';

const EMOJIS = ['🎯', '🏖️', '📱', '🚗', '🏠', '🎓', '💍', '🎮', '✈️', '🐶', '🎸', '🛡️'];

function GoalForm({ account, onClose }: { account?: Account; onClose: () => void }) {
  const settings = useLiveQuery(() => db.settings.get('app'), []);
  const [name, setName] = useState(account?.name ?? '');
  const [emoji, setEmoji] = useState(account?.goal?.emoji ?? '🎯');
  const [targetText, setTargetText] = useState(account?.goal ? centsToInput(account.goal.target) : '');
  const [dateText, setDateText] = useState(account?.goal?.targetDate ?? '');
  const [error, setError] = useState('');

  async function save() {
    const target = parseAmount(targetText);
    if (!name.trim()) return setError('Ponle nombre a tu meta.');
    if (!isFinite(target) || target <= 0) return setError('Indica cuánto quieres juntar.');
    if (account) {
      await db.accounts.update(account.id, {
        name: name.trim(),
        goal: { ...account.goal!, emoji, target, targetDate: dateText || undefined },
      });
    } else {
      await db.accounts.add({
        id: uid(),
        name: name.trim(),
        type: 'ahorro',
        currency: settings?.currency ?? 'MXN',
        initialBalance: 0,
        goal: { emoji, target, targetDate: dateText || undefined, createdAt: todayISO() },
      });
    }
    onClose();
  }

  async function remove() {
    if (!account) return;
    const balance = accountBalance(account, await db.transactions.toArray());
    if (balance !== 0) {
      setError(`La meta aún tiene ${fmt(balance, { currency: account.currency })}. Transfiere ese dinero a otra cuenta antes de eliminarla, para no perder el rastro.`);
      return;
    }
    if (!confirm(`¿Eliminar la meta «${account.name}»?`)) return;
    await db.accounts.delete(account.id);
    onClose();
  }

  return (
    <Modal title={account ? 'Editar meta' : 'Nueva meta de ahorro'} onClose={onClose}>
      <label className="field">
        <span>¿Para qué estás ahorrando?</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vacaciones, nuevo teléfono…" autoFocus={!account} />
      </label>
      <div className="field">
        <span>Elige un icono</span>
        <div className="chips">
          {EMOJIS.map((em) => (
            <button key={em} type="button" className={`chip ${emoji === em ? 'on' : ''}`} onClick={() => setEmoji(em)}>{em}</button>
          ))}
        </div>
      </div>
      <div className="grid2">
        <label className="field">
          <span>Objetivo ({settings?.currency ?? ''})</span>
          <input inputMode="decimal" value={targetText} onChange={(e) => setTargetText(e.target.value)} placeholder="0,00" />
        </label>
        <label className="field">
          <span>Fecha límite (opcional)</span>
          <input type="date" value={dateText} min={todayISO()} onChange={(e) => setDateText(e.target.value)} />
        </label>
      </div>
      <p className="footnote" style={{ marginTop: 0 }}>
        Cada meta es un apartado con su propio saldo, como las cajitas de Nu o Ualá: mueves dinero dentro y fuera cuando quieras, y lo que apartes cuenta como ahorro en tu plan del mes.
      </p>
      {error && <p style={{ color: 'var(--crit)', fontSize: 13.5 }}>{error}</p>}
      <div className="btn-row" style={{ marginTop: 6 }}>
        <button className="btn primary" style={{ flex: 1 }} onClick={save}>{account ? 'Guardar' : 'Crear meta'}</button>
        {account && <button className="btn danger" onClick={remove}>Eliminar</button>}
        <button className="btn" onClick={onClose}>Cancelar</button>
      </div>
    </Modal>
  );
}

export function MetasCard({ compact }: { compact?: boolean }) {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const [editing, setEditing] = useState<Account | null>(null);
  const [creating, setCreating] = useState(false);
  const [aportarTo, setAportarTo] = useState<string | null>(null);

  const goals = goalAccounts(accounts);
  const shown = compact ? goals.slice(0, 3) : goals;
  const today = todayISO();

  return (
    <div className="card">
      <h2>🎯 Metas de ahorro</h2>
      {goals.length === 0 && (
        <Empty icon="🌟" text="Crea tu primera meta: unas vacaciones, un teléfono, tu colchón… y ve cómo crece poquito a poquito." />
      )}
      {shown.map((acc) => {
        const goal = acc.goal!;
        const balance = accountBalance(acc, txs);
        const pct = goal.target > 0 ? balance / goal.target : 0;
        const done = balance >= goal.target;
        const cur = { currency: acc.currency };
        let hint: string | null = null;
        if (done) {
          hint = '¡Conseguida! 🎉';
        } else if (goal.targetDate && goal.targetDate > today) {
          const months = Math.max(0.25, monthsBetween(today, goal.targetDate));
          hint = `${fmt(Math.ceil((goal.target - balance) / months), cur)}/mes para llegar el ${goal.targetDate}`;
        } else if (goal.targetDate) {
          hint = 'La fecha límite ya pasó: ajusta el objetivo o la fecha.';
        }
        return (
          <div className="goal-row" key={acc.id}>
            <button className="goal-ico" style={{ border: 'none', cursor: 'pointer' }} onClick={() => setEditing(acc)} aria-label={`Editar ${acc.name}`}>
              {goal.emoji}
            </button>
            <div className="goal-mid">
              <div className="gt">
                <span className="gname">{acc.name}</span>
                <span className="gnums"><b>{fmt(balance, cur)}</b> de {fmt(goal.target, cur)} · {Math.min(999, Math.round(pct * 100))} %</span>
              </div>
              <div className="progress"><i className={done ? 'done' : ''} style={{ width: `${Math.min(100, pct * 100)}%` }} /></div>
              {hint && <span className="footnote">{hint}</span>}
            </div>
            <button className="btn small" onClick={() => setAportarTo(acc.id)}>Apartar</button>
          </div>
        );
      })}
      <div className="btn-row" style={{ marginTop: 12 }}>
        <button className="btn primary" onClick={() => setCreating(true)}>＋ Nueva meta</button>
      </div>

      {creating && <GoalForm onClose={() => setCreating(false)} />}
      {editing && <GoalForm account={editing} onClose={() => setEditing(null)} />}
      {aportarTo && (
        <TransactionForm defaultType="transferencia" defaultToAccountId={aportarTo} onClose={() => setAportarTo(null)} />
      )}
    </div>
  );
}
