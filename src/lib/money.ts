let baseCurrency = 'MXN';

export function setCurrency(code: string) {
  baseCurrency = code || 'MXN';
}

export function getCurrency(): string {
  return baseCurrency;
}

/** Formatea céntimos como moneda (la base salvo que se indique otra). */
export function fmt(cents: number, opts?: { sign?: boolean; compact?: boolean; currency?: string }): string {
  const value = cents / 100;
  const code = opts?.currency ?? baseCurrency;
  // Compacto: sin decimales si sobran, pero nunca con uno solo ($709.70, no $709.7).
  const digits = opts?.compact && (Math.abs(value) >= 1000 || cents % 100 === 0) ? 0 : 2;
  let formatted: string;
  try {
    formatted = new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(value);
  } catch {
    formatted = value.toFixed(2) + ' ' + code;
  }
  // Distingue divisas que comparten símbolo ($): añade el código si no es la base.
  if (code !== baseCurrency && /\$/.test(formatted) && !formatted.includes(code)) {
    formatted += ' ' + code;
  }
  if (opts?.sign && cents > 0) return '+' + formatted;
  return formatted;
}

export function fmtPct(ratio: number, digits = 0): string {
  return (ratio * 100).toFixed(digits).replace('.', ',') + ' %';
}

/** Convierte texto del usuario ('12,50' o '12.50') a céntimos. NaN si no es válido. */
export function parseAmount(text: string): number {
  const clean = text.trim().replace(/\s/g, '').replace(/\./g, (m, i, s) =>
    // un punto seguido de exactamente 3 dígitos y más números después se trata como separador de miles
    /^\d{3}(\D|$)/.test(s.slice(i + 1)) && s.includes(',') ? '' : m
  ).replace(',', '.');
  const value = Number(clean);
  if (!isFinite(value)) return NaN;
  return Math.round(value * 100);
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}
