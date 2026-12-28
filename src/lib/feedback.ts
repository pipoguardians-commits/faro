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
  toasts: Toast[];
  confirmation: Confirmation | null;
}

let state: State = { toasts: [], confirmation: null };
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

/**
 * Un aviso informativo sustituye al anterior. Los que traen acción («Deshacer») se apilan
 * y caducan por separado: dos borrados seguidos se pueden recuperar los dos.
 */
export function showToast(text: string, action?: Toast['action']) {
  const id = nextId++;
  set({ toasts: [...state.toasts.filter((t) => t.action), { id, text, action }] });
  setTimeout(() => hideToast(id), action ? 10000 : 5000);
}

export function hideToast(id: number) {
  if (state.toasts.some((t) => t.id === id)) set({ toasts: state.toasts.filter((t) => t.id !== id) });
}

/** Sustituye a window.confirm: resuelve true solo si se pulsa el botón de la acción. */
export function askConfirm(q: Omit<Confirmation, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    set({ confirmation: { ...q, resolve: (ok) => { set({ confirmation: null }); resolve(ok); } } });
  });
}
