/*
 * Estrés local de Faro en Chromium real con movimientos sintéticos. No toca la web pública.
 * Uso:  npm run build && node --test tests/estres.test.cjs   (requiere Playwright con Chromium)
 *
 * Los tiempos y la memoria se informan como diagnóstico, sin umbral: dependen del equipo.
 * Lo que se exige es que las cuentas cuadren, que nada se duplique y que no haya errores.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const DIST = path.join(__dirname, '..', 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const TABS = ['#actividad', '#plan', '#invertir', '#asesor', '#ajustes', '#inicio'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const money = (cents) => (cents / 100).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

let server, browser, url;

before(async () => {
  server = http.createServer((req, res) => {
    const rel = new URL(req.url, 'http://localhost').pathname.replace(/^\/faro\//, '') || 'index.html';
    const file = path.join(DIST, rel);
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}/faro/`;
  browser = await chromium.launch();
});
after(async () => {
  await browser.close();
  server.close();
});

/** Copia de seguridad sintética y los saldos que debe dar, calculados aparte de la app. */
function synthetic(count) {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const accounts = ['corriente', 'efectivo', 'ahorro'].map((type) =>
    ({ id: `acc-${type}`, name: `Cuenta ${type}`, type, currency: 'MXN', initialBalance: 5000000 }));
  const balances = Object.fromEntries(accounts.map((a) => [a.id, a.initialBalance]));
  const now = new Date();
  const transactions = Array.from({ length: count }, (_, i) => {
    const date = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - rnd(730)));
    const amount = 1 + rnd(90000);
    const t = { id: `sint-${i}`, date, amount, accountId: 'acc-corriente', note: `Sintético ${i}` };
    const kind = rnd(10);
    if (kind < 7) {
      balances['acc-corriente'] -= amount;
      return { ...t, type: 'gasto', categoryId: ['cat-ocio', 'cat-viajes', 'cat-salud'][rnd(3)] };
    }
    balances[kind < 9 ? 'acc-corriente' : 'acc-ahorro'] += amount;
    if (kind < 9) return { ...t, type: 'ingreso', categoryId: 'cat-nomina' };
    balances['acc-corriente'] -= amount;
    return { ...t, type: 'transferencia', toAccountId: 'acc-ahorro' };
  });
  const categories = [['ocio', 'estilo'], ['viajes', 'estilo'], ['salud', 'necesidad'], ['nomina', 'ingreso']]
    .map(([id, group]) => ({ id: `cat-${id}`, name: id, group, emoji: '✨' }));
  return { backup: { app: 'faro', version: 2, accounts, categories, transactions, budgets: [], assets: [], recurrents: [] }, balances };
}

async function openWith(context, errors, backup) {
  const page = await open(context, errors);
  await page.evaluate(() => { location.hash = '#ajustes'; });
  await page.locator('input[type=file]').setInputFiles({ name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.getByText('Copia importada correctamente.').waitFor();
  return page;
}

async function open(context, errors) {
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  await page.locator('main[aria-busy=false] .hero, main[aria-busy=false] h1').first().waitFor();
  return page;
}

const readTable = (page, name) => page.evaluate((table) => new Promise((resolve) => {
  const open = indexedDB.open('faroDB');
  open.onsuccess = () => {
    const get = open.result.transaction(table).objectStore(table).getAll();
    get.onsuccess = () => { open.result.close(); resolve(get.result); };
  };
}), name);

async function assertBalances(page, balances) {
  await page.evaluate(() => { location.hash = '#ajustes'; });
  for (const [id, cents] of Object.entries(balances)) {
    await page.locator('.plan-row', { hasText: `Cuenta ${id.slice(4)}` }).getByText(money(cents), { exact: true }).waitFor({ timeout: 5000 });
  }
}

for (const count of [1000, 10000]) {
  test(`${count} movimientos: saldos exactos, pantallas y altas repetidas`, async (t) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const errors = [];
    const { backup, balances } = synthetic(count);
    const timed = async (label, fn) => {
      const start = performance.now();
      const result = await fn();
      t.diagnostic(`${count} · ${label}: ${Math.round(performance.now() - start)} ms`);
      return result;
    };

    let page = await timed('importar', () => openWith(context, errors, backup));
    await page.close();
    page = await timed('abrir', () => open(context, errors));
    await assertBalances(page, balances);

    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const tab of TABS) {
        const ms = await page.evaluate(async (hash) => {
          const start = performance.now();
          location.hash = hash;
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
          return Math.round(performance.now() - start);
        }, tab);
        await page.waitForFunction((hash) => location.hash === hash, tab);
        t.diagnostic(`${count} · ${tab} a ${width} px: ${ms} ms`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${tab} se desborda a ${width} px`);
      }
    }

    // Altas seguidas solo con el teclado, con doble envío: cada una se guarda una vez.
    await page.evaluate(() => { location.hash = '#actividad'; });
    const adds = 15;
    await timed(`${adds} altas`, async () => {
      for (let i = 0; i < adds; i++) {
        await page.getByRole('button', { name: 'Nuevo movimiento' }).press('Enter');
        await page.getByLabel(/^Importe/).fill('1,234.56');
        await page.getByRole('button', { name: /ocio$/ }).press('Enter');
        await page.getByRole('button', { name: 'Guardar gasto' }).evaluate((b) => { b.click(); b.click(); });
        await page.getByRole('dialog').waitFor({ state: 'detached' });
      }
    });
    const stored = await readTable(page, 'transactions');
    assert.equal(stored.length, count + adds);
    assert.equal(new Set(stored.map((x) => x.id)).size, stored.length);
    balances['acc-corriente'] -= adds * 123456;
    await page.reload();
    await assertBalances(page, balances);

    const cdp = await context.newCDPSession(page);
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    const { usage } = await page.evaluate(() => navigator.storage.estimate());
    t.diagnostic(`${count} · memoria JS ${(usedSize / 1e6).toFixed(1)} MB · almacenamiento ${(usage / 1e6).toFixed(1)} MB`);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('40 domiciliados vencidos, tres pestañas y recargas: ningún cargo se duplica', async (t) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const errors = [];
  const { backup, balances } = synthetic(1000);
  let page = await openWith(context, errors, backup);

  // Semanales con la misma primera fecha: 30 cargos por domiciliado, contados a mano.
  const weeks = 30;
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * (weeks - 1));
  const recurrents = Array.from({ length: 40 }, (_, i) => ({
    id: `rec-${i}`, name: `Domiciliado ${i}`, type: 'gasto', amount: 1000 + i, accountId: 'acc-corriente', categoryId: 'cat-ocio',
    freq: 'semanal', day: 1, month: 1, weekday: first.getDay(), startDate: iso(first), active: true,
  }));
  await page.evaluate((recs) => new Promise((resolve) => {
    const open = indexedDB.open('faroDB');
    open.onsuccess = () => {
      const tx = open.result.transaction('recurrents', 'readwrite');
      recs.forEach((r) => tx.objectStore('recurrents').put(r));
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }), recurrents);
  await page.close();

  const start = performance.now();
  const pages = await Promise.all([1, 2, 3].map(() => open(context, errors)));
  for (let i = 0; i < 3; i++) await Promise.all(pages.map((p) => p.reload()));
  [page] = pages;
  const balance = balances['acc-corriente'] - weeks * recurrents.reduce((a, r) => a + r.amount, 0);
  await assertBalances(page, { ...balances, 'acc-corriente': balance });
  t.diagnostic(`1200 cargos con 3 pestañas y 3 recargas: ${Math.round(performance.now() - start)} ms`);

  const posted = (await readTable(page, 'transactions')).filter((x) => x.recurrentId);
  assert.equal(posted.length, weeks * recurrents.length);
  assert.equal(new Set(posted.map((x) => `${x.recurrentId} ${x.date}`)).size, posted.length);
  assert.deepEqual(errors, []);
  await context.close();
});
