import { useState } from 'react';
import { db, uid } from '../db';
import type { Account } from '../types';
import { useData } from '../lib/data';
import { monthsBetween, shortDate, todayISO } from '../lib/dates';
import { askConfirm } from '../lib/feedback';
import { centsToInput, fmt, parseAmount } from '../lib/money';
import { accountBalance, goalAccounts } from '../lib/finance';
import { Progress } from './charts';
import { AmountEcho, Empty, FormError, Modal } from './ui';
import { TransactionForm } from './TransactionForm';

const EMOJIS = ['🎯', '🏖️', '📱', '🚗', '🏠', '🎓', '💍', '🎮', '✈️', '🐶', '🎸', '🛡️'];

function GoalForm({ account, onClose }: { account?: Account; onClose: () => void }) {
  const { settings, txs } = useData();
  const currency = account?.currency ?? settings?.currency;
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
    const balance = accountBalance(account, txs);
    if (balance !== 0) {
      setError(`La meta aún tiene ${fmt(balance, { currency: account.currency })}. Transfiere ese dinero a otra cuenta antes de eliminarla, para no perder el rastro.`);
      return;
    }
    if (!await askConfirm({ title: `¿Eliminar «${account.name}»?`, body: 'La meta está vacía. Se borrará su objetivo y su fecha.', action: 'Eliminar meta' })) return;
    await db.accounts.delete(account.id);
    onClose();
  }

  return (
    <Modal title={account ? 'Editar meta' : 'Nueva meta de ahorro'} onClose={onClose}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
      <label className="field">
        <span>¿Para qué estás ahorrando?</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Vacaciones, nuevo teléfono…" data-autofocus={account ? undefined : true} />
      </label>
      <fieldset className="field">
        <legend>Elige un icono</legend>
        <div className="chips">
          {EMOJIS.map((em) => (
            <button key={em} type="button" className="chip emoji" aria-pressed={emoji === em} onClick={() => setEmoji(em)}>{em}</button>
          ))}
        </div>
      </fieldset>
      <div className="grid2">
        <label className="field">
          <span>Objetivo ({currency})</span>
          <input inputMode="decimal" value={targetText} onChange={(e) => setTargetText(e.target.value)} placeholder="0" />
          <AmountEcho text={targetText} currency={currency} />
        </label>
        <label className="field">
          <span>Fecha límite (opcional)</span>
          <input type="date" value={dateText} min={todayISO()} onChange={(e) => setDateText(e.target.value)} />
        </label>
      </div>
      <p className="footnote">
        Cada meta es un apartado con su propio saldo, como las cajitas de Nu o Ualá: mueves dinero dentro y fuera cuando quieras, y lo que apartes cuenta como ahorro en tu plan del mes.
      </p>
      {error && <FormError text={error} />}
      <div className="actions">
        {account && <button type="button" className="btn danger" onClick={remove}>Eliminar</button>}
        <button type="submit" className="btn primary">{account ? 'Guardar cambios' : 'Crear meta'}</button>
      </div>
      </form>
    </Modal>
  );
}

export function MetasCard({ compact }: { compact?: boolean }) {
  const { accounts, txs } = useData();
  const [editing, setEditing] = useState<Account | null>(null);
  const [creating, setCreating] = useState(false);
  const [aportarTo, setAportarTo] = useState<string | null>(null);

  const goals = goalAccounts(accounts);
  const shown = compact ? goals.slice(0, 3) : goals;
  const today = todayISO();

  return (
    <section className="card">
      <div className="card-head">
        <h2>Metas de ahorro</h2>
        <button className="link" onClick={() => setCreating(true)}>Nueva meta</button>
      </div>
      {goals.length === 0 && (
        <Empty text="Crea tu primera meta: unas vacaciones, un teléfono, tu colchón… y aparta dinero para ella cuando quieras." />
      )}
      {shown.map((acc) => {
        const goal = acc.goal!;
        const balance = accountBalance(acc, txs);
        const pct = goal.target > 0 ? balance / goal.target : 0;
        const done = balance >= goal.target;
        const cur = { currency: acc.currency };
        let hint: string | null = null;
        if (done) {
          hint = '¡Conseguida!';
        } else if (goal.targetDate && goal.targetDate > today) {
          const months = Math.max(0.25, monthsBetween(today, goal.targetDate));
          hint = `${fmt(Math.ceil((goal.target - balance) / months), cur)}/mes para llegar el ${shortDate(goal.targetDate)}`;
        } else if (goal.targetDate) {
          hint = 'La fecha límite ya pasó: ajusta el objetivo o la fecha.';
        }
        return (
          <div className="goal-row" key={acc.id}>
            <button className="goal-ico" onClick={() => setEditing(acc)} aria-label={`Editar ${acc.name}`}>{goal.emoji}</button>
            <div className="goal-mid">
              <span className="gname">{acc.name}</span>
              <span className="gnums"><b>{fmt(balance, { ...cur, compact: true })}</b> de {fmt(goal.target, { ...cur, compact: true })} · {Math.min(999, Math.round(pct * 100))} %</span>
            </div>
            <button className="btn small" onClick={() => setAportarTo(acc.id)} aria-label={`Apartar dinero para ${acc.name}`}>Apartar</button>
            <div className="goal-bar">
              <Progress goal value={balance} max={goal.target} label={`Avance de ${acc.name}`} />
              {hint && <span className="footnote">{hint}</span>}
            </div>
          </div>
        );
      })}

      {creating && <GoalForm onClose={() => setCreating(false)} />}
      {editing && <GoalForm account={editing} onClose={() => setEditing(null)} />}
      {aportarTo && (
        <TransactionForm defaultType="transferencia" defaultToAccountId={aportarTo} onClose={() => setAportarTo(null)} />
      )}
    </section>
  );
}
