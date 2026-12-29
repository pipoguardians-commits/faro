import { exportData } from '../db';
import { showToast } from './feedback';
import { isIOS } from './ios';

/** Entrega la copia de seguridad: descarga o, en iPhone y iPad, el menú Compartir. */
export async function exportBackup(): Promise<void> {
  const name = `faro-copia-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([await exportData()], name, { type: 'application/json' });

  // En la app instalada en iOS, descargar abre una vista de la que no se puede volver (WebKit 290847).
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      // AbortError: la persona cerró el menú. InvalidStateError: ya estaba abierto (doble toque).
      if (!['AbortError', 'InvalidStateError'].includes((e as Error).name)) showToast('No se pudo compartir la copia. Inténtalo de nuevo.');
    }
    return;
  }

  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  // Safari lee el archivo después del clic: si se libera enseguida, la descarga falla.
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
