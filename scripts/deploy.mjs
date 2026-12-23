/**
 * Prepara una publicación de Faro como PR a gh-pages. Nunca escribe en gh-pages.
 *
 * Uso:  npm run deploy             publica origin/develop
 *       npm run deploy -- <SHA>    publica un commit anterior de develop
 *
 * Compila el commit en una carpeta temporal limpia, así que los cambios locales
 * sin integrar no pueden acabar publicados, y sube el resultado a una rama nueva
 * que parte de gh-pages: el historial publicado se conserva y se puede revertir.
 */
import { execFileSync, execSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_URL = 'https://github.com/pipoguardians-commits/faro';
// Además de dist/, la rama publicada lleva lo que la CI necesita para probarla.
const CI_FILES = ['.github/workflows/pruebas.yml', 'tests/offline.test.cjs'];

const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

git(root, 'fetch', '--quiet', 'origin',
  '+refs/heads/develop:refs/remotes/origin/develop',
  '+refs/heads/gh-pages:refs/remotes/origin/gh-pages');

let commit;
try {
  commit = git(root, 'rev-parse', '--verify', `${process.argv[2] ?? 'origin/develop'}^{commit}`);
  git(root, 'merge-base', '--is-ancestor', commit, 'origin/develop');
} catch {
  fail('Solo se publican commits que ya estén integrados en develop.');
}

const temp = mkdtempSync(join(tmpdir(), 'faro-deploy-'));
const source = join(temp, 'fuente');
const site = join(temp, 'sitio');
try {
  git(root, 'worktree', 'add', '--quiet', '--detach', source, commit);
  execSync('npm ci --no-audit --no-fund && npm run build', { cwd: source, stdio: 'inherit' });
  const missing = ['dist/index.html', ...CI_FILES].filter((f) => !existsSync(join(source, f)));
  if (missing.length) throw new Error(`Faltan archivos en ${commit}: ${missing.join(', ')}`);
  const { version } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));

  git(root, 'worktree', 'add', '--quiet', '--detach', site, 'origin/gh-pages');
  git(site, 'rm', '-r', '--quiet', '.');
  cpSync(join(source, 'dist'), site, { recursive: true });
  for (const file of CI_FILES) cpSync(join(source, file), join(site, file));
  writeFileSync(join(site, '.nojekyll'), ''); // GitHub Pages: servir tal cual, sin Jekyll
  // Qué commit está publicado; la CI lo recompila y compara.
  writeFileSync(join(site, 'version.json'), `${JSON.stringify({ version, commit }, null, 2)}\n`);

  git(site, '-c', 'core.autocrlf=false', 'add', '--all');
  if (!git(site, 'status', '--porcelain')) {
    console.log('\nNada que publicar: gh-pages ya tiene esta versión.');
  } else {
    const branch = `publicar/v${version}-${commit.slice(0, 7)}`;
    git(site, '-c', 'user.name=Faro Deploy', '-c', 'user.email=faro-deploy@users.noreply.github.com',
      'commit', '--quiet', '-m', `Faro v${version} (${commit.slice(0, 7)})`);
    git(site, 'push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`);
    console.log(`\n✔ Rama ${branch} lista. Todavía no se ha publicado nada.`);
    console.log(`  Abre el PR a gh-pages:  ${REPO_URL}/compare/gh-pages...${branch}?expand=1`);
    console.log('  Se publica al integrarlo, con la CI en verde.');
  }
} catch (error) {
  console.error(`\n✖ No se preparó la publicación. gh-pages no ha cambiado.\n  ${error.message}`);
  process.exitCode = 1;
} finally {
  for (const dir of [site, source]) {
    if (existsSync(dir)) git(root, 'worktree', 'remove', '--force', dir);
  }
  rmSync(temp, { recursive: true, force: true });
}
