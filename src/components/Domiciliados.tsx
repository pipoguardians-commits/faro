import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db';
import type { Recurrent, RecurrentFreq, TxType } from '../types';
import { todayISO } from '../lib/dates';
import { centsToInput, fmt, parseAmount } from '../lib/money';
import { nextOccurrence, postDueRecurrents, scheduleLabel } from '../lib/recurrents';
import { Empty, Modal } from './ui';

const TYPE_LABELS: Record<TxType, string> = {
  gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Transfer.', inversion: 'Inversión',
};

const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function RecurrentForm({ rec, onClose }: { rec?: Recurrent; onClose: () => void }) {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const assets = useLiveQuery(() => db.assets.toArray(), []) ?? [];

  const [name, setName] = useState(rec?.name ?? '');
  const [type, setType] = useState<TxType>(rec?.type ?? 'gasto');
  const [amountText, setAmountText] = useState(rec ? centsToInput(rec.amount) : '');
  const [amountToText, setAmountToText] = useState(rec?.amountTo ? centsToInput(rec.amountTo) : '');
  const [accountId, setAccountId] = useState(rec?.accountId ?? '');
  const [toAccountId, setToAccountId] = useState(rec?.toAccountId ?? '');
  const [categoryId, setCategoryId] = useState(rec?.categoryId ?? '');
  const [assetId, setAssetId] = useState(rec?.assetId ?? '');
  const [freq, setFreq] = useState<RecurrentFreq>(rec?.freq ?? 'mensual');
  const [day, setDay] = useState(rec?.day ?? 1);
  const [weekday, setWeekday] = useState(rec?.weekday ?? 1);
  const [month, setMonth] = useState(rec?.month ?? 1);
  const [startDate, setStartDate] = useState(rec?.startDate ?? todayISO());
  const [error, setError] = useState('');

  if (!accountId && accounts.length > 0 && !rec) setAccountId(accounts[0].id);

  const account = accounts.find((a) => a.id === accountId);
  const toAccount = accounts.find((a) => a.id === toAccountId);
  const asset = assets.find((a) => a.id === assetId);
  const crossCurrency =
    (type === 'transferencia' && toAccount && account && toAccount.currency !== account.currency) ||
    (type === 'inversion' && asset && account && asset.currency !== account.currency);
  const catOptions = categories.filter((c) => (type === 'ingreso' ? c.group === 'ingreso' : c.group !== 'ingreso'));

  async function save() {
    const amount = parseAmount(amountText);
    if (!name.trim()) return setError('Ponle nombre (Netflix, Renta…).');
    if (!isFinite(amount) || amount <= 0) return setError('Introduce un importe válido.');
    if (!accountId) return setError('Elige una cuenta.');
    if ((type === 'gasto' || type === 'ingreso') && !categoryId) return setError('Elige una categoría.');
    if (type === 'transferencia' && (!toAccountId || toAccountId === accountId)) return setError('Elige una cuenta de destino distinta.');
    if (type === 'inversion' && !assetId) return setError('Elige un activo (créalo antes desde una aportación).');
    let amountTo: number | undefined;
    if (crossCurrency) {
      amountTo = parseAmount(amountToText);
      if (!isFinite(amountTo) || amountTo <= 0) return setError('Indica cuánto llega en la moneda de destino.');
    }

    const data: Recurrent = {
      id: rec?.id ?? uid(),
      name: name.trim(),
      type,
      amount,
      amountTo,
      accountId,
      toAccountId: type === 'transferencia' ? toAccountId : undefined,
      categoryId: type === 'gasto' || type === 'ingreso' ? categoryId : undefined,
      assetId: type === 'inversion' ? assetId : undefined,
      freq,
      day: Math.min(31, Math.max(1, day)),
      weekday,
      month,
      startDate,
      active: rec?.active ?? true,
      lastPosted: rec?.lastPosted,
    };
    await db.recurrents.put(data);
    await postDueRecurrents(); // si la fecha ya pasó, registra los cargos pendientes
    onClose();
  }

  async function remove() {
    if (!rec) return;
    if (!confirm(`¿Eliminar el domiciliado «${rec.name}»? Los movimientos ya registrados se conservan.`)) return;
    await db.recurrents.delete(rec.id);
    onClose();
  }

  return (
    <Modal title={rec ? 'Editar domiciliado' : 'Nuevo domiciliado'} onClose={onClose}>
      <div className="segmented">
        {(Object.keys(TYPE_LABELS) as TxType[]).map((t) => (
          <button key={t} className={type === t ? 'on' : ''} onClick={() => setType(t)}>{TYPE_LABELS[t]}</button>
        ))}
      </div>
      <label className="field">
        <span>Nombre</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Netflix, Renta, Nómina…" autoFocus={!rec} />
      </label>
      <div className="grid2">
        <label className="field">
          <span>Importe {account ? `(${account.currency})` : ''}</span>
          <input inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="0,00" />
        </label>
        <label className="field">
          <span>{type === 'ingreso' ? 'A la cuenta' : 'Desde la cuenta'}</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.goal ? `${a.goal.emoji} ` : ''}{a.name} · {a.currency}</option>)}
          </select>
        </label>
      </div>
      {type === 'transferencia' && (
        <label className="field">
          <span>Hacia la cuenta</span>
          <select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
            <option value="">Elegir…</option>
            {accounts.filter((a) => a.id !== accountId).map((a) => (
              <option key={a.id} value={a.id}>{a.goal ? `${a.goal.emoji} ` : ''}{a.name} · {a.currency}</option>
            ))}
          </select>
        </label>
      )}
      {(type === 'gasto' || type === 'ingreso') && (
        <label className="field">
          <span>Categoría</span>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Elegir…</option>
            {catOptions.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
          </select>
        </label>
      )}
      {type === 'inversion' && (
        <label className="field">
          <span>Activo</span>
          <select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
            <option value="">Elegir…</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}
          </select>
        </label>
      )}
      {crossCurrency && (
        <label className="field">
          <span>Llega al destino ({type === 'inversion' ? asset?.currency : toAccount?.currency})</span>
          <input inputMode="decimal" value={amountToText} onChange={(e) => setAmountToText(e.target.value)} placeholder="0,00" />
        </label>
      )}
      <div className="grid2">
        <label className="field">
          <span>Frecuencia</span>
          <select value={freq} onChange={(e) => setFreq(e.target.value as RecurrentFreq)}>
            <option value="mensual">Mensual</option>
            <option value="semanal">Semanal</option>
            <option value="anual">Anual</option>
          </select>
        </label>
        {freq === 'mensual' && (
          <label className="field">
            <span>Día del mes</span>
            <input type="number" min={1} max={31} value={day} onChange={(e) => setDay(Number(e.target.value))} />
          </label>
        )}
        {freq === 'semanal' && (
          <label className="field">
            <span>Día de la semana</span>
            <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
              {WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}
            </select>
          </label>
        )}
        {freq === 'anual' && (
          <label className="field">
            <span>Mes y día</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))} style={{ flex: 1 }}>
                {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
              <input type="number" min={1} max={31} value={day} onChange={(e) => setDay(Number(e.target.value))} style={{ width: 70 }} />
            </div>
          </label>
        )}
      </div>
      <label className="field">
        <span>Empieza a partir de</span>
        <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      </label>
      <p className="footnote" style={{ marginTop: 0 }}>
        Faro registrará este movimiento por ti cuando llegue la fecha (y al abrir la app se pondrá al día con lo pendiente). El asesor te avisará si el saldo no alcanza para los próximos cargos.
      </p>
      {error && <p style={{ color: 'var(--crit)', fontSize: 13.5 }}>{error}</p>}
      <div className="btn-row" style={{ marginTop: 6 }}>
        <button className="btn primary" style={{ flex: 1 }} onClick={save}>{rec ? 'Guardar' : 'Crear domiciliado'}</button>
        {rec && <button className="btn danger" onClick={remove}>Eliminar</button>}
        <button className="btn" onClick={onClose}>Cancelar</button>
      </div>
    </Modal>
  );
}

export function Domiciliados({ onClose }: { onClose: () => void }) {
  const recs = useLiveQuery(() => db.recurrents.toArray(), []) ?? [];
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const [editing, setEditing] = useState<Recurrent | null>(null);
  const [creating, setCreating] = useState(false);
  const accById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const today = todayISO();

  const sorted = [...recs].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));

  return (
    <Modal title="🔁 Pagos domiciliados" onClose={onClose}>
      {sorted.length === 0 && (
        <Empty icon="🪄" text="Domicilia tu renta, la nómina, las suscripciones o tu ahorro mensual y Faro los registrará solo, puntual como un reloj." />
      )}
      {sorted.map((rec) => {
        const acc = accById.get(rec.accountId);
        const next = rec.active ? nextOccurrence(rec, rec.lastPosted && rec.lastPosted >= today ? rec.lastPosted : today) : null;
        return (
          <div className="up-row" key={rec.id}>
            <button className="up-date" style={{ border: 'none', cursor: 'pointer' }} onClick={() => setEditing(rec)} aria-label={`Editar ${rec.name}`}>
              {next ? (<><b>{Number(next.slice(8, 10))}</b>{MONTHS[Number(next.slice(5, 7)) - 1].slice(0, 3).toLowerCase()}</>) : '⏸'}
            </button>
            <button className="up-mid" style={{ border: 'none', background: 'transparent', textAlign: 'left', cursor: 'pointer', padding: 0 }} onClick={() => setEditing(rec)}>
              <div className="t">{rec.name}</div>
              <div className="s">{scheduleLabel(rec)} · {acc?.name ?? '¿?'}</div>
            </button>
            <span className="up-amt">{rec.type === 'ingreso' ? '+' : ''}{fmt(rec.amount, { currency: acc?.currency })}</span>
            <button
              className={`chip ${rec.active ? 'on' : ''}`}
              onClick={() => db.recurrents.update(rec.id, { active: !rec.active })}
              title={rec.active ? 'Pausar' : 'Reanudar'}
            >
              {rec.active ? 'Activo' : 'Pausado'}
            </button>
          </div>
        );
      })}
      <div className="btn-row" style={{ marginTop: 14 }}>
        <button className="btn primary" onClick={() => setCreating(true)}>＋ Nuevo domiciliado</button>
      </div>

      {creating && <RecurrentForm onClose={() => setCreating(false)} />}
      {editing && <RecurrentForm rec={editing} onClose={() => setEditing(null)} />}
    </Modal>
  );
}
