// The documents, the manifests and the package have to match the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { collect } from '../src/collect.mjs';
import { shareable } from '../src/page.mjs';
import { Session, at, tempDir } from './fixture.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
const script = path.join(repo, 'scripts', 'yearcompacted.mjs');
const documents = ['README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md', ...fs.readdirSync(path.join(repo, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];

test('version numbers agree', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.equal(JSON.parse(read('.claude-plugin/plugin.json')).version, version);
  assert.equal(spawnSync(process.execPath, [script, '--version'], { encoding: 'utf8' }).stdout.trim(), version);
  assert.ok(read('CHANGELOG.md').includes(`## ${version}`), 'CHANGELOG.md has no entry for this version');
});

test('links between files work', () => {
  for (const doc of documents) {
    for (const [, link] of read(doc).matchAll(/(?:\]\(|src=")(?!https?:|#)([^)#"]+)/g)) {
      assert.ok(fs.existsSync(path.join(repo, path.dirname(doc), link)), `${doc} links to ${link}`);
    }
  }
});

test('--help and the README list the same options', () => {
  const names = (text) => [...new Set(text.match(/(?<![\w-])--[a-z][a-z-]+/g))].sort();
  const help = spawnSync(process.execPath, [script, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  const table = read('README.md').split('\n').filter((l) => l.startsWith('| `-')).map((l) => l.split('|')[1]).join(' ');
  assert.deepEqual(names(table), names(help.stdout.replace(/\(.*?\)/g, '')));
  const accepted = [...read('scripts/yearcompacted.mjs').matchAll(/^ {8}'?([a-z-]+)'?: \{ type:/gm)].map((m) => `--${m[1]}`);
  assert.deepEqual(accepted.sort(), names(help.stdout.replace(/\(.*?\)/g, '')));
});

test('docs/DATA.md names every field of --json', async () => {
  const root = tempDir();
  new Session('a').prompt(at('2026-03-02'), 'hi').tool(at('2026-03-02'), 'Read', {}).write(root);
  const data = shareable(await collect({ root, label: 'x' }));
  const text = read('docs/DATA.md');
  for (const field of [...Object.keys(data), ...Object.keys(data.totals)]) assert.ok(text.includes(`\`${field}\``), `${field} is missing`);
});

test('actions in the workflows are pinned to a commit', () => {
  for (const f of fs.readdirSync(path.join(repo, '.github', 'workflows'))) {
    for (const [, ref] of read(`.github/workflows/${f}`).matchAll(/uses: [^@\s]+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/, f);
  }
});

// npm test says where npm is. Without that, Windows would need a shell to find it.
const npmPath = process.env.npm_execpath;
const noNpm = !npmPath && process.platform === 'win32';

test('the package installs and runs', { skip: noNpm && 'run this with npm test' }, () => {
  const dir = tempDir();
  const home = tempDir();
  new Session('a').prompt(at('2026-03-02'), 'hi').write(path.join(home, '.claude', 'projects'));
  const env = { ...process.env, HOME: home, USERPROFILE: home, npm_config_cache: path.join(home, 'cache'), npm_config_update_notifier: 'false', npm_config_offline: 'true' };
  for (const k of ['CLAUDE_CONFIG_DIR', 'npm_config_dry_run']) delete env[k];
  const npm = (cwd, ...args) => {
    const r = npmPath ? spawnSync(process.execPath, [npmPath, ...args], { cwd, env, encoding: 'utf8' }) : spawnSync('npm', args, { cwd, env, encoding: 'utf8' });
    assert.equal(r.status, 0, `npm ${args[0]}: ${r.error ?? r.stderr}`);
    return r.stdout;
  };
  const [{ filename, files }] = [JSON.parse(npm(repo, 'pack', '--json', '--pack-destination', dir))].map((r) => (Array.isArray(r) ? r[0] : Object.values(r)[0]));
  const extra = files.map((f) => f.path).filter((f) => !/^(?:package\.json|README\.md|LICENSE|\.claude-plugin\/\w+\.json|docs\/\w+\.md|scripts\/yearcompacted\.mjs|skills\/[\w-]+\/SKILL\.md|src\/\w+\.(?:mjs|html))$/.test(f));
  assert.deepEqual(extra, [], 'files that should not be published');

  fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
  npm(dir, 'install', '--no-audit', '--no-fund', `./${path.basename(filename)}`);
  assert.match(npm(dir, 'exec', '--', 'yearcompacted', '--year', '2026', '--no-open'), /1 session, 1 prompt/);
  assert.ok(fs.existsSync(path.join(home, 'yearcompacted', 'yearcompacted-2026.html')));
});
