import { useState } from 'react';
import { fmt } from '../lib/money';

/* Barras mensuales: ingresos frente a gastos, con tooltip por mes. */
export interface MonthPoint {
  mk: string;
  label: string;
  ingresos: number;
  gastos: number;
}

export function MonthlyBars({ data }: { data: MonthPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((p) => Math.max(p.ingresos, p.gastos)));
  const H = 140;

  return (
    <div className="chart-wrap">
      <div className="legend">
        <span><i className="sw" style={{ background: 'var(--accent)' }} />Ingresos</span>
        <span><i className="sw" style={{ background: 'var(--s2)' }} />Gastos</span>
      </div>
      <div className="mbars" onMouseLeave={() => setHover(null)}>
        {data.map((p, i) => (
          <div
            key={p.mk}
            className="mgroup"
            onMouseEnter={() => setHover(i)}
            onClick={() => setHover(hover === i ? null : i)}
          >
            <div className="mcols" style={{ height: H }}>
              <i className="mbar" style={{ height: Math.max(2, (p.ingresos / max) * H), background: 'var(--accent)' }} />
              <i className="mbar" style={{ height: Math.max(2, (p.gastos / max) * H), background: 'var(--s2)' }} />
            </div>
            <div className="mlabel">{p.label}</div>
          </div>
        ))}
        {hover !== null && data[hover] && (
          <div
            className="tooltip"
            style={{
              left: `${((hover + 0.5) / data.length) * 100}%`,
              top: 0,
              transform: 'translate(-50%, -20%)',
            }}
          >
            <div className="tt-title">{data[hover].label}</div>
            <div className="tt-row"><span>Ingresos</span><b>{fmt(data[hover].ingresos)}</b></div>
            <div className="tt-row"><span>Gastos</span><b>{fmt(data[hover].gastos)}</b></div>
            <div className="tt-row"><span>Diferencia</span><b>{fmt(data[hover].ingresos - data[hover].gastos, { sign: true })}</b></div>
          </div>
        )}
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

/* Barra de progreso con estados (80 % / 100 %). */
export function Progress({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  const cls = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : '';
  return (
    <div className="progress">
      <i className={cls} style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
  );
}

/* Reparto de cartera: barra apilada al 100 % con hueco de 2 px y leyenda. */
const ALLOC_COLORS = ['var(--accent)', 'var(--s2)', 'var(--s3)', 'var(--baseline)'];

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
      <div className="legend" style={{ marginTop: 8, marginBottom: 0 }}>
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
