import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Session, at, tempDir } from './fixture.mjs';
import { until } from './chrome.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const script = path.join(repo, 'scripts', 'yearcompacted.mjs');
const year = new Date().getFullYear() - 1;

function setup() {
  const home = tempDir();
  new Session('a').prompt(at(`${year}-01-05`), 'hi').reply(at(`${year}-01-05`, '12:01:00')).write(path.join(home, '.claude', 'projects'));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.CLAUDE_CONFIG_DIR;
  const start = (node, args) => {
    const r = spawnSync(process.execPath, [...node, script, ...args], { env, cwd: home, encoding: 'utf8' });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const run = (...args) => start([], args);
  // Runs it as if it were another moment.
  const runAt = (moment, ...args) => {
    const clock = path.join(tempDir(), 'clock.cjs');
    const now = new Date(moment).getTime();
    fs.writeFileSync(clock, `const D = Date; globalThis.Date = class extends D {
      constructor(...a) { if (a.length) super(...a); else super(${now}); }
      static now() { return ${now}; }
    };`);
    return start(['--require', clock], args);
  };
  return { home, env, run, runAt, projects: path.join(home, '.claude', 'projects') };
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

test('January covers the year that just ended', () => {
  const { runAt, projects } = setup();
  const r = runAt(`${year + 1}-01-20T12:00:00`, '--no-open');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`^${year}: 1 session`));
  assert.match(r.err, new RegExp(`--year ${year + 1}`));
  assert.match(runAt(`${year + 1}-02-01T12:00:00`, '--no-open').err, new RegExp(`No Claude Code sessions found for ${year + 1}`));

  fs.rmSync(projects, { recursive: true });
  new Session('new').prompt(at(`${year + 1}-01-10`), 'hi').write(projects);
  const empty = runAt(`${year + 1}-01-20T12:00:00`, '--no-open');
  assert.equal(empty.code, 1);
  assert.match(empty.err, new RegExp(`Try --all or --year ${year + 1}\\.`));
});

test('--days counts whole calendar days, today included', () => {
  const { runAt } = setup();
  const prompts = (moment, days) => runAt(moment, '--days', days, '--no-open').code;
  assert.equal(prompts(`${year}-01-05T23:59:00`, '1'), 0);
  assert.equal(prompts(`${year}-01-06T00:01:00`, '1'), 1);
  assert.equal(prompts(`${year}-01-06T23:59:00`, '2'), 0);
});

test('--share makes a page of its own', () => {
  const { home, run, projects } = setup();
  new Session('b', { cwd: '/w/acme-merger' }).prompt(at(`${year}-01-06`), 'hi').write(projects);
  const page = (name) => fs.readFileSync(path.join(home, 'yearcompacted', name), 'utf8');
  assert.match(run('--year', String(year), '--no-open').out, /add --share/);
  assert.doesNotMatch(run('--year', String(year), '--no-open', '--share').out, /add --share/);
  assert.match(page(`yearcompacted-${year}.html`), /acme-merger/);
  assert.doesNotMatch(page(`yearcompacted-${year}-share.html`), /acme-merger/);
});

test('says when older history is gone', () => {
  const { run, projects } = setup();
  assert.doesNotMatch(run('--year', String(year), '--no-open').err, /deletes old transcripts/);
  fs.rmSync(projects, { recursive: true });
  new Session('late').prompt(at(`${year}-06-05`), 'hi').write(projects);
  assert.match(run('--year', String(year), '--no-open').err, new RegExp(`starts on ${year}-06-05[^]*cleanupPeriodDays`));
  const { home, env, run: elsewhere } = setup();
  env.CLAUDE_CONFIG_DIR = path.join(home, 'config');
  new Session('late').prompt(at(`${year}-06-05`), 'hi').write(path.join(home, 'config', 'projects'));
  assert.ok(elsewhere('--year', String(year), '--no-open').err.includes(path.join(home, 'config', 'settings.json')));
});

test('scripted runs alone get a hint', () => {
  const { run, projects } = setup();
  fs.rmSync(projects, { recursive: true });
  new Session('s', { entrypoint: 'sdk-cli' }).prompt(at(`${year}-01-05`), 'hi').write(projects);
  const r = run('--all', '--no-open');
  assert.equal(r.code, 1);
  assert.match(r.err, /Found 1 scripted run .*--include-scripted/);
  assert.equal(run('--all', '--no-open', '--include-scripted').code, 0);
});

const posix = { skip: process.platform === 'win32' || process.getuid?.() === 0 };

test('files and folders without permission get a clear message', posix, () => {
  const { home, run } = setup();
  const page = path.join(home, 'page.html');
  fs.writeFileSync(page, 'old', { mode: 0o444 });
  const readOnly = run('--all', '--no-open', '--out', page);
  assert.deepEqual([readOnly.code, fs.readFileSync(page, 'utf8')], [1, 'old']);
  assert.match(readOnly.err, /Can't write .*EACCES\n/);

  const shut = path.join(home, 'shut');
  fs.mkdirSync(shut, { mode: 0 });
  for (const args of [['--dir', shut], ['--out', path.join(shut, 'x.html')]]) {
    const r = run('--all', '--no-open', ...args);
    assert.equal(r.code, 1);
    assert.match(r.err, /^Can't (?:read|write) .*EACCES/);
    assert.doesNotMatch(r.err, /    at /, 'no stack trace');
  }
});

test('opens the page in the browser', posix, async () => {
  const { home, env, run } = setup();
  const bin = path.join(home, 'bin');
  const opened = path.join(home, 'opened');
  fs.mkdirSync(bin);
  env.PATH = bin;
  const without = run('--all');
  assert.equal(without.code, 0, 'a missing browser is not a failure');
  assert.match(without.err, /No browser could be opened/);
  fs.writeFileSync(path.join(bin, process.platform === 'darwin' ? 'open' : 'xdg-open'), `#!/bin/sh\nprintf '%s' "$1" > '${opened}.tmp' && /bin/mv '${opened}.tmp' '${opened}'\n`, { mode: 0o755 });
  assert.equal(run('--all', '--out', '~/a & b.html').code, 0);
  assert.equal(await until(() => fs.existsSync(opened) && fs.readFileSync(opened, 'utf8'), 'the browser'), path.join(home, 'a & b.html'));
});
