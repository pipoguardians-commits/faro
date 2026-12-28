import { useState } from 'react';
import { fmt } from '../lib/money';

/* Barras mensuales: ingresos frente a gastos, con el detalle del mes elegido. */
export interface MonthPoint {
  mk: string;
  label: string;
  ingresos: number;
  gastos: number;
}

export function MonthlyBars({ data }: { data: MonthPoint[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const sel = data.find((p) => p.mk === picked) ?? data[data.length - 1];
  const max = Math.max(1, ...data.map((p) => Math.max(p.ingresos, p.gastos)));
  const h = (v: number) => `${Math.max(1.5, (v / max) * 100)}%`;

  return (
    <div>
      <dl className="readout" aria-live="polite">
        <div><dt><i className="sw" style={{ background: 'var(--s1)' }} />Ingresos</dt><dd>{fmt(sel.ingresos, { compact: true })}</dd></div>
        <div><dt><i className="sw" style={{ background: 'var(--s2)' }} />Gastos</dt><dd>{fmt(sel.gastos, { compact: true })}</dd></div>
        <div><dt>Diferencia</dt><dd>{fmt(sel.ingresos - sel.gastos, { sign: true, compact: true })}</dd></div>
      </dl>
      <div className="mbars">
        {data.map((p) => (
          <button
            key={p.mk}
            className="mgroup"
            aria-pressed={p === sel}
            aria-label={`${p.label}: ingresos ${fmt(p.ingresos)}, gastos ${fmt(p.gastos)}`}
            onClick={() => setPicked(p.mk)}
            onPointerEnter={(e) => { if (e.pointerType === 'mouse') setPicked(p.mk); }}
          >
            <span className="mcols">
              <i style={{ height: h(p.ingresos), background: 'var(--s1)' }} />
              <i style={{ height: h(p.gastos), background: 'var(--s2)' }} />
            </span>
            <span className="mlabel">{p.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* Barras horizontales por categoría (una sola serie: la identidad va en la etiqueta). */
export function CategoryBars({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="cat-bars">
      {items.map((it, idx) => (
        <div className="cat-bar" key={idx} title={`${it.label}: ${fmt(it.value)}`}>
          <span className="lbl">{it.label}</span>
          <span className="track"><i style={{ width: `${Math.max(1.5, (it.value / max) * 100)}%` }} /></span>
          <span className="val">{fmt(it.value, { compact: true })}</span>
        </div>
      ))}
    </div>
  );
}

/* Barra de progreso. En un gasto, acercarse al límite avisa (80 % / 100 %); en una meta, llegar es bueno. */
export function Progress({ value, max, goal, label }: { value: number; max: number; goal?: boolean; label: string }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const cls = goal ? (pct >= 100 ? 'done' : '') : pct >= 100 ? 'over' : pct >= 80 ? 'warn' : '';
  const shown = Math.max(0, Math.min(100, pct));
  return (
    <div className="progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown)}>
      <i className={cls} style={{ width: `${shown}%` }} />
    </div>
  );
}

/* Reparto de cartera: barra apilada al 100 % con hueco de 2 px y leyenda. */
const ALLOC_COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];

export function AllocationBar({ parts }: { parts: { label: string; value: number }[] }) {
  const sorted = [...parts].filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const shown = sorted.slice(0, 3);
  const rest = sorted.slice(3);
  if (rest.length > 0) {
    shown.push({ label: 'Otros', value: rest.reduce((a, p) => a + p.value, 0) });
  }
  const total = shown.reduce((a, p) => a + p.value, 0);
  if (total <= 0) return null;
  return (
    <div>
      <div className="alloc">
        {shown.map((p, i) => (
          <i key={i} style={{ width: `${(p.value / total) * 100}%`, background: ALLOC_COLORS[i] }} />
        ))}
      </div>
      <div className="legend">
        {shown.map((p, i) => (
          <span key={i}>
            <i className="sw" style={{ background: ALLOC_COLORS[i] }} />
            {p.label} · {Math.round((p.value / total) * 100)} %
          </span>
        ))}
      </div>
    </div>
  );
}
