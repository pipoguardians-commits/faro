import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { monthKey, monthLabel, shiftMonth } from '../lib/dates';
import { feedback, hideToast } from '../lib/feedback';
import { fmt, parseAmount } from '../lib/money';
import type { TxType } from '../types';
import { Icon } from './icons';

export const TYPE_LABELS: Record<TxType, string> = {
  gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Mover', inversion: 'Invertir',
};

export function MonthNav({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const current = monthKey();
  return (
    <div className="month-nav">
      <button className="icon-btn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mes anterior"><Icon name="izquierda" /></button>
      <div className="month-title">
        <h1 aria-live="polite">{monthLabel(month)}</h1>
        {month !== current && <button className="link" onClick={() => setMonth(current)}>Volver a este mes</button>}
      </div>
      <button className="icon-btn" disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Mes siguiente"><Icon name="derecha" /></button>
    </div>
  );
}

/**
 * Hoja modal sobre <dialog>: el navegador retiene el foco, bloquea el fondo, cierra con
 * Escape (o el gesto «atrás» de Android) y devuelve el foco al botón que la abrió.
 */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const downOutside = useRef(false);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    (dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog).focus();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    const dialog = ref.current!;
    const onCancel = (e: Event) => {
      if (e.target !== dialog) return;
      e.preventDefault(); // lo cierra React al desmontarlo
      close.current();
    };
    dialog.addEventListener('cancel', onCancel);
    return () => dialog.removeEventListener('cancel', onCancel);
  }, []);

  // El teclado de iOS y Android tapa la parte baja de la página sin encogerla: la hoja se apoya encima de él.
  useEffect(() => {
    const dialog = ref.current!;
    const view = window.visualViewport;
    if (!view) return;
    const fit = (e?: Event) => {
      const covered = innerHeight - view.offsetTop - view.height;
      // Menos de 100 px son las barras del navegador; con zoom, la diferencia no es el teclado.
      const keyboard = view.scale < 1.05 && innerHeight - view.height > 100;
      dialog.classList.toggle('with-keyboard', keyboard);
      dialog.style.setProperty('--covered', `${keyboard ? Math.max(0, covered) : 0}px`);
      dialog.style.setProperty('--top', `${keyboard ? view.offsetTop : 0}px`);
      dialog.style.setProperty('--visible', keyboard ? `${view.height}px` : '100dvh');
      if (keyboard && e?.type === 'resize' && dialog.contains(document.activeElement)) {
        document.activeElement!.scrollIntoView({ block: 'center' });
      }
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="sheet"
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby={titleId}
      // Solo cierra si el toque empieza y termina fuera: arrastrar al seleccionar texto no pierde lo escrito.
      onPointerDown={(e) => { downOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (downOutside.current && e.target === e.currentTarget) onClose(); }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="cerrar" /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="empty">{text}</p>;
}

/** Segmentos de tipo de movimiento. */
export function TypePicker({ value, onChange }: { value: TxType; onChange: (t: TxType) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Tipo de movimiento">
      {(Object.keys(TYPE_LABELS) as TxType[]).map((t) => (
        <button key={t} type="button" aria-pressed={value === t} onClick={() => onChange(t)}>{TYPE_LABELS[t]}</button>
      ))}
    </div>
  );
}

/** Repite el importe tal como se va a guardar: así un error se nota antes de guardar. */
export function AmountEcho({ text, currency }: { text: string; currency?: string }) {
  const cents = text.trim() ? parseAmount(text) : NaN;
  if (!text.trim()) return null;
  return (
    <small className={isFinite(cents) ? 'echo' : 'echo neg'} aria-live="polite">
      {isFinite(cents) ? `Se guardará ${fmt(cents, { currency })}` : 'No se entiende este importe. Escríbelo así: 1,500.50'}
    </small>
  );
}

export function FormError({ text }: { text: string }) {
  return <p className="form-error" role="alert">{text}</p>;
}

/** Pinta el aviso breve y la confirmación pendientes. Se monta una vez, en App. */
export function FeedbackHost() {
  const { toasts, confirmation } = useSyncExternalStore(feedback.subscribe, feedback.get);
  return (
    <>
      <div className="toast-area" role="status">
        {toasts.map((toast) => (
          <div className="toast" key={toast.id}>
            <span>{toast.text}</span>
            {toast.action && <button onClick={() => { toast.action!.run(); hideToast(toast.id); }}>{toast.action.label}</button>}
            <button onClick={() => hideToast(toast.id)} aria-label="Cerrar aviso"><Icon name="cerrar" size={18} /></button>
          </div>
        ))}
      </div>
      {confirmation && (
        <Modal key={confirmation.title} title={confirmation.title} onClose={() => confirmation.resolve(false)}>
          <p className="subtle">{confirmation.body}</p>
          <div className="actions">
            <button className="btn" data-autofocus onClick={() => confirmation.resolve(false)}>Cancelar</button>
            <button className="btn danger" onClick={() => confirmation.resolve(true)}>{confirmation.action}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
