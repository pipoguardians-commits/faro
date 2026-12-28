import { useEffect, useMemo, useRef, useState } from 'react';
import { db, uid } from '../db';
import type { AssetKind, Transaction, TxType } from '../types';
import { todayISO } from '../lib/dates';
import { centsToInput, parseAmount } from '../lib/money';
import { KNOWN_CURRENCIES, MAIN_CURRENCIES } from '../lib/fx';
import { useData } from '../lib/data';
import { showToast } from '../lib/feedback';
import { defaultAccountId } from '../lib/finance';
import { AmountEcho, FormError, Modal, TypePicker } from './ui';

const SAVED: Record<TxType, string> = {
  gasto: 'Gasto registrado', ingreso: 'Ingreso registrado',
  transferencia: 'Dinero movido', inversion: 'Aportación registrada',
};

const NOUN: Record<TxType, string> = {
  gasto: 'gasto', ingreso: 'ingreso', transferencia: 'movimiento', inversion: 'aportación',
};

interface Props {
  txId?: string;
  defaultType?: TxType;
  defaultAssetId?: string;
  defaultToAccountId?: string;
  onClose: () => void;
}

export function TransactionForm({ txId, defaultType, defaultAssetId, defaultToAccountId, onClose }: Props) {

  const { accounts, categories, assets, settings, txs } = useData();
  const [original] = useState(() => txs.find((t) => t.id === txId));
  const saving = useRef(false);

  const [type, setType] = useState<TxType>(original?.type ?? defaultType ?? 'gasto');
  const [amountText, setAmountText] = useState(original ? centsToInput(original.amount) : '');
  const [amountToText, setAmountToText] = useState(original?.amountTo != null ? centsToInput(original.amountTo) : '');
  const [date, setDate] = useState(original?.date ?? todayISO());
  const [accountId, setAccountId] = useState(original?.accountId ?? defaultAccountId(accounts));
  const [toAccountId, setToAccountId] = useState(original?.toAccountId ?? defaultToAccountId ?? '');
  const [categoryId, setCategoryId] = useState(original?.categoryId ?? '');
  const [assetId, setAssetId] = useState(original?.assetId ?? defaultAssetId ?? '');
  const [note, setNote] = useState(original?.note ?? '');
  const [newAssetName, setNewAssetName] = useState('');
  const [newAssetKind, setNewAssetKind] = useState<AssetKind>('fondo');
  const [newAssetCurrency, setNewAssetCurrency] = useState('');
  const [error, setError] = useState('');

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
    if (saving.current) return;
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
        saving.current = true;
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

    saving.current = true; // un doble toque no debe guardar dos veces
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
    showToast(original ? 'Cambios guardados' : SAVED[type]);
    onClose();
  }

  async function remove() {
    if (!original) return;
    await db.transactions.delete(original.id);
    showToast('Movimiento eliminado', { label: 'Deshacer', run: () => { db.transactions.put(original); } });
    onClose();
  }

  const accLabel = (a: typeof accounts[number]) =>
    `${a.goal ? `${a.goal.emoji} ` : ''}${a.name} · ${a.currency}`;

  return (
    <Modal title={txId ? 'Editar movimiento' : 'Nuevo movimiento'} onClose={onClose}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
      <TypePicker value={type} onChange={setType} />

      <label className="field amount">
        <span>Importe {accCurrency && `(${accCurrency})`}</span>
        <input
          inputMode="decimal"
          placeholder="0"
          autoComplete="off"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          data-autofocus={txId ? undefined : true}
        />
        <AmountEcho text={amountText} currency={accCurrency || undefined} />
      </label>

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
        <fieldset className="field">
          <legend>Categoría</legend>
          <div className="cat-grid">
            {catOptions.map((c) => (
              <button key={c.id} type="button" aria-pressed={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
                <span aria-hidden="true">{c.emoji}</span>{c.name}
              </button>
            ))}
          </div>
        </fieldset>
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
          <AmountEcho text={amountToText} currency={destCurrency} />
        </label>
      )}

      <div className="grid2">
        <label className="field">
          <span>Fecha</span>
          <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          <span>Nota (opcional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Supermercado…" />
        </label>
      </div>

      {type === 'transferencia' && (
        <p className="footnote">
          Si el destino es una cuenta de ahorro o una meta, esta transferencia cuenta como «Ahorro e inversión» en tu plan del mes.
        </p>
      )}
      {type === 'inversion' && (
        <p className="footnote">
          Las aportaciones cuentan como «Ahorro e inversión» dentro de tu plan mensual.
        </p>
      )}

      {error && <FormError text={error} />}

      <div className="actions">
        {txId && <button type="button" className="btn danger" onClick={remove}>Eliminar</button>}
        <button type="submit" className="btn primary">{txId ? 'Guardar cambios' : `Guardar ${NOUN[type]}`}</button>
      </div>
      </form>
    </Modal>
  );
}
