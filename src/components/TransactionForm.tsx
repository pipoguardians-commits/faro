import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db';
import type { AssetKind, Transaction, TxType } from '../types';
import { todayISO } from '../lib/dates';
import { centsToInput, parseAmount } from '../lib/money';
import { KNOWN_CURRENCIES, MAIN_CURRENCIES } from '../lib/fx';
import { Modal } from './ui';

const TYPE_LABELS: Record<TxType, string> = {
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  transferencia: 'Transfer.',
  inversion: 'Inversión',
};

interface Props {
  txId?: string;
  defaultType?: TxType;
  defaultAssetId?: string;
  defaultToAccountId?: string;
  onClose: () => void;
}

export function TransactionForm({ txId, defaultType, defaultAssetId, defaultToAccountId, onClose }: Props) {
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? [];
  const assets = useLiveQuery(() => db.assets.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('app'), []);

  const [type, setType] = useState<TxType>(defaultType ?? 'gasto');
  const [amountText, setAmountText] = useState('');
  const [amountToText, setAmountToText] = useState('');
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState(defaultToAccountId ?? '');
  const [categoryId, setCategoryId] = useState('');
  const [assetId, setAssetId] = useState(defaultAssetId ?? '');
  const [note, setNote] = useState('');
  const [newAssetName, setNewAssetName] = useState('');
  const [newAssetKind, setNewAssetKind] = useState<AssetKind>('fondo');
  const [newAssetCurrency, setNewAssetCurrency] = useState('');
  const [error, setError] = useState('');

  // Carga al editar
  useEffect(() => {
    if (!txId) return;
    db.transactions.get(txId).then((t) => {
      if (!t) return;
      setType(t.type);
      setAmountText(centsToInput(t.amount));
      setAmountToText(t.amountTo != null ? centsToInput(t.amountTo) : '');
      setDate(t.date);
      setAccountId(t.accountId);
      setToAccountId(t.toAccountId ?? '');
      setCategoryId(t.categoryId ?? '');
      setAssetId(t.assetId ?? '');
      setNote(t.note ?? '');
    });
  }, [txId]);

  // Valores por defecto cuando cargan las cuentas
  useEffect(() => {
    if (!accountId && accounts.length > 0 && !txId) {
      const firstNormal = accounts.find((a) => !a.goal) ?? accounts[0];
      setAccountId(firstNormal.id);
    }
  }, [accounts, accountId, txId]);

  const account = accounts.find((a) => a.id === accountId);
  const toAccount = accounts.find((a) => a.id === toAccountId);
  const asset = assets.find((a) => a.id === assetId);
  const accCurrency = account?.currency ?? settings?.currency ?? '';
  const newAssetCur = newAssetCurrency || accCurrency;
  const destCurrency = type === 'transferencia'
    ? toAccount?.currency
    : type === 'inversion'
      ? (assetId === '_new' ? newAssetCur : asset?.currency)
      : undefined;
  const crossCurrency = !!destCurrency && destCurrency !== accCurrency;

  const catOptions = useMemo(
    () => categories.filter((c) => (type === 'ingreso' ? c.group === 'ingreso' : c.group !== 'ingreso')),
    [categories, type],
  );

  useEffect(() => {
    if (categoryId && !catOptions.some((c) => c.id === categoryId)) setCategoryId('');
  }, [type, catOptions, categoryId]);

  async function save() {
    const amount = parseAmount(amountText);
    if (!isFinite(amount) || amount <= 0) return setError('Introduce un importe válido.');
    if (!accountId) return setError('Elige una cuenta.');
    if ((type === 'gasto' || type === 'ingreso') && !categoryId) return setError('Elige una categoría.');
    if (type === 'transferencia') {
      if (!toAccountId) return setError('Elige la cuenta de destino.');
      if (toAccountId === accountId) return setError('Origen y destino no pueden ser la misma cuenta.');
    }
    let amountTo: number | undefined;
    if (crossCurrency) {
      amountTo = parseAmount(amountToText);
      if (!isFinite(amountTo) || amountTo <= 0) {
        return setError(`Indica cuánto llega en ${destCurrency} (cambian las monedas).`);
      }
    }

    let finalAssetId = assetId;
    if (type === 'inversion') {
      if (assetId === '_new') {
        if (!newAssetName.trim()) return setError('Ponle nombre al nuevo activo.');
        finalAssetId = uid();
        await db.assets.add({
          id: finalAssetId,
          name: newAssetName.trim(),
          kind: newAssetKind,
          currency: newAssetCur,
          currentValue: amountTo ?? amount,
          valueUpdatedAt: date,
        });
      } else if (!assetId) {
        return setError('Elige un activo (o crea uno nuevo).');
      }
    }

    const tx: Transaction = {
      id: txId ?? uid(),
      date,
      type,
      amount,
      amountTo,
      accountId,
      toAccountId: type === 'transferencia' ? toAccountId : undefined,
      categoryId: type === 'gasto' || type === 'ingreso' ? categoryId : undefined,
      assetId: type === 'inversion' ? finalAssetId : undefined,
      note: note.trim() || undefined,
    };
    await db.transactions.put(tx);
    onClose();
  }

  async function remove() {
    if (!txId) return;
    if (!confirm('¿Eliminar este movimiento?')) return;
    await db.transactions.delete(txId);
    onClose();
  }

  const accLabel = (a: typeof accounts[number]) =>
    `${a.goal ? `${a.goal.emoji} ` : ''}${a.name} · ${a.currency}`;

  return (
    <Modal title={txId ? 'Editar movimiento' : 'Nuevo movimiento'} onClose={onClose}>
      <div className="segmented">
        {(Object.keys(TYPE_LABELS) as TxType[]).map((t) => (
          <button key={t} className={type === t ? 'on' : ''} onClick={() => setType(t)}>
            {TYPE_LABELS[t]}
          </button>
        ))}
      </div>

      <div className="grid2">
        <label className="field">
          <span>Importe {accCurrency && `(${accCurrency})`}</span>
          <input
            inputMode="decimal"
            placeholder="0,00"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            autoFocus={!txId}
          />
        </label>
        <label className="field">
          <span>Fecha</span>
          <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>

      <label className="field">
        <span>{type === 'transferencia' ? 'Desde la cuenta' : type === 'ingreso' ? 'A la cuenta' : 'Cuenta'}</span>
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{accLabel(a)}</option>)}
        </select>
      </label>

      {type === 'transferencia' && (
        <label className="field">
          <span>Hacia la cuenta</span>
          <select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
            <option value="">Elegir…</option>
            {accounts.filter((a) => a.id !== accountId).map((a) => (
              <option key={a.id} value={a.id}>{accLabel(a)}{a.type === 'ahorro' && !a.goal ? ' · ahorro' : ''}</option>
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
        <>
          <label className="field">
            <span>Activo</span>
            <select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
              <option value="">Elegir…</option>
              {assets.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}
              <option value="_new">＋ Nuevo activo…</option>
            </select>
          </label>
          {assetId === '_new' && (
            <>
              <div className="grid2">
                <label className="field">
                  <span>Nombre del activo</span>
                  <input value={newAssetName} onChange={(e) => setNewAssetName(e.target.value)} placeholder="Fondo indexado…" />
                </label>
                <label className="field">
                  <span>Tipo</span>
                  <select value={newAssetKind} onChange={(e) => setNewAssetKind(e.target.value as AssetKind)}>
                    <option value="fondo">Fondo / ETF</option>
                    <option value="acciones">Acciones</option>
                    <option value="cripto">Cripto</option>
                    <option value="inmueble">Inmueble</option>
                    <option value="otro">Otro</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Moneda del activo</span>
                <select value={newAssetCur} onChange={(e) => setNewAssetCurrency(e.target.value)}>
                  {MAIN_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  {KNOWN_CURRENCIES.filter((c) => !MAIN_CURRENCIES.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </>
          )}
        </>
      )}

      {crossCurrency && (
        <label className="field">
          <span>Llega al destino ({destCurrency})</span>
          <input
            inputMode="decimal"
            placeholder="0,00"
            value={amountToText}
            onChange={(e) => setAmountToText(e.target.value)}
          />
        </label>
      )}

      <label className="field">
        <span>Nota (opcional)</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Supermercado, Netflix…" />
      </label>

      {type === 'transferencia' && (
        <p className="footnote" style={{ marginTop: 0 }}>
          Si el destino es una cuenta de ahorro o una meta, esta transferencia cuenta como «Ahorro e inversión» en tu plan del mes.
        </p>
      )}
      {type === 'inversion' && (
        <p className="footnote" style={{ marginTop: 0 }}>
          Las aportaciones cuentan como «Ahorro e inversión» dentro de tu plan mensual.
        </p>
      )}

      {error && <p style={{ color: 'var(--crit)', fontSize: 13.5 }}>{error}</p>}

      <div className="btn-row" style={{ marginTop: 6 }}>
        <button className="btn primary" style={{ flex: 1 }} onClick={save}>
          {txId ? 'Guardar cambios' : 'Añadir'}
        </button>
        {txId && <button className="btn danger" onClick={remove}>Eliminar</button>}
        <button className="btn" onClick={onClose}>Cancelar</button>
      </div>
    </Modal>
  );
}
