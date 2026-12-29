/*
 * Lo que Faro hace distinto en iPhone y iPad, en Chromium con su identificación, su zona segura y su
 * teclado simulados. No sustituye a probarlo en un dispositivo: el motor de Safari es otro.
 * Uso:  npm run build && node --test tests/ios.test.cjs
 */
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const DIST = path.resolve(process.env.FARO_DIST || path.join(__dirname, '..', 'dist'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'; // también el iPad

let server, browser, context, url;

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
afterEach(() => context.close());
after(async () => {
  await browser.close();
  server.close();
});

/** Abre Faro como en iOS. `installed`: desde la pantalla de inicio; en una pestaña no existe Notification. */
async function open({ userAgent = IPHONE, touch = true, installed = false, share, width = 390, height = 844, demo = false } = {}) {
  context = await browser.newContext({ userAgent, hasTouch: touch, viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.addInitScript(({ installed, share }) => {
    Object.defineProperty(navigator, 'standalone', { value: installed });
    // Un iPhone o iPad informa de 5 puntos de contacto; Chromium, de 1.
    if (navigator.maxTouchPoints) Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
    if (!installed) delete window.Notification;
    window.shared = [];
    navigator.canShare = () => true;
    navigator.share = async ({ files }) => {
      if (share) throw new DOMException('', share);
      window.shared.push([files[0].name, files[0].type, await files[0].text()]);
    };
  }, { installed, share });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.locator('.big-balance').waitFor();
  if (demo) {
    await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click();
    await page.getByText('Nuevo iPhone').waitFor();
  }
  return page;
}

const go = async (page, tab) => {
  await page.evaluate((h) => { location.hash = h; }, tab);
  await page.waitForTimeout(150);
};

const install = (page, device = 'iPhone') => page.getByRole('heading', { name: `Instala Faro en tu ${device}` });

test('en iPhone explica cómo instalarla, se puede descartar y sigue en Ajustes', async () => {
  const page = await open();
  await install(page).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Exportar copia' }).count(), 0, 'sin datos no hay nada que exportar');
  await page.getByRole('button', { name: 'Ahora no' }).click();
  await page.reload();
  await page.locator('.big-balance').waitFor();
  assert.equal(await install(page).count(), 0);
  await go(page, '#ajustes');
  await install(page).waitFor();
  await page.getByText('solo funcionan con Faro instalada').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Activar avisos' }).count(), 0, 'no ofrece avisos que no pueden funcionar');
});

test('reconoce el iPad, que se presenta como un Mac', async () => {
  const page = await open({ userAgent: MAC });
  await install(page, 'iPad').waitFor();
});

for (const [name, options] of [['un Mac', { userAgent: MAC, touch: false }], ['la app ya instalada', { installed: true }]]) {
  test(`no propone instalar en ${name}`, async () => {
    const page = await open(options);
    for (const tab of ['#inicio', '#ajustes']) {
      await go(page, tab);
      assert.equal(await page.getByText('Instala Faro en tu').count(), 0);
    }
    if (options.installed) await page.getByRole('button', { name: 'Activar avisos' }).waitFor();
  });
}

test('la copia sale por el menú Compartir, completa y sin descarga', async () => {
  const page = await open({ installed: true, demo: true });
  let downloads = 0;
  page.on('download', () => { downloads++; });
  await go(page, '#ajustes');
  await page.getByRole('button', { name: 'Exportar copia' }).click();
  await page.waitForFunction(() => window.shared.length === 1);
  const [name, type, text] = await page.evaluate(() => window.shared[0]);
  assert.match(name, /^faro-copia-\d{4}-\d\d-\d\d\.json$/);
  assert.equal(type, 'application/json');
  const copy = JSON.parse(text);
  assert.equal(copy.app, 'faro');
  assert.ok(copy.transactions.length > 0);
  await page.waitForTimeout(200);
  assert.equal(downloads, 0);
});

for (const [error, notice] of [['AbortError', 0], ['InvalidStateError', 0], ['NotAllowedError', 1]]) {
  test(`si Compartir termina en ${error}, ${notice ? 'lo dice' : 'no molesta'}`, async () => {
    const page = await open({ installed: true, share: error });
    await go(page, '#ajustes');
    await page.getByRole('button', { name: 'Exportar copia' }).click();
    await page.waitForTimeout(300);
    assert.equal(await page.getByText('No se pudo compartir la copia').count(), notice);
  });
}

test('fuera de iOS la copia se sigue descargando', async () => {
  const page = await open({ userAgent: MAC, touch: false });
  await go(page, '#ajustes');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar copia' }).click()]);
  assert.equal(JSON.parse(fs.readFileSync(await download.path(), 'utf8')).app, 'faro');
});

test('el saldo inicial se puede escribir en negativo', async () => {
  const page = await open();
  await go(page, '#ajustes');
  await page.getByRole('button', { name: 'Añadir cuenta' }).click();
  const balance = page.getByLabel(/^Saldo inicial/);
  assert.equal(await balance.getAttribute('inputmode'), 'text');
  await balance.fill('-1500');
  await page.getByText('Se guardará -$1,500.00').waitFor();
});

/** Simula el teclado: encoge la parte visible, y si iOS desplaza la página, la baja `offsetTop`. */
const keyboard = (page, height, offsetTop = 0) => page.evaluate(([height, offsetTop]) => {
  Object.defineProperty(visualViewport, 'height', { configurable: true, value: height });
  Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: offsetTop });
  visualViewport.dispatchEvent(new Event('resize'));
}, [height, offsetTop]);

for (const [width, height, visible, offsetTop] of [[390, 844, 508, 0], [390, 844, 508, 120], [844, 390, 190, 0], [1024, 768, 400, 0], [820, 1180, 780, 300]]) {
  test(`el teclado no tapa la hoja (${width}×${height}, desplazada ${offsetTop} px)`, async () => {
    const page = await open({ width, height, installed: true });
    await page.locator('.hero').getByRole('button', { name: 'Registrar gasto' }).click();
    const note = page.getByLabel('Nota (opcional)');
    await note.focus();
    await keyboard(page, visible, offsetTop);
    const seen = async (locator) => {
      const box = await locator.boundingBox();
      return [box.y >= offsetTop, box.y + box.height <= offsetTop + visible];
    };
    assert.deepEqual(await seen(page.getByRole('dialog')), [true, true], 'la hoja cabe en lo visible');
    assert.deepEqual(await seen(note), [true, true], 'el campo enfocado se ve');
    if (height > 480) {
      assert.deepEqual(await seen(page.getByRole('button', { name: 'Guardar gasto' })), [true, true], 'el botón de guardar se ve');
    }
    await keyboard(page, height);
    const bottom = await page.getByRole('dialog').evaluate((d) => getComputedStyle(d).bottom);
    assert.equal(bottom, '0px', 'al cerrar el teclado vuelve a su sitio');
  });
}

for (const [width, height, visible] of [[390, 844, 508], [320, 568, 315], [844, 390, 190]]) {
  test(`al pasar de un campo a otro con el teclado abierto, ninguno queda tapado (${width}×${height})`, async () => {
    const page = await open({ width, height, installed: true });
    await page.locator('.hero').getByRole('button', { name: 'Mover' }).click();
    await page.getByRole('dialog').waitFor();
    await keyboard(page, visible);
    const hidden = await page.evaluate(() => {
      const fields = [...document.querySelectorAll('dialog input, dialog select')];
      const out = [];
      for (const el of [...fields, ...fields.toReversed()]) {
        el.focus();
        const r = el.getBoundingClientRect();
        for (const y of [r.top + 2, r.bottom - 2]) {
          if (!el.contains(document.elementFromPoint(r.left + r.width / 2, y))) out.push(el.closest('.field').textContent.slice(0, 12));
        }
      }
      return out;
    });
    assert.deepEqual(hidden, []);
  });
}

for (const [width, height] of [[320, 568], [390, 844]]) {
  test(`la tarjeta de instalar no quita de la vista el saldo, las acciones ni el resumen (${width}×${height})`, async () => {
    const page = await open({ width, height });
    const inView = async (selector) => {
      const [bottom, bar] = await page.evaluate((s) => [
        Math.max(...[...document.querySelectorAll(s)].map((el) => el.getBoundingClientRect().bottom)),
        document.querySelector('.tabbar').getBoundingClientRect().top,
      ], selector);
      assert.ok(bottom <= bar, `${selector} acaba en ${bottom} y la barra empieza en ${bar}`);
    };
    await install(page).waitFor();
    await inView('.hero button');
    await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click();
    await page.getByText('Nuevo iPhone').waitFor();
    await install(page).waitFor();
    await inView('.hero button, .tile:not(.wide) .value');
  });
}

test('los botones de la hoja y las barras respetan la zona segura', async () => {
  const page = await open({ installed: true });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34 } });
  assert.ok((await page.locator('.tab-plan').boundingBox()).y + 56 <= 844 - 34, 'barra inferior');
  await page.locator('.hero').getByRole('button', { name: 'Registrar gasto' }).click();
  const save = page.getByRole('button', { name: 'Guardar gasto' });
  for (const top of [0, 9999]) {
    await page.getByRole('dialog').evaluate((d, y) => { d.scrollTop = y; }, top);
    const box = await save.boundingBox();
    assert.ok(box.y + box.height <= 844 - 34, `el botón acaba en ${box.y + box.height}`);
  }
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1180, height: 820 });
  assert.ok((await page.locator('.tabbar .brand').boundingBox()).y >= 47, 'barra lateral del iPad');
  assert.ok((await page.locator('.hero').boundingBox()).y >= 47, 'contenido del iPad');
});
