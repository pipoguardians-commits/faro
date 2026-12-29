/* Service worker de Faro: caché de la app + notificaciones + revisión periódica. */
const SHELL_CACHE = 'faro-shell-v1';
const ASSET_CACHE = 'faro-assets-v1';
// El origen se comparte con otros sitios de GitHub Pages: solo estas cachés son de Faro.
const CACHES_DE_FARO = /^faro-(shell|assets)-v\d+$/;
// Con una copia completa guardada, lo que se espera a la red antes de abrirla.
const ESPERA_MS = 4000;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  // Si la descarga previa falla, el SW se instala igual y el caché se llena con el uso.
  event.waitUntil(traerVersion('index.html', { cache: 'no-cache' }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => CACHES_DE_FARO.test(k) && k !== SHELL_CACHE && k !== ASSET_CACHE)
            .map((k) => caches.delete(k))
        );
      } catch {
        // Almacenamiento bloqueado: no hay nada que limpiar.
      }
      await self.clients.claim();
    })()
  );
});

/* Lee de una caché; si el almacenamiento falla es como si no hubiera nada guardado. */
async function leer(nombre, clave) {
  try {
    return await (await caches.open(nombre)).match(clave, { ignoreVary: true });
  } catch {
    return undefined;
  }
}

/* Los archivos de Faro que enlaza una página y que aún no están guardados. */
async function archivosPendientes(html) {
  const scope = self.registration.scope;
  const urls = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)]
    .map((m) => new URL(m[1], scope).href)
    .filter((u) => u.startsWith(scope));
  if (!urls.some((u) => u.endsWith('.js'))) throw new Error('No es la página de Faro');
  const guardados = await Promise.all(urls.map((u) => leer(ASSET_CACHE, u)));
  return [...new Set(urls.filter((_, i) => !guardados[i]))];
}

/* Un 200 con una página de error en lugar del archivo tampoco sirve. */
const esArchivo = (res) => res.ok && !/^text\/html/i.test(res.headers.get('Content-Type') || '');

async function guardarArchivo(clave, res) {
  await (await caches.open(ASSET_CACHE)).put(clave, res);
}

async function descargar(url) {
  const res = await fetch(url);
  if (!esArchivo(res)) throw new Error(`${res.status} ${url}`);
  const copia = res.clone();
  await res.arrayBuffer(); // falla si la descarga se corta a la mitad
  return [url, copia];
}

/*
 * Trae la página y los archivos que le falten. Solo cuando están todos se guarda, y la página va al
 * final: hasta ese momento, sin conexión se sigue abriendo la versión anterior completa.
 */
async function traerVersion(peticion, opciones) {
  let pagina;
  try {
    pagina = await fetch(peticion, opciones);
    // Una redirección la sigue el navegador; un 4xx o 5xx no sirve si hay copia guardada.
    if (!pagina.ok) return { pagina, completa: pagina.type === 'opaqueredirect' };
    const copia = pagina.clone();
    const descargas = await Promise.all((await archivosPendientes(await pagina.clone().text())).map(descargar));
    try {
      await Promise.all(descargas.map(([url, res]) => guardarArchivo(url, res)));
      const shell = await caches.open(SHELL_CACHE);
      await shell.put('index.html', copia); // relativo al ámbito del SW
    } catch {
      // Sin espacio o con el almacenamiento bloqueado: en línea funciona y lo guardado no cambia.
    }
    return { pagina, completa: true };
  } catch {
    return { pagina, completa: false };
  }
}

/* La página guardada, solo si también lo están todos sus archivos. */
async function versionGuardada() {
  try {
    const pagina = await leer(SHELL_CACHE, 'index.html');
    const pendientes = await archivosPendientes(await pagina.clone().text());
    return pendientes.length ? undefined : pagina;
  } catch {
    return undefined;
  }
}

/* Red primero; si falla, tarda o llega incompleta, la última versión completa. */
async function abrirApp(red) {
  const nueva = await Promise.race([red, new Promise((r) => setTimeout(r, ESPERA_MS))]);
  if (nueva && nueva.completa) return nueva.pagina;
  const guardada = await versionGuardada();
  if (guardada) return guardada;
  const { pagina } = await red;
  return pagina || (await leer(SHELL_CACHE, 'index.html')) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    const scope = self.registration.scope;
    if ([scope, scope + 'index.html'].includes(url.origin + url.pathname)) {
      const red = traerVersion(req);
      event.waitUntil(red); // si se abrió la copia guardada, la nueva se termina de guardar para la próxima vez
      event.respondWith(abrirApp(red));
    } else {
      // Otro archivo abierto en una pestaña: no es la app y no debe ocupar su lugar en la caché.
      event.respondWith(fetch(req).catch(async () => (await versionGuardada()) || Response.error()));
    }
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await leer(ASSET_CACHE, req);
      const network = fetch(req)
        .then((res) => {
          if (esArchivo(res)) guardarArchivo(req, res.clone()).catch(() => undefined);
          return res;
        })
        .catch(() => undefined);
      return cached || (await network) || Response.error();
    })()
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'NOTIFY') {
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: data.tag || undefined,
    });
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (list.length > 0) return list[0].focus();
      return self.clients.openWindow(self.registration.scope);
    })()
  );
});

/* Revisión periódica en segundo plano (Chrome/Edge con la PWA instalada). */
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'faro-revision') {
    event.waitUntil(revisionPeriodica());
  }
});

function abrirDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('faroDB');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function leerTodo(db, store) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    } catch (e) {
      resolve([]);
    }
  });
}

function guardar(db, store, value) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function revisionPeriodica() {
  let db;
  try {
    db = await abrirDB();
  } catch {
    return;
  }

  // 1) Avisos del asesor pendientes de notificar.
  const insights = await leerTodo(db, 'insights');
  const pendientes = insights
    .filter((i) => !i.notified && (i.severity === 'aviso' || i.severity === 'critico'))
    .slice(0, 3);
  for (const ins of pendientes) {
    await self.registration.showNotification('Faro · ' + ins.title, {
      body: ins.body,
      icon: 'icons/icon-192.png',
      tag: 'faro-insight-' + ins.key,
    });
    ins.notified = true;
    await guardar(db, 'insights', ins);
  }

  // 2) Recordatorio si llevas días sin registrar movimientos.
  const txs = await leerTodo(db, 'transactions');
  if (txs.length > 0) {
    let ultima = '';
    for (const t of txs) if (t.date > ultima) ultima = t.date;
    const dias = Math.floor((Date.now() - new Date(ultima + 'T12:00:00').getTime()) / 86400000);
    if (dias >= 3) {
      await self.registration.showNotification('Faro · Ponte al día', {
        body: 'Llevas ' + dias + ' días sin registrar movimientos. Dos minutos y tu plan vuelve a estar al día.',
        icon: 'icons/icon-192.png',
        tag: 'faro-recordatorio',
      });
    }
  }
}
