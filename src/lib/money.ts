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
  return (ratio * 100).toFixed(digits) + ' %';
}

/**
 * Convierte texto del usuario a céntimos; NaN si no es válido.
 * Formato mexicano: la coma separa miles y el punto, decimales ('1,500' y '1,500.00').
 * Una coma que no puede ser de miles se acepta como decimal ('12,50'), igual que '1.500,50'.
 */
export function parseAmount(text: string): number {
  let clean = text.replace(/[\s$]/g, '');
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(clean)) clean = clean.replace(/,/g, '');
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+,\d*$/.test(clean)) clean = clean.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d*,\d*$/.test(clean)) clean = clean.replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(clean) ? Math.round(Number(clean) * 100) : NaN;
}

/** Céntimos como texto editable: '1,500.00'. parseAmount lo lee de vuelta sin cambios. */
export function centsToInput(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
