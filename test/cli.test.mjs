import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Session, at, tempDir } from './fixture.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = path.join(repo, 'scripts', 'yearcompacted.mjs');
const year = new Date().getFullYear() - 1;

function setup() {
  const home = tempDir();
  new Session('a').prompt(at(`${year}-01-05`), 'hi').reply(at(`${year}-01-05`, '12:01:00')).write(path.join(home, '.claude', 'projects'));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.CLAUDE_CONFIG_DIR;
  const run = (...args) => {
    const r = spawnSync(process.execPath, [script, ...args], { env, cwd: home, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  return { home, run };
}

test('writes a private page to ~/yearcompacted by default', () => {
  const { home, run } = setup();
  const r = run('--year', String(year), '--no-open');
  assert.equal(r.code, 0, r.err);
  const file = path.join(home, 'yearcompacted', `yearcompacted-${year}.html`);
  assert.ok(r.out.includes(file));
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(home).sort(), ['.claude', 'yearcompacted']);
});

test('--json prints clean JSON and writes nothing', () => {
  const { home, run } = setup();
  const r = run(`--year=${year}`, '--json');
  assert.equal(JSON.parse(r.out).totals.sessions, 1);
  assert.ok(!fs.existsSync(path.join(home, 'yearcompacted')));
});

test('--out makes folders and expands ~', () => {
  const { home, run } = setup();
  assert.equal(run('--all', '--no-open', '--out=~/a/b/page.html').code, 0);
  assert.ok(fs.existsSync(path.join(home, 'a', 'b', 'page.html')));
  const r = run('--all', '--no-open', '--out', home);
  assert.equal(r.code, 1);
  assert.match(r.err, /that is a folder/);
});

test('mistakes are refused with exit code 2', () => {
  const { run } = setup();
  for (const args of [
    ['--yaer', '2025'], ['last', 'month'], ['--year'], ['--year='], ['--year', '26'], ['--year', 'x'], ['--days', '0'],
    ['--days', '1.5'], ['--days='], ['--all', '--year', '2026'], ['--days', '7', '--year', '2026'], ['--out', '--json'], ['--json', '--out', 'x'],
  ]) {
    const r = run(...args);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /--help/);
    assert.equal(r.out, '');
  }
});

test('helpful errors when there is nothing to show', () => {
  const { home, run } = setup();
  const none = run('--year', '2001', '--no-open');
  assert.equal(none.code, 1);
  assert.match(none.err, /--all/);
  const missing = run('--dir', path.join(home, 'nope'));
  assert.equal(missing.code, 1);
  assert.match(missing.err, /No Claude Code history found/);
});

test('version numbers agree', () => {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(repo, f), 'utf8'));
  const { version } = read('package.json');
  assert.equal(read('.claude-plugin/plugin.json').version, version);
  assert.equal(setup().run('--version').out.trim(), version);
});
