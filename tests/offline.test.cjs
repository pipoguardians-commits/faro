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

let server, browser, context, url;
let failWith; // (rutaRelativa) => código HTTP de error, o undefined para servir normal

beforeEach(async () => {
  failWith = () => undefined;
  server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const rel = pathname.replace(/^\/faro\//, '') || 'index.html';
    const file = path.join(ROOT, rel);
    const error = failWith(rel);
    if (error || !pathname.startsWith('/faro/') || !fs.existsSync(file)) {
      res.writeHead(error || 404, { 'Content-Type': 'text/html' });
      return res.end('<h1>Error del servidor</h1>');
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'max-age=0, must-revalidate',
      Vary: 'Accept-Encoding',
    });
    res.end(fs.readFileSync(file));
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
}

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
  // Una página del mismo sitio que no registra el service worker por su cuenta.
  const page = await context.newPage();
  await page.goto(url + 'manifest.webmanifest');
  failWith = (rel) => (rel === 'sw.js' ? undefined : 503);
  const state = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.register('/faro/sw.js');
    const sw = reg.installing || reg.waiting || reg.active;
    while (!['activated', 'redundant'].includes(sw.state)) {
      await new Promise((r) => sw.addEventListener('statechange', r, { once: true }));
    }
    return sw.state;
  });
  assert.equal(state, 'activated');
});
