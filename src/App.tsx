import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import type { TxType } from './types';
import { monthKey } from './lib/dates';
import { setCurrency } from './lib/money';
import { postDueRecurrents } from './lib/recurrents';
import { syncAdvisor } from './advisor/rules';
import { notifyInsights } from './notifications';
import { Dashboard } from './components/Dashboard';
import { Movimientos } from './components/Movimientos';
import { Plan } from './components/Plan';
import { Inversiones } from './components/Inversiones';
import { Asesor } from './components/Asesor';
import { Ajustes } from './components/Ajustes';
import { TransactionForm } from './components/TransactionForm';
import { Domiciliados } from './components/Domiciliados';

type Tab = 'panel' | 'movs' | 'plan' | 'inversiones' | 'asesor' | 'ajustes';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'panel', label: 'Inicio', icon: '🏠' },
  { id: 'movs', label: 'Actividad', icon: '🧾' },
  { id: 'plan', label: 'Plan', icon: '🎯' },
  { id: 'inversiones', label: 'Invertir', icon: '📈' },
  { id: 'asesor', label: 'Asesor', icon: '🧭' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('panel');
  const [month, setMonth] = useState(monthKey());
  const [newTx, setNewTx] = useState<TxType | null>(null);
  const [showDomis, setShowDomis] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const settings = useLiveQuery(() => db.settings.get('app'), []);
  if (settings) setCurrency(settings.currency);

  const unread = useLiveQuery(() => db.insights.filter((i) => !i.read).count(), []) ?? 0;

  // Al abrir la app: registrar los pagos domiciliados que hayan vencido.
  useEffect(() => {
    postDueRecurrents()
      .then((res) => {
        if (res.posted > 0) {
          setToast(`🔁 Se ${res.posted === 1 ? 'registró' : 'registraron'} ${res.posted} ${res.posted === 1 ? 'pago domiciliado' : 'pagos domiciliados'}: ${res.names.join(', ')}`);
          setTimeout(() => setToast(null), 8000);
        }
      })
      .catch(() => undefined);
  }, []);

  // Sello barato de los datos: cuando cambian, recalculamos las reglas del asesor.
  const stamp = useLiveQuery(async () => {
    const [txs, budgets, assets, accounts, recurrents] = await Promise.all([
      db.transactions.toArray(), db.budgets.toArray(), db.assets.toArray(),
      db.accounts.toArray(), db.recurrents.toArray(),
    ]);
    const sum = (xs: { amount?: number; currentValue?: number; initialBalance?: number }[]) =>
      xs.reduce((a, x) => a + (x.amount ?? 0) + (x.currentValue ?? 0) + (x.initialBalance ?? 0), 0);
    const goals = accounts.reduce((a, x) => a + (x.goal?.target ?? 0), 0);
    const recStamp = recurrents.reduce((a, r) => a + r.amount + (r.active ? 1 : 0), 0);
    return `${txs.length}:${sum(txs)}|${budgets.length}:${sum(budgets)}|${assets.length}:${sum(assets)}|${accounts.length}:${sum(accounts)}:${goals}|${recurrents.length}:${recStamp}`;
  }, []);

  useEffect(() => {
    if (stamp === undefined) return;
    syncAdvisor().then(notifyInsights).catch(() => undefined);
  }, [stamp]);

  const showFab = tab !== 'asesor' && tab !== 'ajustes';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="beacon">◆</span>Faro</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="bell" onClick={() => setTab('asesor')} aria-label="Avisos del asesor">
            🔔{unread > 0 && <span className="badge">{unread}</span>}
          </button>
          <button className="bell" onClick={() => setTab('ajustes')} aria-label="Ajustes">⚙️</button>
        </div>
      </header>

      <main>
        {tab === 'panel' && (
          <Dashboard
            month={month}
            setMonth={setMonth}
            goTo={(t) => setTab(t as Tab)}
            openTx={(t) => setNewTx(t)}
            openDomis={() => setShowDomis(true)}
          />
        )}
        {tab === 'movs' && <Movimientos month={month} setMonth={setMonth} openDomis={() => setShowDomis(true)} />}
        {tab === 'plan' && <Plan month={month} setMonth={setMonth} />}
        {tab === 'inversiones' && <Inversiones />}
        {tab === 'asesor' && <Asesor />}
        {tab === 'ajustes' && <Ajustes />}
      </main>

      {showFab && (
        <button className="fab" onClick={() => setNewTx('gasto')} aria-label="Nuevo movimiento">＋</button>
      )}

      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            <span className="ic">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>

      {toast && <div className="toast">{toast}</div>}

      {newTx && <TransactionForm defaultType={newTx} onClose={() => setNewTx(null)} />}
      {showDomis && <Domiciliados onClose={() => setShowDomis(false)} />}
    </div>
  );
}
