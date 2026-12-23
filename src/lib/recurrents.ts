import type { Recurrent, Transaction } from '../types';
import { db } from '../db';
import { addDays, todayISO, toISO } from './dates';

function clampDayOfMonth(y: number, m0: number, day: number): string {
  const last = new Date(y, m0 + 1, 0).getDate();
  return toISO(new Date(y, m0, Math.min(day, last)));
}

/** Primera ocurrencia en la fecha `from` o después. */
export function nextOccurrence(rec: Recurrent, fromISO: string): string | null {
  const from = new Date(fromISO + 'T12:00:00');
  let candidate: string;
  if (rec.freq === 'mensual') {
    candidate = clampDayOfMonth(from.getFullYear(), from.getMonth(), rec.day);
    if (candidate < fromISO) candidate = clampDayOfMonth(from.getFullYear(), from.getMonth() + 1, rec.day);
  } else if (rec.freq === 'semanal') {
    const diff = (rec.weekday - from.getDay() + 7) % 7;
    candidate = toISO(new Date(from.getFullYear(), from.getMonth(), from.getDate() + diff));
  } else {
    candidate = clampDayOfMonth(from.getFullYear(), rec.month - 1, rec.day);
    if (candidate < fromISO) candidate = clampDayOfMonth(from.getFullYear() + 1, rec.month - 1, rec.day);
  }
  if (candidate < rec.startDate) return nextOccurrence(rec, rec.startDate);
  if (rec.endDate && candidate > rec.endDate) return null;
  return candidate;
}

/** Ocurrencias posteriores a `afterISO` (exclusive) y hasta `toISO` (inclusive). */
export function occurrencesBetween(rec: Recurrent, afterISO: string, untilISO: string): string[] {
  const out: string[] = [];
  let cursor = addDays(afterISO, 1);
  for (let i = 0; i < 120; i++) {
    const occ = nextOccurrence(rec, cursor);
    if (!occ || occ > untilISO) break;
    out.push(occ);
    cursor = addDays(occ, 1);
  }
  return out;
}

export interface PostResult {
  posted: number;
  names: string[];
}

let inFlight: Promise<PostResult> | null = null;
let lastDone: { at: number; result: PostResult } | null = null;

/**
 * Registra los pagos domiciliados que hayan vencido desde la última vez.
 * Blindado contra duplicados: una sola ejecución en vuelo por contexto,
 * relectura dentro de la transacción e ids deterministas (`rec@fecha`),
 * de modo que ni StrictMode ni dos pestañas abiertas puedan duplicar cargos.
 */
export function postDueRecurrents(): Promise<PostResult> {
  if (inFlight) return inFlight;
  // El doble montaje de React StrictMode (y aperturas casi simultáneas)
  // reciben el mismo resultado en vez de una segunda pasada vacía.
  if (lastDone && Date.now() - lastDone.at < 5000) return Promise.resolve(lastDone.result);
  inFlight = doPostDue()
    .then((result) => {
      lastDone = { at: Date.now(), result };
      return result;
    })
    .finally(() => { inFlight = null; });
  return inFlight;
}

async function doPostDue(): Promise<PostResult> {
  const today = todayISO();
  const ids = (await db.recurrents.toArray()).map((r) => r.id);
  const names: string[] = [];
  let posted = 0;

  for (const id of ids) {
    await db.transaction('rw', [db.transactions, db.recurrents], async () => {
      const rec = await db.recurrents.get(id); // estado fresco, ya dentro de la transacción
      if (!rec || !rec.active) return;
      const after = rec.lastPosted ?? addDays(rec.startDate, -1);
      const occs = occurrencesBetween(rec, after, today);
      if (occs.length === 0) return;
      let added = 0;
      for (const date of occs) {
        const tx: Transaction = {
          id: `${rec.id}@${date}`,
          date,
          type: rec.type,
          amount: rec.amount,
          amountTo: rec.amountTo,
          accountId: rec.accountId,
          toAccountId: rec.toAccountId,
          categoryId: rec.categoryId,
          assetId: rec.assetId,
          note: rec.name,
          recurrentId: rec.id,
        };
        try {
          await db.transactions.add(tx);
          added++;
        } catch {
          /* ya registrado por otra ejecución: el id determinista lo impide */
        }
      }
      await db.recurrents.update(id, { lastPosted: occs[occs.length - 1] });
      if (added > 0) {
        posted += added;
        names.push(rec.name + (added > 1 ? ` (×${added})` : ''));
      }
    });
  }
  return { posted, names };
}

export interface UpcomingItem {
  rec: Recurrent;
  date: string;
}

/** Próximos cargos en los siguientes `days` días (incluye hoy si aún no se registró). */
export function upcoming(recs: Recurrent[], days: number): UpcomingItem[] {
  const today = todayISO();
  const limit = addDays(today, days);
  const out: UpcomingItem[] = [];
  for (const rec of recs) {
    if (!rec.active) continue;
    const after = rec.lastPosted ?? addDays(rec.startDate, -1);
    const from = after >= today ? addDays(after, 1) : today;
    const occ = nextOccurrence(rec, from);
    if (occ && occ <= limit) out.push({ rec, date: occ });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export const FREQ_LABEL: Record<Recurrent['freq'], string> = {
  mensual: 'Mensual',
  semanal: 'Semanal',
  anual: 'Anual',
};

export function scheduleLabel(rec: Recurrent): string {
  if (rec.freq === 'mensual') return `Cada mes, el día ${rec.day}`;
  if (rec.freq === 'semanal') {
    const names = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    return `Cada ${names[rec.weekday] ?? 'semana'}`;
  }
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `Cada año, el ${rec.day} de ${meses[rec.month - 1] ?? ''}`;
}
