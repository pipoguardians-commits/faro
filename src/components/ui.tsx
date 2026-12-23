import type { ReactNode } from 'react';
import { monthKey, monthLabel, shiftMonth } from '../lib/dates';

export function MonthNav({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const current = monthKey();
  return (
    <div className="month-nav">
      <button onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mes anterior">‹</button>
      <h1>{monthLabel(month)}</h1>
      <button disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Mes siguiente">›</button>
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="grab" />
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Empty({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="empty">
      <div className="big">{icon}</div>
      {text}
    </div>
  );
}
