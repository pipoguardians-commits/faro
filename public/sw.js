/* Service worker de Faro: caché de la app + notificaciones + revisión periódica. */
const SHELL_CACHE = 'faro-shell-v1';
const ASSET_CACHE = 'faro-assets-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  // Si la descarga previa falla, el SW se instala igual y el caché se llena con el uso.
  event.waitUntil(precargarApp().catch(() => undefined));
});

/* Guarda index.html y los archivos que enlaza, para abrir sin conexión desde la primera visita. */
async function precargarApp() {
  const page = await fetch('index.html', { cache: 'no-cache' });
  if (!page.ok) return;
  const html = await page.clone().text();
  const urls = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)]
    .map((m) => new URL(m[1], page.url).href)
    .filter((u) => u.startsWith(self.registration.scope));
  const assets = await caches.open(ASSET_CACHE);
  await assets.addAll([...new Set(urls)]);
  // Al final: la página solo se guarda si ya están todos sus archivos.
  const shell = await caches.open(SHELL_CACHE);
  await shell.put('index.html', page);
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== ASSET_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // Red primero; si no hay conexión, la copia en caché de la app.
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          if (fresh.ok) {
            const cache = await caches.open(SHELL_CACHE);
            cache.put('index.html', fresh.clone()); // relativo al ámbito del SW
          }
          return fresh;
        } catch {
          const cached = await caches.match('index.html');
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSET_CACHE);
      const cached = await cache.match(req);
      const network = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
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
