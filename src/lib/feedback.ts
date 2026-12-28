/** Avisos breves y confirmaciones, para usarlos desde cualquier pantalla. */
export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
}

export interface Confirmation {
  title: string;
  body: string;
  action: string;
  resolve: (ok: boolean) => void;
}

interface State {
  toast: Toast | null;
  confirmation: Confirmation | null;
}

let state: State = { toast: null, confirmation: null };
let timer: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const feedback = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

export function showToast(text: string, action?: Toast['action']) {
  clearTimeout(timer);
  set({ toast: { id: nextId++, text, action } });
  timer = setTimeout(hideToast, action ? 10000 : 5000);
}

export function hideToast() {
  clearTimeout(timer);
  set({ toast: null });
}

/** Sustituye a window.confirm: resuelve true solo si se pulsa el botón de la acción. */
export function askConfirm(q: Omit<Confirmation, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    set({ confirmation: { ...q, resolve: (ok) => { set({ confirmation: null }); resolve(ok); } } });
  });
}
