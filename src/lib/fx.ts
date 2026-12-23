/**
 * Divisas: tipos de cambio MANUALES y locales (Faro no llama a internet).
 * `fx[code]` = cuánto vale 1 unidad de `code` en la moneda base.
 * El usuario puede editarlos en Ajustes; estos valores solo son el punto de partida.
 */

/** Cruces aproximados frente al USD para proponer valores iniciales editables. */
const USD_CROSS: Record<string, number> = {
  USD: 1, MXN: 0.054, EUR: 1.16, GBP: 1.35, ARS: 0.00075, COP: 0.00025,
  CLP: 0.00105, PEN: 0.28, BRL: 0.185, CHF: 1.25, DOP: 0.017, UYU: 0.025,
  BOB: 0.145, GTQ: 0.13, CRC: 0.002, PYG: 0.00014, CAD: 0.73, JPY: 0.0068, CNY: 0.14,
};

/** Las principales primero (MXN, USD, EUR), luego el resto. */
export const MAIN_CURRENCIES = ['MXN', 'USD', 'EUR'];
export const KNOWN_CURRENCIES = [...MAIN_CURRENCIES, ...Object.keys(USD_CROSS).filter((c) => !MAIN_CURRENCIES.includes(c)).sort()];

export function defaultRate(code: string, base: string): number {
  const c = USD_CROSS[code], b = USD_CROSS[base];
  if (!c || !b) return 1;
  return c / b;
}

export function defaultFx(base: string, codes: string[] = KNOWN_CURRENCIES): Record<string, number> {
  const fx: Record<string, number> = {};
  for (const code of codes) fx[code] = round6(defaultRate(code, base));
  fx[base] = 1;
  return fx;
}

/**
 * Cambia la moneda base preservando los tipos que el usuario haya ajustado:
 * nuevo[code] = viejo[code] / viejo[nuevaBase].
 */
export function rebaseFx(fx: Record<string, number>, oldBase: string, newBase: string): Record<string, number> {
  const pivot = fx[newBase];
  if (!pivot || pivot <= 0) return defaultFx(newBase, Object.keys({ ...fx, [oldBase]: 1 }));
  const out: Record<string, number> = {};
  for (const [code, rate] of Object.entries(fx)) out[code] = round6(rate / pivot);
  out[oldBase] = round6((fx[oldBase] ?? 1) / pivot);
  out[newBase] = 1;
  return out;
}

export interface Fx {
  base: string;
  rates: Record<string, number>;
}

/** Convierte céntimos de `code` a céntimos de la base. */
export function toBase(cents: number, code: string, fx: Fx): number {
  if (!code || code === fx.base) return cents;
  const rate = fx.rates[code];
  if (!rate || rate <= 0) return cents; // sin tipo definido: 1:1 (visible y editable en Ajustes)
  return Math.round(cents * rate);
}

export const NEUTRAL_FX: Fx = { base: 'MXN', rates: {} };

export function fxFromSettings(settings?: { currency: string; fx?: Record<string, number> } | null): Fx {
  return settings ? { base: settings.currency, rates: settings.fx ?? {} } : NEUTRAL_FX;
}

function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}
