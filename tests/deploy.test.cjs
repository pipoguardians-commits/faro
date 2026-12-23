/*
 * Pruebas de scripts/deploy.mjs contra un repositorio remoto local y desechable.
 * Uso:  node --test tests/deploy.test.cjs
 */
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'deploy.mjs');
let temp, remote, work, published;

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=Prueba', '-c', 'user.email=prueba@example.invalid', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function write(file, content) {
  fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  fs.writeFileSync(path.join(work, file), content);
}

function commit(message) {
  git(work, 'add', '--all');
  git(work, 'commit', '--quiet', '-m', message);
  return git(work, 'rev-parse', 'HEAD');
}

const deploy = (...args) =>
  spawnSync(process.execPath, [path.join(work, 'scripts', 'deploy.mjs'), ...args], { cwd: work, encoding: 'utf8' });
const branches = () => git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n');

beforeEach(() => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'faro-deploy-test-'));
  remote = path.join(temp, 'remoto.git');
  work = path.join(temp, 'trabajo');
  git(temp, 'init', '--quiet', '--bare', remote);
  git(temp, 'init', '--quiet', '-b', 'gh-pages', work);
  git(work, 'remote', 'add', 'origin', remote);
  write('index.html', 'versión publicada');
  write('assets/viejo.js', 'viejo');
  published = commit('Publicado');
  git(work, 'push', '--quiet', 'origin', 'gh-pages');

  // Proyecto mínimo sin dependencias: su "compilación" copia app.txt a dist/.
  git(work, 'checkout', '--quiet', '-b', 'develop');
  git(work, 'rm', '-r', '--quiet', '.');
  const pkg = { name: 'faro', version: '9.9.9' };
  write('package.json', JSON.stringify({ ...pkg, scripts: { build: 'node build.cjs' } }));
  write('package-lock.json', JSON.stringify({ ...pkg, lockfileVersion: 3, packages: { '': pkg } }));
  write('build.cjs', "const fs=require('fs');fs.mkdirSync('dist');fs.copyFileSync('app.txt','dist/index.html');");
  write('app.txt', 'versión nueva');
  write('.github/workflows/pruebas.yml', 'name: Pruebas');
  write('tests/offline.test.cjs', '');
  write('scripts/deploy.mjs', fs.readFileSync(SCRIPT));
  commit('Fuente');
  git(work, 'push', '--quiet', 'origin', 'develop');
});

afterEach(() => fs.rmSync(temp, { recursive: true, force: true }));

test('sube una rama nueva sobre gh-pages y no toca gh-pages', () => {
  const source = git(work, 'rev-parse', 'HEAD');
  write('app.txt', 'cambio local sin integrar');
  const result = deploy();
  assert.equal(result.status, 0, result.stderr);

  const branch = `publicar/v9.9.9-${source.slice(0, 7)}`;
  assert.deepEqual(branches(), ['develop', 'gh-pages', branch]);
  assert.equal(git(remote, 'rev-parse', 'gh-pages'), published, 'gh-pages cambió');
  assert.equal(git(remote, 'rev-parse', `${branch}^`), published, 'la rama no parte de gh-pages');
  assert.deepEqual(git(remote, 'ls-tree', '-r', '--name-only', branch).split('\n').sort(), [
    '.github/workflows/pruebas.yml', '.nojekyll', 'index.html', 'tests/offline.test.cjs', 'version.json',
  ]);
  assert.equal(git(remote, 'show', `${branch}:index.html`), 'versión nueva', 'publicó cambios locales');
  assert.deepEqual(JSON.parse(git(remote, 'show', `${branch}:version.json`)), { version: '9.9.9', commit: source });
  assert.equal(git(work, 'worktree', 'list').split('\n').length, 1, 'quedaron carpetas temporales');
});

test('rechaza un commit que no está en develop', () => {
  write('app.txt', 'sin revisar');
  const result = deploy(commit('Sin integrar'));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /integrados en develop/);
  assert.deepEqual(branches(), ['develop', 'gh-pages']);
});

test('si la compilación falla no sube nada', () => {
  write('build.cjs', 'process.exit(1)');
  commit('Compilación rota');
  git(work, 'push', '--quiet', 'origin', 'develop');
  assert.equal(deploy().status, 1);
  assert.deepEqual(branches(), ['develop', 'gh-pages']);
});
