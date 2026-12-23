import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, exportData, importData, seedDemoData, uid, wipeAllData } from '../db';
import type { AccountType } from '../types';
import { fmt, parseAmount } from '../lib/money';
import { defaultFx, defaultRate, KNOWN_CURRENCIES, MAIN_CURRENCIES, rebaseFx } from '../lib/fx';
import { accountBalance } from '../lib/finance';
import { permissionState, requestPermission, showNotification } from '../notifications';
import { Modal } from './ui';

const ACC_LABELS: Record<AccountType, string> = {
  corriente: 'Cuenta corriente',
  efectivo: 'Efectivo',
  ahorro: 'Cuenta de ahorro',
  tarjeta: 'Tarjeta de crédito',
};

function CurrencySelect({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const [custom, setCustom] = useState(false);
  if (custom) {
    return (
      <input
        autoFocus
        maxLength={5}
        placeholder="Código (p. ej. NIO)"
        onBlur={(e) => {
          const code = e.target.value.trim().toUpperCase();
          if (code.length >= 3) onChange(code);
          setCustom(false);
        }}
      />
    );
  }
  return (
    <select
      value={KNOWN_CURRENCIES.includes(value) ? value : value || 'MXN'}
      onChange={(e) => {
        if (e.target.value === '_otra') setCustom(true);
        else onChange(e.target.value);
      }}
    >
      {!KNOWN_CURRENCIES.includes(value) && value && <option value={value}>{value}</option>}
      <optgroup label="Principales">
        {MAIN_CURRENCIES.map((c) => <option key={c} value={c}>{c}{c === 'USD' ? ' (dólares)' : ''}</option>)}
      </optgroup>
      <optgroup label="Otras">
        {KNOWN_CURRENCIES.filter((c) => !MAIN_CURRENCIES.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
      </optgroup>
      <option value="_otra">Otra…</option>
    </select>
  );
}

function RateCell({ code, rate, onSave }: { code: string; rate: number; onSave: (v: number) => void }) {
  return (
    <input
      key={`${code}:${rate}`}
      className="budget-input"
      style={{ width: 110 }}
      inputMode="decimal"
      defaultValue={String(rate).replace('.', ',')}
      onBlur={(e) => {
        const v = Number(e.target.value.trim().replace(',', '.'));
        if (isFinite(v) && v > 0) onSave(v);
      }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      aria-label={`Tipo de cambio de ${code}`}
    />
  );
}

export function Ajustes() {
  const settings = useLiveQuery(() => db.settings.get('app'), []);
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const assets = useLiveQuery(() => db.assets.toArray(), []) ?? [];
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const [showAccModal, setShowAccModal] = useState(false);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('corriente');
  const [accCurrency, setAccCurrency] = useState('MXN');
  const [accBalance, setAccBalance] = useState('');
  const [addingCur, setAddingCur] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const base = settings?.currency ?? 'MXN';
  const fx = settings?.fx ?? {};

  // Divisas con presencia real en tus datos + las principales.
  const inUse = new Set<string>([
    ...MAIN_CURRENCIES,
    ...accounts.map((a) => a.currency),
    ...assets.map((a) => a.currency),
    ...Object.keys(fx).filter((c) => !KNOWN_CURRENCIES.includes(c)),
  ]);
  inUse.delete(base);

  async function changeBase(newBase: string) {
    if (!settings || newBase === base) return;
    await db.settings.update('app', {
      currency: newBase,
      fx: rebaseFx({ ...defaultFx(base), ...fx }, base, newBase),
    });
    setMsg(`Moneda base cambiada a ${newBase}. Revisa los tipos de cambio aquí abajo. 💱`);
  }

  async function saveRate(code: string, value: number) {
    await db.settings.update('app', { fx: { ...fx, [code]: value, [base]: 1 } });
  }

  async function toggleNotifs() {
    if (!settings) return;
    if (settings.notifEnabled) {
      await db.settings.update('app', { notifEnabled: false });
      return;
    }
    const ok = await requestPermission();
    if (!ok) {
      setMsg(permissionState() === 'denied'
        ? 'El navegador tiene las notificaciones bloqueadas para esta página; actívalas en los ajustes del sitio.'
        : 'No se pudo activar el permiso de notificaciones.');
      return;
    }
    await db.settings.update('app', { notifEnabled: true });
    setMsg('');
  }

  async function addAccount() {
    if (!accName.trim()) return;
    const cents = accBalance.trim() ? parseAmount(accBalance) : 0;
    await db.accounts.add({
      id: uid(),
      name: accName.trim(),
      type: accType,
      currency: accCurrency,
      initialBalance: isFinite(cents) ? cents : 0,
    });
    if (accCurrency !== base && !fx[accCurrency]) {
      await saveRate(accCurrency, defaultRate(accCurrency, base) || 1);
    }
    setShowAccModal(false);
    setAccName(''); setAccBalance(''); setAccType('corriente'); setAccCurrency(base);
  }

  async function doExport() {
    const json = await exportData();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `faro-copia-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function doImport(file: File) {
    try {
      await importData(await file.text());
      setMsg('Copia importada correctamente. ✅');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'No se pudo importar el archivo.');
    }
  }

  async function doDemo() {
    if (txs.length > 0 && !confirm('Esto sustituirá tus datos actuales por los de ejemplo (en MXN, con metas y domiciliados). ¿Continuar?')) return;
    await seedDemoData();
    setMsg('Datos de ejemplo cargados. Explora el panel, las metas y el asesor. ✅');
  }

  async function doWipe() {
    if (!confirm('Vas a borrar TODOS los datos de Faro en este dispositivo. ¿Seguro?')) return;
    if (!confirm('¿Del todo seguro? Esta acción no tiene vuelta atrás (haz antes una copia).')) return;
    await wipeAllData();
  }

  return (
    <>
      <div className="month-nav"><h1>Ajustes</h1></div>

      <div className="card">
        <h2>💳 Cuentas</h2>
        {accounts.map((a) => (
          <div className="plan-row" key={a.id}>
            <div className="top">
              <span className="name">
                {a.goal ? `${a.goal.emoji} ` : ''}{a.name}{' '}
                <span className="footnote">· {a.goal ? 'Meta de ahorro' : ACC_LABELS[a.type]} · {a.currency}</span>
              </span>
              <span className="nums"><b>{fmt(accountBalance(a, txs), { currency: a.currency })}</b></span>
            </div>
          </div>
        ))}
        <div className="btn-row" style={{ marginTop: 10 }}>
          <button className="btn" onClick={() => { setAccCurrency(base); setShowAccModal(true); }}>＋ Añadir cuenta</button>
        </div>
      </div>

      <div className="card">
        <h2>💱 Moneda y tipos de cambio</h2>
        <label className="field">
          <span>Moneda base (totales, plan y asesor)</span>
          <CurrencySelect value={base} onChange={changeBase} />
        </label>
        {[...inUse].sort((a, b) => MAIN_CURRENCIES.indexOf(b) - MAIN_CURRENCIES.indexOf(a) || a.localeCompare(b)).map((code) => (
          <div className="plan-row" key={code}>
            <div className="top">
              <span className="name">1 {code} =</span>
              <span className="nums"><RateCell code={code} rate={fx[code] ?? defaultRate(code, base) ?? 1} onSave={(v) => saveRate(code, v)} /> {base}</span>
            </div>
          </div>
        ))}
        <div className="btn-row" style={{ marginTop: 10 }}>
          {addingCur ? (
            <CurrencySelect
              value=""
              onChange={async (code) => {
                if (code && code !== base) await saveRate(code, defaultRate(code, base) || 1);
                setAddingCur(false);
              }}
            />
          ) : (
            <button className="btn small" onClick={() => setAddingCur(true)}>＋ Otra divisa</button>
          )}
          <button
            className="btn small"
            onClick={async () => {
              await db.settings.update('app', { fx: { ...fx, ...defaultFx(base) } });
              setMsg('Tipos de cambio restablecidos a los sugeridos.');
            }}
          >
            Restablecer sugeridos
          </button>
        </div>
        <p className="footnote" style={{ marginBottom: 0 }}>
          Los tipos de cambio son manuales (Faro no se conecta a internet): ajústalos cuando quieras y todos los totales se recalculan al momento.
        </p>
      </div>

      <div className="card">
        <h2>🔔 Notificaciones</h2>
        <div className="btn-row">
          <button className="btn primary" onClick={toggleNotifs}>
            {settings?.notifEnabled ? 'Desactivar avisos' : 'Activar avisos'}
          </button>
          {settings?.notifEnabled && (
            <button className="btn" onClick={() => showNotification('Faro', 'Así se verán los avisos de tu asesor. 👋', 'faro-test')}>
              Probar
            </button>
          )}
        </div>
        <p className="footnote" style={{ marginBottom: 0 }}>
          Con la app instalada (Chrome/Edge), Faro revisa tus reglas en segundo plano cada pocas horas y te avisa aunque esté cerrada. Sin instalar, los avisos llegan al abrir la app.
        </p>
      </div>

      <div className="card">
        <h2>🗄️ Tus datos</h2>
        <div className="btn-row">
          <button className="btn" onClick={doExport}>⬇️ Exportar copia</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>⬆️ Importar copia</button>
          <button className="btn" onClick={doDemo}>🧪 Datos de ejemplo</button>
          <button className="btn danger" onClick={doWipe}>Borrar todo</button>
        </div>
        <input
          ref={fileRef} type="file" accept="application/json" style={{ display: 'none' }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }}
        />
        <p className="footnote" style={{ marginBottom: 0 }}>
          Todo se guarda solo en este dispositivo (IndexedDB): nada sale a internet. Exporta una copia de vez en cuando —por ejemplo a tu OneDrive— para respaldo o para moverla a otro dispositivo.
        </p>
      </div>

      <div className="card">
        <h2>Acerca de Faro</h2>
        <p className="subtle" style={{ margin: 0 }}>
          Faro es tu copiloto financiero local: gastos, ingresos, transferencias, inversiones, metas y domiciliados, todo integrado en tu plan mensual. El asesor usa reglas matemáticas deterministas —sin IA— y siempre te enseña el cálculo. No es asesoramiento financiero profesional.
        </p>
        <p className="footnote" style={{ marginBottom: 0 }}>
          Versión {__APP_VERSION__} · las actualizaciones se instalan solas al abrir la app.
        </p>
      </div>

      {msg && <p className="footnote" style={{ textAlign: 'center' }}>{msg}</p>}

      {showAccModal && (
        <Modal title="Nueva cuenta" onClose={() => setShowAccModal(false)}>
          <label className="field">
            <span>Nombre</span>
            <input value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="Banco X, Hucha…" autoFocus />
          </label>
          <div className="grid2">
            <label className="field">
              <span>Tipo</span>
              <select value={accType} onChange={(e) => setAccType(e.target.value as AccountType)}>
                {(Object.keys(ACC_LABELS) as AccountType[]).map((t) => (
                  <option key={t} value={t}>{ACC_LABELS[t]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Moneda</span>
              <CurrencySelect value={accCurrency} onChange={setAccCurrency} />
            </label>
          </div>
          <label className="field">
            <span>Saldo inicial ({accCurrency})</span>
            <input inputMode="decimal" value={accBalance} onChange={(e) => setAccBalance(e.target.value)} placeholder="0,00" />
          </label>
          <p className="footnote">Las transferencias a cuentas de tipo «ahorro» cuentan como ahorro en tu plan mensual.</p>
          <div className="btn-row">
            <button className="btn primary" style={{ flex: 1 }} onClick={addAccount}>Crear cuenta</button>
            <button className="btn" onClick={() => setShowAccModal(false)}>Cancelar</button>
          </div>
        </Modal>
      )}
    </>
  );
}
