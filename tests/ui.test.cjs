/*
 * Pruebas de la interfaz de Faro en Chromium real, con los datos de ejemplo de la app.
 * Uso:  npm run build && node --test tests/ui.test.cjs   (requiere Playwright con Chromium)
 */
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const DIST = path.resolve(process.env.FARO_DIST || path.join(__dirname, '..', 'dist'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const TABS = ['', '#actividad', '#plan', '#invertir', '#asesor', '#ajustes'];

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

/** Abre Faro con los datos de ejemplo en la pantalla indicada. */
async function openDemo({ width = 360, colorScheme = 'light', tab = '' } = {}) {
  context = await browser.newContext({ viewport: { width, height: 780 }, colorScheme, serviceWorkers: 'block', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(url);
  await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click();
  await page.getByText('Próximos cargos').waitFor();
  await page.getByText('Nuevo iPhone').waitFor();
  if (tab) await go(page, tab);
  return page;
}

async function go(page, tab) {
  await page.evaluate((h) => { location.hash = h; }, tab);
  await page.waitForTimeout(150);
}

for (const width of [320, 360, 1280]) {
  test(`ninguna pantalla se desborda a lo ancho (${width} px)`, async () => {
    const page = await openDemo({ width });
    for (const tab of TABS) {
      await go(page, tab);
      const bad = await page.evaluate(() => {
        const out = [...document.querySelectorAll('main *')].filter((el) =>
          !el.closest('.scroll') && el.getBoundingClientRect().right > innerWidth + 1);
        return [document.documentElement.scrollWidth - innerWidth, out.slice(0, 3).map((e) => e.outerHTML.slice(0, 80))];
      });
      assert.deepEqual(bad, [0, []], `pantalla ${tab || '#inicio'}`);
    }
  });
}

test('los importes de nueve cifras caben a 320 px', async () => {
  const page = await openDemo({ width: 320 });
  await page.getByRole('button', { name: 'Ingreso', exact: true }).click();
  await page.getByLabel(/^Importe/).fill('123456789.01');
  await page.getByRole('button', { name: 'Nómina', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar ingreso' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  for (const tab of TABS) {
    await go(page, tab);
    const extra = await page.evaluate(() => Math.max(...[...document.querySelectorAll('main *')]
      .filter((el) => !el.closest('.scroll')).map((el) => el.getBoundingClientRect().right)) - innerWidth);
    assert.ok(extra <= 0, `pantalla ${tab || '#inicio'}: sobran ${extra} px`);
  }
});

for (const colorScheme of ['light', 'dark']) {
  test(`el texto alcanza un contraste de 4,5:1 (${colorScheme})`, async () => {
    const page = await openDemo({ colorScheme });
    for (const tab of TABS) {
      await go(page, tab);
      const low = await page.evaluate(() => {
        const rgb = (c) => c.match(/[\d.]+/g).map(Number);
        const lum = ([r, g, b]) => [r, g, b]
          .map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
          .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
        const out = [];
        for (const el of document.querySelectorAll('body *')) {
          const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('');
          // La portada tiene fondo degradado y los controles desactivados están exentos.
          if (!/[\p{L}\d]/u.test(text) || !el.checkVisibility() || el.closest('.hero, :disabled, option')) continue;
          let bg = el;
          while (bg && (rgb(getComputedStyle(bg).backgroundColor)[3] ?? 1) < 1) bg = bg.parentElement;
          const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(getComputedStyle(bg ?? document.body).backgroundColor))];
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (ratio < 4.5) out.push(`${ratio.toFixed(2)} «${text.slice(0, 30)}»`);
        }
        return out;
      });
      assert.deepEqual(low, [], `pantalla ${tab || '#inicio'}`);
    }
  });
}

test('los diálogos son modales, retienen el foco, cierran con Escape y lo devuelven', async () => {
  const page = await openDemo({ tab: '#actividad' });
  const opener = page.getByRole('button', { name: 'Nuevo movimiento' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' });
  assert.equal(await dialog.getAttribute('aria-modal'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.inputMode), 'decimal', 'el foco empieza en el importe');
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    // <body> representa la barra del navegador; lo que no puede pasar es llegar al fondo.
    assert.ok(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('dialog')));
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.ok(await opener.evaluate((el) => el === document.activeElement), 'el foco vuelve al botón');
});

test('Escape cierra solo el diálogo de encima', async () => {
  const page = await openDemo({ tab: '#actividad' });
  await page.getByRole('button', { name: /^Domiciliados/ }).click();
  await page.getByRole('button', { name: 'Editar Netflix' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Editar domiciliado' }).waitFor({ state: 'detached' });
  assert.ok(await page.getByRole('dialog', { name: 'Pagos domiciliados' }).isVisible());
});

test('registrar un gasto: avisa de cómo se lee el importe y un doble envío no lo duplica', async () => {
  const page = await openDemo({ tab: '#actividad' });
  await page.getByRole('button', { name: 'Nuevo movimiento' }).click();
  const amount = page.getByLabel(/^Importe/);
  await amount.fill('1,50.00');
  await page.getByText('No se entiende este importe').waitFor();
  await amount.fill('1500.50');
  await page.getByText('Se guardará $1,500.50').waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Cuenta' }).inputValue(), 'acc-corriente');
  await page.getByRole('button', { name: 'Ocio', exact: true }).click();
  await page.getByLabel('Nota (opcional)').fill('Prueba única');
  await page.getByRole('button', { name: 'Guardar gasto' }).evaluate((b) => { b.click(); b.click(); });
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.getByRole('searchbox').fill('unica');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.tx-row').count(), 1);
});

test('los importes se leen en formato mexicano y el campo se relee igual', async () => {
  const page = await openDemo({ tab: '#actividad' });
  await page.getByRole('button', { name: 'Nuevo movimiento' }).click();
  const amount = page.getByLabel(/^Importe/);
  const read = {
    '1,500': '$1,500.00', '1,500.00': '$1,500.00', '$ 1,234,567.89': '$1,234,567.89', '1500': '$1,500.00', '1500.5': '$1,500.50',
    '12,50': '$12.50', '1500,50': '$1,500.50', '0,500': '$0.50', '1.500,50': '$1,500.50', '1.5': '$1.50', '.75': '$0.75',
  };
  for (const [text, shown] of Object.entries(read)) {
    await amount.fill(text);
    assert.equal(await page.locator('.echo').textContent(), `Se guardará ${shown}`, `«${text}»`);
  }
  for (const text of ['1,50.00', '12,345,67', '1.500.000', 'abc', '1e5', ',']) {
    await amount.fill(text);
    assert.match(await page.locator('.echo').textContent(), /^No se entiende/, `«${text}»`);
  }
  await page.keyboard.press('Escape');

  await go(page, '#plan');
  const input = page.locator('.plan-row', { hasText: 'Vivienda' }).locator('input');
  for (const text of ['9,000', '12,50']) {
    await input.fill(text);
    await input.blur();
    await page.waitForFunction((t) => document.activeElement.tagName === 'BODY' && [...document.querySelectorAll('.toast')].some((e) => e.textContent.includes(t)), text === '9,000' ? '$9,000.00' : '$12.50');
    assert.equal(await input.inputValue(), text === '9,000' ? '9,000.00' : '12.50');
  }
});

test('dos movimientos eliminados seguidos se pueden recuperar', async () => {
  const page = await openDemo({ tab: '#actividad' });
  const rows = page.locator('.tx-row');
  const count = await rows.count();
  for (const left of [count - 1, count - 2]) {
    await rows.first().click();
    await page.getByRole('button', { name: 'Eliminar' }).click();
    await page.waitForFunction((n) => document.querySelectorAll('.tx-row').length === n, left);
  }
  await page.getByRole('button', { name: 'Deshacer' }).first().click();
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await page.waitForFunction((n) => document.querySelectorAll('.tx-row').length === n, count);
});

test('un presupuesto mal escrito no borra el que ya había', async () => {
  const page = await openDemo({ tab: '#plan' });
  const input = page.locator('.plan-row', { hasText: 'Vivienda' }).locator('input');
  await input.fill('9,00.00');
  await input.blur();
  await page.waitForTimeout(200);
  await page.reload();
  await input.waitFor();
  assert.equal(await input.inputValue(), '8,000.00');
});

test('la barra de ahorro no se pinta como exceso al alcanzar la meta', async () => {
  const page = await openDemo({ tab: '#plan' });
  const input = page.locator('.card', { hasText: 'Ahorro e inversión' }).locator('.budget-input').first();
  await input.fill('0,01');
  await input.blur();
  // El día 1 del mes los datos de ejemplo aún no tienen ahorro: se registra una aportación.
  await page.getByRole('button', { name: 'Nuevo movimiento' }).click();
  await page.getByRole('button', { name: 'Invertir', exact: true }).last().click();
  await page.getByLabel(/^Importe/).fill('1');
  await page.getByLabel('Activo').selectOption('asset-fondo');
  await page.getByRole('button', { name: 'Guardar aportación' }).click();
  await page.locator('.progress i.done').first().waitFor();
});

test('«atrás» vuelve a la pantalla anterior', async () => {
  const page = await openDemo();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByText('Presupuesto por categoría').waitFor();
  await page.getByRole('button', { name: 'Nuevo movimiento' }).click();
  await page.goBack();
  await page.getByText('Próximos cargos').waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0, 'el formulario no queda abierto encima');
});
