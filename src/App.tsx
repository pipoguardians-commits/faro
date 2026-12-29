import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { TxType } from './types';
import { monthKey } from './lib/dates';
import { DataContext, readAll, type FaroData } from './lib/data';
import { showToast } from './lib/feedback';
import { toggleTheme, useTheme } from './lib/theme';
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
import { FeedbackHost } from './components/ui';
import { Icon, Marca } from './components/icons';

export type Tab = 'inicio' | 'actividad' | 'plan' | 'invertir' | 'asesor' | 'ajustes';

const TABS: { id: Tab; label: string }[] = [
  { id: 'inicio', label: 'Inicio' },
  { id: 'actividad', label: 'Actividad' },
  { id: 'plan', label: 'Plan' },
  { id: 'invertir', label: 'Invertir' },
  { id: 'asesor', label: 'Asesor' },
  { id: 'ajustes', label: 'Ajustes' },
];

function tabFromHash(): Tab {
  const id = location.hash.slice(1);
  return TABS.find((t) => t.id === id)?.id ?? 'inicio';
}

/** La pantalla vive en la URL (#plan): el botón «atrás» del celular vuelve a la anterior en vez de cerrar la app. */
function useTab(): [Tab, (t: Tab) => void] {
  const [tab, setTab] = useState(tabFromHash);
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);
  return [tab, (t) => { location.hash = t; }];
}

/** Sello barato de los datos: cuando cambia, se recalculan las reglas del asesor. */
function dataStamp({ txs, budgets, assets, accounts, recurrents }: FaroData): string {
  const sum = (xs: { amount?: number; currentValue?: number; initialBalance?: number }[]) =>
    xs.reduce((a, x) => a + (x.amount ?? 0) + (x.currentValue ?? 0) + (x.initialBalance ?? 0), 0);
  const goals = accounts.reduce((a, x) => a + (x.goal?.target ?? 0), 0);
  const recStamp = recurrents.reduce((a, r) => a + r.amount + (r.active ? 1 : 0), 0);
  return `${txs.length}:${sum(txs)}|${budgets.length}:${sum(budgets)}|${assets.length}:${sum(assets)}|${accounts.length}:${sum(accounts)}:${goals}|${recurrents.length}:${recStamp}`;
}

export default function App() {
  const [tab, setTab] = useTab();
  const theme = useTheme();
  const [month, setMonth] = useState(monthKey());
  const [newTx, setNewTx] = useState<TxType | null>(null);
  const [showDomis, setShowDomis] = useState(false);

  // Al cambiar de pantalla con «atrás» no debe quedar un formulario abierto encima de otra.
  useEffect(() => {
    setNewTx(null);
    setShowDomis(false);
  }, [tab]);

  const data = useLiveQuery(readAll, []);
  if (data?.settings) setCurrency(data.settings.currency);
  const unread = data?.insights.filter((i) => !i.read).length ?? 0;

  // Al abrir la app: registrar los pagos domiciliados que hayan vencido.
  useEffect(() => {
    postDueRecurrents()
      .then((res) => {
        if (res.posted > 0) {
          showToast(`Se ${res.posted === 1 ? 'registró' : 'registraron'} ${res.posted} ${res.posted === 1 ? 'pago domiciliado' : 'pagos domiciliados'}: ${res.names.join(', ')}`);
        }
      })
      .catch(() => undefined);
  }, []);

  const stamp = data && dataStamp(data);
  useEffect(() => {
    if (stamp === undefined) return;
    syncAdvisor().then(notifyInsights).catch(() => undefined);
  }, [stamp]);

  const badge = unread > 0 && <span className="badge">{unread}<span className="sr-only"> avisos sin leer</span></span>;

  const themeLabel = theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
  const themeBtn = (
    <button className="icon-btn theme-btn" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
      <Icon name={theme === 'dark' ? 'sol' : 'luna'} />
    </button>
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><Marca /><span>Faro</span></div>
        <div className="topbar-actions">
          <button className="pill-btn" aria-current={tab === 'asesor' ? 'page' : undefined} onClick={() => setTab('asesor')}>
            <Icon name="asesor" size={20} />Asesor{badge}
          </button>
          {themeBtn}
          <button className="icon-btn" aria-current={tab === 'ajustes' ? 'page' : undefined} onClick={() => setTab('ajustes')} aria-label="Ajustes">
            <Icon name="ajustes" />
          </button>
        </div>
      </header>

      <nav className="tabbar" aria-label="Principal">
        <div className="brand"><Marca />Faro</div>
        {themeBtn}
        <button className="tab-add" onClick={() => setNewTx('gasto')} aria-label="Nuevo movimiento">
          <Icon name="mas" size={26} /><span>Nuevo movimiento</span>
        </button>
        {TABS.map((t) => (
          <button key={t.id} className={`tab tab-${t.id}`} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <Icon name={t.id} />{t.label}{t.id === 'asesor' && badge}
          </button>
        ))}
      </nav>

      <main aria-busy={!data}>
        {data && (
          <DataContext.Provider value={data}>
            {tab === 'inicio' && (
              <Dashboard month={month} setMonth={setMonth} goTo={setTab} openTx={setNewTx} openDomis={() => setShowDomis(true)} />
            )}
            {tab === 'actividad' && <Movimientos month={month} setMonth={setMonth} openDomis={() => setShowDomis(true)} />}
            {tab === 'plan' && <Plan month={month} setMonth={setMonth} />}
            {tab === 'invertir' && <Inversiones />}
            {tab === 'asesor' && <Asesor />}
            {tab === 'ajustes' && <Ajustes />}
            {newTx && <TransactionForm defaultType={newTx} onClose={() => setNewTx(null)} />}
            {showDomis && <Domiciliados onClose={() => setShowDomis(false)} />}
          </DataContext.Provider>
        )}
      </main>
      <FeedbackHost />
    </div>
  );
}
