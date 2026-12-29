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

/** Textos con contraste menor de 4,5:1 frente a su fondo. */
const lowContrast = (page) => page.evaluate(() => {
  const rgb = (c) => c.match(/[\d.]+/g).map(Number);
  const lum = ([r, g, b]) => [r, g, b]
    .map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('');
    // La portada tiene fondo degradado (se mide aparte, abajo) y los controles desactivados están exentos.
    if (!/[\p{L}\d]/u.test(text) || !el.checkVisibility() || el.closest('.hero, :disabled, option')) continue;
    let bg = el;
    while (bg && (rgb(getComputedStyle(bg).backgroundColor)[3] ?? 1) < 1) bg = bg.parentElement;
    const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(getComputedStyle(bg ?? document.body).backgroundColor))];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) out.push(`${ratio.toFixed(2)} «${text.slice(0, 30)}»`);
  }
  return out;
});

for (const width of [320, 360, 390, 1280, 1440]) {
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

for (const [width, height] of [[320, 568], [390, 844]]) {
  test(`el saldo, las acciones y el resumen del mes se ven sin desplazarse (${width}×${height})`, async () => {
    const page = await openDemo({ width });
    await page.setViewportSize({ width, height });
    const [seen, bar] = await page.evaluate(() => [
      Math.max(...[...document.querySelectorAll('.hero button, .tile:not(.wide) .value')].map((el) => el.getBoundingClientRect().bottom)),
      document.querySelector('.tabbar').getBoundingClientRect().top,
    ]);
    assert.ok(seen <= bar, `el resumen acaba en ${seen} px y la barra empieza en ${bar} px`);
    for (const el of await page.locator('.hero button').all()) assert.ok((await el.boundingBox()).height >= 44);
  });
}

test('en escritorio el saldo no se parte, sea cual sea el importe', async () => {
  const page = await openDemo({ width: 960 });
  for (const amount of ['0', '1000000', '122000000']) {
    if (amount !== '0') {
      await page.locator('.hero').getByRole('button', { name: 'Ingreso' }).click();
      await page.getByLabel(/^Importe/).fill(amount);
      await page.getByRole('button', { name: 'Nómina', exact: true }).click();
      await page.getByRole('button', { name: 'Guardar ingreso' }).click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    }
    for (const width of [960, 1024, 1100, 1280, 1440]) {
      await page.setViewportSize({ width, height: 780 });
      const lines = await page.locator('.big-balance').evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      assert.equal(lines, 1, `${await page.locator('.big-balance').textContent()} a ${width} px`);
    }
  }
});

test('la última señal del asesor conserva su margen dentro de la tarjeta', async () => {
  const page = await openDemo({ tab: '#asesor' });
  const pads = await page.locator('.card.list > .insight:last-child').evaluateAll((els) => els.map((el) => getComputedStyle(el).paddingBottom));
  assert.ok(pads.length > 0);
  assert.deepEqual([...new Set(pads)], ['16px']);
});

for (const colorScheme of ['light', 'dark']) {
  test(`el texto alcanza un contraste de 4,5:1 (${colorScheme})`, async () => {
    const page = await openDemo({ colorScheme });
    for (const tab of TABS) {
      await go(page, tab);
      const low = await lowContrast(page);
      assert.deepEqual(low, [], `pantalla ${tab || '#inicio'}`);
    }
  });
}

for (const width of [390, 1440]) {
  test(`la portada alcanza 4,5:1 sobre su degradado real (${width} px)`, async () => {
    const page = await openDemo({ width });
    const texts = await page.evaluate(() => [...document.querySelectorAll('.hero p, .hero button')].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const { x, y, width: w, height: h } = range.getBoundingClientRect();
      return { x, y, w, h, color: getComputedStyle(el).color, text: el.textContent };
    }));
    assert.equal(texts.length, 7);
    // Se fotografía el fondo sin el texto y se compara con su píxel menos favorable.
    await page.addStyleTag({ content: '.hero * { color: transparent !important; }' });
    const png = (await page.screenshot()).toString('base64');
    const low = await page.evaluate(async ([src, items]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${src}`;
      await img.decode();
      const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
      ctx.drawImage(img, 0, 0);
      const lum = (c) => [0, 1, 2].map((i) => c[i] / 255)
        .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      return items.map(({ x, y, w, h, color, text }) => {
        const ink = lum(color.match(/[\d.]+/g).map(Number));
        const { data } = ctx.getImageData(x, y, w, h);
        let worst = 21;
        for (let i = 0; i < data.length; i += 4) {
          const bg = lum(data.subarray(i, i + 3));
          worst = Math.min(worst, (Math.max(ink, bg) + 0.05) / (Math.min(ink, bg) + 0.05));
        }
        return [text, worst];
      }).filter(([, ratio]) => ratio < 4.5);
    }, [png, texts]);
    assert.deepEqual(low, []);
  });
}

for (const colorScheme of ['light', 'dark']) {
  test(`el vidrio de las barras conserva el contraste y se puede desactivar (${colorScheme})`, async () => {
    const page = await openDemo({ width: 390, colorScheme });
    const bars = () => page.evaluate(() => ['.topbar', '.tabbar'].map((sel) => {
      const bar = document.querySelector(sel);
      const cs = getComputedStyle(bar);
      const rgb = (c) => c.match(/[\d.]+/g).map(Number);
      const lum = (c) => c.slice(0, 3).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const [r, g, b, alpha = 1] = rgb(cs.backgroundColor);
      // Lo peor que puede pasar por debajo: negro o blanco puros.
      const ratios = [...bar.querySelectorAll('.tab, .brand')].filter((el) => el.checkVisibility()).flatMap((el) => [0, 255].map((under) => {
        const [x, y] = [lum(rgb(getComputedStyle(el).color)), lum([r, g, b].map((v) => v * alpha + under * (1 - alpha)))];
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      }));
      return { alpha, blur: cs.backdropFilter !== 'none', worst: Math.min(...ratios) };
    }));
    for (const { alpha, blur, worst } of await bars()) {
      assert.ok(blur && alpha < 1);
      assert.ok(worst >= 4.5, `contraste ${worst.toFixed(2)}`);
    }
    const cdp = await context.newCDPSession(page);
    for (const feature of [{ name: 'prefers-reduced-transparency', value: 'reduce' }, { name: 'prefers-contrast', value: 'more' }]) {
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: colorScheme }, feature] });
      for (const { alpha, blur } of await bars()) assert.ok(!blur && alpha === 1, `${feature.name}: fondo opaco`);
    }
  });
}

test('la portada pone primero «Registrar gasto» y se maneja con teclado', async () => {
  const page = await openDemo({ width: 390 });
  assert.deepEqual(await page.locator('.hero button').allTextContents(), ['Registrar gasto', 'Ingreso', 'Mover', 'Invertir']);
  const main = page.getByRole('button', { name: 'Registrar gasto' });
  await main.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  assert.ok(await main.evaluate((el) => el === document.activeElement && getComputedStyle(el).outlineStyle === 'solid'), 'foco visible');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Nuevo movimiento' });
  assert.equal(await dialog.getByRole('button', { name: 'Gasto', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.ok(await main.evaluate((el) => el === document.activeElement), 'el foco vuelve al botón');
});

for (const [colorScheme, width] of [['light', 320], ['dark', 390], ['light', 1440]]) {
  test(`el botón de tema alterna, se recuerda y no destella al abrir (sistema ${colorScheme}, ${width} px)`, async () => {
    const other = colorScheme === 'light' ? 'dark' : 'light';
    const page = await openDemo({ width, colorScheme });
    const button = (to) => page.getByRole('button', { name: `Cambiar a tema ${to === 'dark' ? 'oscuro' : 'claro'}` });
    const look = () => page.evaluate(() => [
      document.documentElement.dataset.theme, getComputedStyle(document.documentElement).colorScheme,
      getComputedStyle(document.body).backgroundColor, ...[...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content),
    ]);
    const LOOK = {
      light: ['light', 'light', 'rgb(241, 245, 250)', '#f1f5fa', '#f1f5fa'],
      dark: ['dark', 'dark', 'rgb(10, 16, 24)', '#0a1018', '#0a1018'],
    };
    assert.deepEqual(await look(), LOOK[colorScheme], 'por omisión sigue al sistema');
    const box = await button(other).boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44);

    await button(other).focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await look(), LOOK[other]);
    assert.ok(await button(colorScheme).evaluate((el) => el === document.activeElement), 'conserva el foco');

    // Al reabrir, el tema ya está puesto antes de que cargue la app.
    await page.route('**/*.js', (route) => route.abort());
    await page.reload();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), other);
    await page.unroute('**/*.js');
    await page.reload();
    await button(colorScheme).waitFor();
    assert.deepEqual(await look(), LOOK[other], 'recuerda la elección');

    // Volver al tema del sistema es volver a seguirlo.
    await button(colorScheme).click();
    assert.deepEqual(await look(), LOOK[colorScheme]);
    await page.emulateMedia({ colorScheme: other });
    await button(colorScheme).waitFor();
    assert.deepEqual(await look(), LOOK[other]);
  });
}

test('el tema elegido con el botón alcanza 4,5:1 aunque el sistema use el otro', async () => {
  const page = await openDemo({ colorScheme: 'light' });
  await page.getByRole('button', { name: 'Cambiar a tema oscuro' }).click();
  for (const tab of TABS) {
    await go(page, tab);
    assert.deepEqual(await lowContrast(page), [], `pantalla ${tab || '#inicio'}`);
  }
});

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
