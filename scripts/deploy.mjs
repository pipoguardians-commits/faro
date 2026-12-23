/**
 * Publica dist/ en la rama gh-pages del repo de GitHub.
 * Uso: npm run deploy  (compila y publica; la PWA instalada se actualiza sola)
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const stage = join(root, '.deploy');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const REPO = 'https://github.com/pipoguardians-commits/faro.git';
const URL = 'https://pipoguardians-commits.github.io/faro/';

if (!existsSync(join(dist, 'index.html'))) {
  console.error('No existe dist/index.html — ejecuta primero: npm run build');
  process.exit(1);
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(dist, stage, { recursive: true });
writeFileSync(join(stage, '.nojekyll'), ''); // GitHub Pages: servir tal cual, sin Jekyll

const run = (cmd) => execSync(cmd, { cwd: stage, stdio: 'inherit' });
run('git init -b gh-pages');
run('git add -A');
run(`git -c user.name="Faro Deploy" -c user.email="faro-deploy@users.noreply.github.com" commit -m "Faro v${pkg.version} (${new Date().toISOString().slice(0, 16)})" -m "Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"`);
run(`git push --force "${REPO}" gh-pages:gh-pages`);
rmSync(stage, { recursive: true, force: true });

console.log(`\n✅ Faro v${pkg.version} publicado. En 1-2 minutos estará en:\n   ${URL}\nLa app instalada en el celular se actualiza sola al abrirla (sin APK).`);
