import { useSyncExternalStore } from 'react';

/*
 * Tema claro u oscuro. Por omisión sigue al sistema; el botón guarda la elección contraria en este
 * dispositivo (localStorage, aparte de la base de datos). Volver al tema del sistema borra la elección
 * y Faro lo sigue de nuevo. index.html aplica lo mismo antes de pintar, para que no haya destello.
 */
export type Theme = 'light' | 'dark';

const KEY = 'faro-theme';
const BAR_COLOR: Record<Theme, string> = { light: '#f1f5fa', dark: '#0a1018' }; // --bg
const system = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();
let chosen = read();

function read(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null; // almacenamiento bloqueado: la elección dura lo que dure la app abierta
  }
}

const systemTheme = (): Theme => (system.matches ? 'dark' : 'light');
const current = (): Theme => chosen ?? systemTheme();

function apply() {
  const theme = current();
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', BAR_COLOR[theme]));
  listeners.forEach((f) => f());
}

export function toggleTheme() {
  const next: Theme = current() === 'dark' ? 'light' : 'dark';
  chosen = next === systemTheme() ? null : next;
  try {
    if (chosen) localStorage.setItem(KEY, chosen);
    else localStorage.removeItem(KEY);
  } catch { /* ver read() */ }
  apply();
}

system.addEventListener('change', apply);
apply();

export function useTheme(): Theme {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, current);
}
