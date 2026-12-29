import type { Insight } from './types';
import { db } from './db';
import { isInstalled, isIOS } from './lib/ios';

export function canNotify(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function permissionState(): NotificationPermission | 'unsupported' {
  return canNotify() ? Notification.permission : 'unsupported';
}

export async function requestPermission(): Promise<boolean> {
  if (!canNotify()) return false;
  if (Notification.permission === 'granted') return true;
  const res = await Notification.requestPermission();
  return res === 'granted';
}

const ICON_URL = `${import.meta.env.BASE_URL}icons/icon-192.png`;

export async function showNotification(title: string, body: string, tag?: string): Promise<void> {
  if (!canNotify() || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(title, { body, icon: ICON_URL, tag });
      return;
    }
  } catch {
    /* sin service worker: caemos al constructor */
  }
  try {
    new Notification(title, { body, icon: ICON_URL, tag });
  } catch {
    /* algunos navegadores móviles exigen service worker; lo ignoramos */
  }
}

/** Notifica señales nuevas del asesor (máx. 3) y las marca como notificadas. */
export async function notifyInsights(insights: Insight[]): Promise<void> {
  const settings = await db.settings.get('app');
  if (!settings?.notifEnabled || permissionState() !== 'granted') return;
  for (const ins of insights.slice(0, 3)) {
    await showNotification('Faro · ' + ins.title, ins.body, 'faro-' + ins.key);
    await db.insights.update(ins.key, { notified: true });
  }
}

/** Registra el service worker (solo producción) e intenta la revisión periódica. */
export async function setupPWA(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // Pide a iOS que no borre los datos si falta espacio. Solo ahí: otros navegadores preguntan a la persona.
  if (isIOS && isInstalled) navigator.storage?.persist?.().catch(() => undefined);
  try {
    const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
    // Revisión periódica en segundo plano: Chrome/Edge con la PWA instalada.
    const anyReg = reg as ServiceWorkerRegistration & {
      periodicSync?: { register(tag: string, opts: { minInterval: number }): Promise<void> };
    };
    if (anyReg.periodicSync) {
      try {
        await anyReg.periodicSync.register('faro-revision', { minInterval: 12 * 60 * 60 * 1000 });
      } catch {
        /* el navegador puede denegarlo si la PWA no está instalada; no pasa nada */
      }
    }
  } catch {
    /* sin service worker seguimos funcionando, solo sin offline/push */
  }
}
