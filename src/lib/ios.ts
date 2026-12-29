/*
 * Lo que iPhone y iPad hacen distinto. Todos sus navegadores comparten estas reglas de Apple:
 * - En una pestaña, los datos de un sitio se pueden borrar tras 7 días sin usarlo; instalado, no.
 * - La app instalada guarda sus datos aparte de los de Safari: empieza vacía.
 * - Los avisos solo existen en la app instalada (iOS 16.4 o posterior) y sin revisión en segundo plano.
 */
const ua = navigator.userAgent;
// El iPad se presenta como Mac, pero ningún Mac tiene pantalla táctil.
export const isIPad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const isIOS = isIPad || /iPhone|iPod/.test(ua);

export const isInstalled = matchMedia('(display-mode: standalone)').matches
  || (navigator as Navigator & { standalone?: boolean }).standalone === true;
