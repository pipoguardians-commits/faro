import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Asset } from '../types';
import { todayISO } from '../lib/dates';
import { centsToInput, fmt, fmtPct, parseAmount } from '../lib/money';
import { fxFromSettings, toBase } from '../lib/fx';
import { investedByAsset } from '../lib/finance';
import { AllocationBar } from './charts';
import { Empty } from './ui';
import { TransactionForm } from './TransactionForm';

const KIND_LABELS: Record<Asset['kind'], string> = {
  fondo: 'Fondo / ETF',
  acciones: 'Acciones',
  cripto: 'Cripto',
  inmueble: 'Inmueble',
  otro: 'Otro',
};

function ValueCell({ asset }: { asset: Asset }) {
  async function save(text: string) {
    const cents = parseAmount(text);
    if (!isFinite(cents) || cents < 0) return;
    await db.assets.update(asset.id, { currentValue: cents, valueUpdatedAt: todayISO() });
  }
  return (
    <input
      key={`${asset.id}:${asset.currentValue}`}
      className="budget-input"
      inputMode="decimal"
      defaultValue={centsToInput(asset.currentValue)}
      onBlur={(e) => save(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      aria-label={`Valor actual de ${asset.name}`}
    />
  );
}

export function Inversiones() {
  const [formAsset, setFormAsset] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const settings = useLiveQuery(() => db.settings.get('app'), []);
  const assets = useLiveQuery(() => db.assets.toArray(), []) ?? [];
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? [];

  const fx = fxFromSettings(settings);
  const invested = investedByAsset(txs);
  const investedBase = assets.reduce((a, x) => a + toBase(invested.get(x.id) ?? 0, x.currency, fx), 0);
  const portfolio = assets.reduce((a, x) => a + toBase(x.currentValue, x.currency, fx), 0);
  const perf = portfolio - investedBase;

  return (
    <>
      <div className="month-nav"><h1>Inversiones</h1></div>

      <div className="tiles">
        <div className="tile">
          <div className="label">Valor de la cartera</div>
          <div className="value">{fmt(portfolio, { compact: true })}</div>
        </div>
        <div className="tile">
          <div className="label">Aportado</div>
          <div className="value">{fmt(investedBase, { compact: true })}</div>
        </div>
        <div className="tile" style={{ gridColumn: '1 / -1' }}>
          <div className="label">Rendimiento</div>
          <div className={`value ${perf >= 0 ? 'pos' : 'neg'}`}>
            {fmt(perf, { sign: true, compact: true })}
            {investedBase > 0 && <span style={{ fontSize: 14, fontWeight: 650 }}> · {fmtPct(perf / investedBase, 1)}</span>}
          </div>
          <div className="delta">Todo convertido a {fx.base} con tus tipos de cambio.</div>
        </div>
      </div>

      {portfolio > 0 && (
        <div className="card">
          <h2>Reparto de la cartera</h2>
          <AllocationBar parts={assets.map((a) => ({ label: a.name, value: toBase(a.currentValue, a.currency, fx) }))} />
        </div>
      )}

      <div className="card">
        <h2>Tus activos</h2>
        {assets.length === 0 && (
          <Empty icon="🌱" text="Registra tu primera aportación: podrás crear el activo (y su moneda) en el mismo formulario." />
        )}
        {assets.map((a) => {
          const inv = invested.get(a.id) ?? 0;
          const p = a.currentValue - inv;
          const cur = { currency: a.currency };
          return (
            <div className="plan-row" key={a.id}>
              <div className="top">
                <span className="name">{a.name} <span className="footnote">· {KIND_LABELS[a.kind]} · {a.currency}</span></span>
                <span className="nums">valor: <ValueCell asset={a} /></span>
              </div>
              <div className="top">
                <span className="footnote">
                  Aportado {fmt(inv, cur)}{inv > 0 && (
                    <> · <b className={p >= 0 ? 'pos' : 'neg'}>{fmt(p, { sign: true, ...cur })} ({fmtPct(inv > 0 ? p / inv : 0, 1)})</b></>
                  )} · actualizado el {a.valueUpdatedAt}
                </span>
                <button className="btn small" onClick={() => setFormAsset(a.id)}>Aportar</button>
              </div>
            </div>
          );
        })}
        <div className="btn-row" style={{ marginTop: 12 }}>
          <button className="btn primary" onClick={() => setShowForm(true)}>＋ Nueva aportación o activo</button>
        </div>
        <p className="footnote" style={{ marginBottom: 0 }}>
          El valor actual lo actualizas tú cuando quieras (desde tu bróker o exchange): Faro no se conecta a internet. Cada aportación descuenta de tu cuenta y suma a tu plan mensual como ahorro.
        </p>
      </div>

      {formAsset && <TransactionForm defaultType="inversion" defaultAssetId={formAsset} onClose={() => setFormAsset(null)} />}
      {showForm && <TransactionForm defaultType="inversion" onClose={() => setShowForm(false)} />}
    </>
  );
}
