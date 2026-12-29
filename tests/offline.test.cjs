/*
 * Pruebas de arranque sin conexión de Faro en Chromium real, sin datos personales.
 * Uso:  npm run build && node --test tests/offline.test.cjs   (requiere Playwright con Chromium)
 *
 * El servidor local publica dist/ (o, en la rama publicada, la raíz) bajo /faro/, como GitHub Pages, y "sin conexión"
 * significa que deja de aceptar conexiones. Responde con max-age=0 para reproducir
 * lo que pasa una vez vencida la caché HTTP de 10 minutos de Pages.
 */
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const REPO = path.resolve(__dirname, '..');
const ROOT = fs.existsSync(path.join(REPO, 'package.json')) ? path.join(REPO, 'dist') : REPO;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

// Solo está en develop: en la rama publicada, las pruebas que parten de la 2.1.1 se omiten.
const SW_211 = path.join(__dirname, 'fixtures', 'sw-2.1.1.js');
const desde211 = { skip: !fs.existsSync(SW_211) && 'sin el service worker de la 2.1.1' };

let server, browser, context, url;
// (rutaRelativa) => código HTTP de error, 'corte' (a media descarga), 'red' (sin respuesta),
// 'cuelgue' (no contesta nunca), 'html' (200 con una página en lugar del archivo) o undefined para servir normal
let failWith;
let release; // '' o '-B': la misma app con otros nombres en assets/, como una versión nueva en Pages
let swSource; // () => código de sw.js

beforeEach(async () => {
  failWith = () => undefined;
  release = '';
  swSource = () => fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const rel = pathname.replace(/^\/faro\//, '') || 'index.html';
    // Como en Pages, solo existen los archivos de la versión publicada.
    const inRelease = !rel.startsWith('assets/') || /-B\.\w+$/.test(rel) === (release === '-B');
    const file = path.join(ROOT, inRelease ? rel.replace(/-B(\.\w+)$/, '$1') : 'no-existe');
    const error = failWith(rel);
    if (error === 'cuelgue') return;
    if (error === 'red') return req.socket.destroy();
    if (error === 'html') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Vuelve más tarde</h1>');
    if (typeof error === 'number' || !pathname.startsWith('/faro/') || !fs.existsSync(file)) {
      res.writeHead(typeof error === 'number' ? error : 404, { 'Content-Type': 'text/html' });
      return res.end('<h1>Error del servidor</h1>');
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'max-age=0, must-revalidate',
      Vary: 'Accept-Encoding',
      ...(error === 'corte' && { 'Transfer-Encoding': 'chunked' }),
    });
    let body = fs.readFileSync(file);
    if (rel === 'index.html') body = body.toString().replace(/(assets\/[\w-]+)(\.(?:js|css))/g, `$1${release}$2`);
    if (rel === 'sw.js') body = swSource();
    if (error === 'corte') return res.write(body.slice(0, body.length / 2), () => req.socket.destroy());
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}/faro/`;
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 390, height: 844 } });
});

afterEach(async () => {
  await browser.close();
  goOffline();
});

function goOffline() {
  server.close();
  server.closeAllConnections();
}

/** Primera visita: espera a que la app pinte y el service worker quede activo. */
async function firstVisit() {
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('.topbar').waitFor();
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active.state === 'activated';
  });
  return page;
}

async function assertAppOpens() {
  const page = await context.newPage();
  await page.goto(url).catch(() => {}); // si falla, lo dice la comprobación de abajo
  const opened = await page
    .locator('.topbar')
    .waitFor({ timeout: 5000 })
    .then(() => true, () => false);
  assert.ok(opened, 'la app no se abrió');
  const styled = await page.locator('.topbar').evaluate((el) => getComputedStyle(el).position);
  assert.equal(styled, 'sticky', 'la app se abrió sin su hoja de estilos');
  return page;
}

const releaseOf = (page) => page.evaluate(() =>
  (/-B\.js$/.test(document.querySelector('script[src]').src) ? '-B' : ''));

/** Deja la app instalada y controlada por el service worker, sin pestañas abiertas. */
async function installed() {
  const page = await firstVisit();
  await page.reload();
  await page.locator('.topbar').waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.close();
}

/** Página del mismo sitio que no registra el service worker por su cuenta. */
async function blankPage() {
  const page = await context.newPage();
  await page.goto(url + 'manifest.webmanifest');
  return page;
}

/** Registra sw.js y espera a que esa copia quede activa. */
const activate = (page) => page.evaluate(async () => {
  const reg = await navigator.serviceWorker.register('/faro/sw.js');
  await reg.update();
  const sw = reg.installing || reg.waiting || reg.active;
  while (!['activated', 'redundant'].includes(sw.state)) {
    await new Promise((r) => sw.addEventListener('statechange', r, { once: true }));
  }
  return sw.state;
});

test('abre sin conexión tras una única visita', async () => {
  const page = await firstVisit();
  await page.close();
  goOffline();
  await assertAppOpens();
});

test('un error del servidor no reemplaza la copia sin conexión', async () => {
  const page = await firstVisit();
  await page.reload(); // segunda visita: ya controlada por el service worker
  await page.locator('.topbar').waitFor();
  failWith = (rel) => (rel === 'index.html' ? 503 : undefined);
  await page.reload();
  await page.close();
  goOffline();
  await assertAppOpens();
});

test('el service worker se instala aunque falle la descarga previa', async () => {
  const page = await blankPage();
  failWith = (rel) => (rel === 'sw.js' ? undefined : 503);
  const state = await activate(page);
  assert.equal(state, 'activated');
});

test('al activarse solo borra cachés antiguas de Faro', async () => {
  const page = await blankPage();
  await page.evaluate(async () => {
    for (const name of ['otra-app-v1', 'faro-viajes-v1', 'faro-shell-v0', 'faro-assets-v0']) {
      await (await caches.open(name)).put('/dato', new Response(name));
    }
  });
  await activate(page);
  const names = await page.evaluate(async () => (await caches.keys()).sort());
  assert.deepEqual(names, ['faro-assets-v1', 'faro-shell-v1', 'faro-viajes-v1', 'otra-app-v1']);
  assert.equal(await page.evaluate(async () => (await caches.match('/dato', { cacheName: 'otra-app-v1' })).text()), 'otra-app-v1');
});

for (const failure of [404, 503, 'red', 'corte', 'html']) {
  for (const type of ['js', 'css']) {
    test(`una versión nueva cuyo ${type} falla (${failure}) no sustituye a la última completa`, async () => {
      await installed();
      release = '-B';
      failWith = (rel) => (rel.endsWith(`-B.${type}`) ? failure : undefined);
      let page = await assertAppOpens();
      assert.equal(await releaseOf(page), '', 'mostró la versión incompleta');
      await page.close();

      // Reintento: cuando la descarga se completa, entra la nueva y queda para usarla sin conexión.
      failWith = () => undefined;
      page = await assertAppOpens();
      assert.equal(await releaseOf(page), '-B', 'no adoptó la versión nueva');
      await page.close();
      goOffline();
      assert.equal(await releaseOf(await assertAppOpens()), '-B');
    });
  }
}

test('si se corta la conexión entre la página y sus archivos, sin conexión abre la versión anterior', async () => {
  await installed();
  release = '-B';
  failWith = (rel) => (rel.startsWith('assets/') ? 'red' : undefined);
  const page = await context.newPage();
  await page.goto(url);
  await page.close();
  goOffline();
  assert.equal(await releaseOf(await assertAppOpens()), '');
});

for (const failure of [404, 500, 503, 'red', 'corte', 'html']) {
  test(`si la página falla (${failure}) abre la última versión completa`, async () => {
    await installed();
    failWith = (rel) => (rel === 'index.html' ? failure : undefined);
    await assertAppOpens();
  });
}

for (const slow of ['index.html', 'assets/']) {
  test(`si el servidor no contesta (${slow}) abre la última versión completa`, async () => {
    await installed();
    release = '-B';
    failWith = (rel) => (rel.startsWith(slow) ? 'cuelgue' : undefined);
    const page = await context.newPage();
    await page.goto(url, { timeout: 8000 });
    await page.locator('.topbar').waitFor();
    assert.equal(await releaseOf(page), '');
  });
}

test('sin espacio para guardar la versión nueva, funciona en línea y conserva la anterior sin conexión', async () => {
  await installed();
  let page = await blankPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize: 1000 });
  const error = await page.evaluate(async () =>
    (await caches.open('prueba')).put('/x', new Response('x'.repeat(5000))).then(() => 'guardó', (e) => e.name));
  assert.equal(error, 'QuotaExceededError', 'la cuota no se aplicó');
  release = '-B';
  const online = await assertAppOpens();
  assert.equal(await releaseOf(online), '-B');
  await online.close();
  goOffline();
  assert.equal(await releaseOf(await assertAppOpens()), '');
});

for (const [how, blocked] of Object.entries({
  'rechaza las promesas': '{ value: { open: no, match: no, keys: no, delete: no } }',
  'lanza al leerlo': '{ get() { throw error; } }',
})) {
  test(`con el almacenamiento de cachés bloqueado (${how}), la app abre en línea`, async () => {
    const real = swSource();
    swSource = () => `const error = new DOMException('bloqueado', 'SecurityError');
      const no = () => Promise.reject(error);
      Object.defineProperty(self, 'caches', ${blocked});\n${real}`;
    await installed();
    await assertAppOpens();
  });
}

test('una página servida en lugar de los archivos no estropea la copia guardada', async () => {
  await installed();
  failWith = (rel) => (rel.startsWith('assets/') ? 'html' : undefined);
  const page = await assertAppOpens();
  await page.waitForLoadState('networkidle');
  await page.close();
  goOffline();
  await assertAppOpens();
});

test('dos pestañas durante una actualización: ambas siguen usables y quedan en la versión nueva', async () => {
  await installed();
  const one = await assertAppOpens();
  release = '-B';
  const [two, three] = await Promise.all([assertAppOpens(), assertAppOpens()]);
  assert.deepEqual([await releaseOf(two), await releaseOf(three)], ['-B', '-B']);
  await one.getByRole('button', { name: 'Plan', exact: true }).click();
  await one.waitForFunction(() => location.hash === '#plan');
  assert.equal(await releaseOf(one), '', 'la pestaña abierta se recargó sola');
  goOffline();
  await Promise.all([one, two].map(async (p) => {
    await p.reload();
    await p.locator('.topbar').waitFor();
    assert.equal(await releaseOf(p), '-B');
  }));
});

test('si se revierte la publicación, vuelve a la versión anterior también sin conexión', async () => {
  await installed();
  release = '-B';
  await (await assertAppOpens()).close();
  release = '';
  const page = await assertAppOpens();
  assert.equal(await releaseOf(page), '');
  await page.close();
  goOffline();
  assert.equal(await releaseOf(await assertAppOpens()), '');
});

test('abrir otro archivo de Faro en una pestaña no reemplaza la copia sin conexión', async () => {
  await installed();
  await (await blankPage()).close();
  goOffline();
  await assertAppOpens();
});

test('al actualizar desde la 2.1.1 conserva movimientos y tema, y repara una copia incompleta', desde211, async () => {
  const candidate = swSource();
  swSource = () => fs.readFileSync(SW_211, 'utf8');
  await installed();
  let page = await assertAppOpens();
  await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click();
  await page.getByText('Próximos cargos').waitFor();
  await page.getByRole('button', { name: 'Cambiar a tema oscuro' }).first().click();
  const stored = () => page.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('faroDB'); q.onsuccess = () => r(q.result); });
    const read = (name) => new Promise((r) => { const q = db.transaction(name).objectStore(name).getAll(); q.onsuccess = () => r(q.result); });
    const out = [await read('transactions'), await read('accounts'), await read('recurrents'), localStorage.getItem('faro-theme')];
    db.close();
    return JSON.stringify(out);
  });
  const before = await stored();
  assert.ok(JSON.parse(before)[0].length > 50 && before.endsWith('"dark"]'));

  // La 2.1.1 guarda la página de la versión nueva aunque sus archivos no lleguen.
  release = '-B';
  failWith = (rel) => (rel.startsWith('assets/') ? 503 : undefined);
  await page.goto(url);
  assert.ok(await page.evaluate(async () => (await (await caches.match('index.html')).text()).includes('-B.js')));

  failWith = () => undefined;
  swSource = () => candidate;
  await page.goto(url + 'manifest.webmanifest');
  assert.equal(await activate(page), 'activated');
  await page.close();
  goOffline();
  page = await assertAppOpens();
  assert.equal(await releaseOf(page), '-B');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  assert.equal(await stored(), before);
});
