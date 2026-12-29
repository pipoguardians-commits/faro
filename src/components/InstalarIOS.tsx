import { useState } from 'react';
import { exportBackup } from '../lib/backup';
import { useData } from '../lib/data';
import { isInstalled, isIOS, isIPad } from '../lib/ios';
import { Icon } from './icons';

const KEY = 'faro-ios-instalar';

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(KEY) === 'no';
  } catch {
    return false;
  }
}

/** Cómo instalar Faro en iPhone y iPad, donde el navegador no lo ofrece. En Ajustes no se puede descartar. */
export function InstalarIOS({ dismissable = false }: { dismissable?: boolean }) {
  const { txs } = useData();
  const [hidden, setHidden] = useState(() => dismissable && wasDismissed());
  if (!isIOS || isInstalled || hidden) return null;

  const dismiss = () => {
    try { localStorage.setItem(KEY, 'no'); } catch { /* volverá a salir la próxima vez */ }
    setHidden(true);
  };

  return (
    <section className="card install">
      <h2>Instala Faro en tu {isIPad ? 'iPad' : 'iPhone'}</h2>
      <p className="subtle">
        En el navegador, {isIPad ? 'iPadOS' : 'iOS'} puede borrar tus datos si pasas 7 días sin usar Faro. Instalada, los conserva.
      </p>
      <ol className="rules">
        <li>Toca «Compartir» en el navegador. En Safari puede estar dentro del menú «···».</li>
        <li>Elige «Agregar a Inicio» y, si aparece, deja activado «Abrir como app web».</li>
        <li>Abre Faro desde su ícono nuevo.</li>
      </ol>
      {txs.length > 0 && (
        <p className="footnote">La app instalada empieza vacía. Exporta antes una copia e impórtala allí, en Ajustes → Tus datos.</p>
      )}
      {(txs.length > 0 || dismissable) && (
        <div className="btn-row">
          {txs.length > 0 && <button className="btn" onClick={exportBackup}><Icon name="subir" size={18} />Exportar copia</button>}
          {dismissable && <button className="btn" onClick={dismiss}>Ahora no</button>}
        </div>
      )}
    </section>
  );
}
