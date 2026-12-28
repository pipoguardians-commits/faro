export function todayISO(): string {
  const d = new Date();
  return toISO(d);
}

export function toISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 'YYYY-MM' del mes actual o de una fecha ISO. */
export function monthKey(dateISO?: string): string {
  return (dateISO ?? todayISO()).slice(0, 7);
}

export function monthLabel(mk: string): string {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  const label = d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function shiftMonth(mk: string, delta: number): string {
  const [y, m] = mk.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function daysInMonth(mk: string): number {
  const [y, m] = mk.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/** Día del mes “transcurrido” para el mes seleccionado (completo si es pasado). */
export function elapsedDays(mk: string): number {
  const current = monthKey();
  if (mk < current) return daysInMonth(mk);
  if (mk > current) return 0;
  return new Date().getDate();
}

export function dayLabel(dateISO: string): string {
  const d = new Date(dateISO + 'T12:00:00');
  const label = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** '15 may 2027': para mostrar una fecha suelta. */
export function shortDate(dateISO: string): string {
  return new Date(dateISO + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysBetween(aISO: string, bISO: string): number {
  const a = new Date(aISO + 'T12:00:00').getTime();
  const b = new Date(bISO + 'T12:00:00').getTime();
  return Math.round((b - a) / 86400000);
}

/** Meses (con fracción) entre dos fechas; nunca menos de 0. */
export function monthsBetween(aISO: string, bISO: string): number {
  return Math.max(0, daysBetween(aISO, bISO) / 30.44);
}

export function addDays(dateISO: string, n: number): string {
  const d = new Date(dateISO + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return toISO(d);
}

/** Los últimos n meses acabando en mk, en orden cronológico. */
export function lastMonths(mk: string, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(shiftMonth(mk, -i));
  return out;
}
