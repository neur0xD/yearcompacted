// Rules that must hold for any history, however odd.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { collect } from '../src/collect.mjs';
import { listTranscripts, readLines, resolveRoot } from '../src/files.mjs';
import { renderPage, shareable } from '../src/page.mjs';
import { demoHistory, random } from './demo.mjs';
import { Session, at, tempDir, uuid } from './fixture.mjs';

const RANGE = { from: new Date(2026, 0, 1), to: new Date(2027, 0, 1), label: '2026', home: '/home/sam' };
const sum = (list) => list.reduce((a, b) => a + b, 0);

function checkNumbers(d) {
  assert.equal(sum(d.hours), d.totals.prompts);
  assert.equal(sum(d.weekdays), d.totals.prompts);
  assert.equal(sum(Object.values(d.days)), d.totals.prompts);
  assert.equal(Object.keys(d.days).length, d.totals.activeDays);
  assert.ok(d.streak.length <= d.totals.activeDays);
  for (const [name, n] of [...Object.entries(d.totals), ...Object.entries(d.tokens)]) assert.ok(Number.isFinite(n) && n >= 0, `${name} is ${n}`);
  assert.equal(d.tokens.total, d.tokens.input + d.tokens.output + d.tokens.cacheRead + d.tokens.cacheWrite);
}

test('the numbers add up over a full year', async () => {
  const d = await collect({ root: demoHistory(), ...RANGE });
  checkNumbers(d);
  assert.ok(d.totals.prompts > 500);
  assert.equal(sum(d.projects.map((p) => p.prompts)), d.totals.prompts);
  assert.equal(sum(d.projects.map((p) => p.sessions)), d.totals.sessions);
});

test('forking every session changes nothing', async () => {
  const root = demoHistory();
  const before = await collect({ root, ...RANGE });
  for (const { file, main } of listTranscripts(resolveRoot(root)).files) {
    if (main) fs.copyFileSync(file, path.join(path.dirname(file), `${uuid(file)}.jsonl`));
  }
  const after = await collect({ root, ...RANGE });
  for (const d of [before, after]) {
    delete d.generatedAt;
    delete d.totals.transcriptBytes;
  }
  assert.deepEqual(after, before);
});

test('junk in any field never breaks it', async () => {
  const next = random(11);
  const junk = [null, undefined, 0, -1, 1e999, '', 'x', '\u2028', [], {}, [null], [[]], { type: 'text' }, true, '2026-13-45', '__proto__'];
  const spoil = (value, depth = 0) => {
    if (next() < 0.06) return junk[Math.floor(next() * junk.length)];
    if (Array.isArray(value)) return value.map((v) => spoil(v, depth + 1));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, spoil(v, depth + 1)]));
    return value;
  };
  const root = tempDir();
  for (let n = 0; n < 150; n++) {
    const s = new Session(`junk${n}`);
    const day = `2026-0${1 + (n % 9)}-1${n % 10}`;
    s.prompt(at(day), 'fix the parser').tool(at(day, '12:01:00'), 'Bash', { command: 'npm test' }).tool(at(day, '12:02:00'), 'Edit', { file_path: '/w/a.ts', new_string: 'x' })
      .tool(at(day, '12:02:30'), 'MultiEdit', { file_path: '/w/b.ts', edits: [{ new_string: 'x' }] }, { error: true }).tool(at(day, '12:03:00'), 'mcp__a__b', {})
      .add({ type: 'attachment', timestamp: at(day, '12:04:00'), attachment: { type: 'queued_command', prompt: 'and this', commandMode: 'prompt' } })
      .add({ type: 'system', subtype: 'compact_boundary', timestamp: at(day, '12:05:00') });
    s.records = s.records.map((r) => spoil(r));
    s.records = s.records.filter(Boolean);
    s.write(root);
  }
  const d = await collect({ root, ...RANGE });
  checkNumbers(d);
  assert.ok(d.totals.sessions > 50);
  assert.doesNotMatch(renderPage(d) + renderPage(shareable(d)), /\[object Object\]/);
});

test('readLines keeps long lines, odd separators and split characters whole', async () => {
  const file = path.join(tempDir(), 'x.jsonl');
  // Two-byte characters from an odd offset, so the 1 MB read boundary falls inside one.
  const lines = [`a${'é'.repeat(1_500_000)}`, 'one\u2028line', '', 'last, without a line break'];
  fs.writeFileSync(file, lines.join('\n'));
  const got = [];
  for await (const batch of readLines(file)) got.push(...batch);
  assert.deepEqual(got.map((l) => l.length), lines.map((l) => l.length));
  assert.ok(got.every((l, i) => l === lines[i]));
});

test('a file that cannot be opened is counted as skipped', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const root = tempDir();
  new Session('a').prompt(at('2026-03-02'), 'hi').write(root);
  const locked = new Session('b').prompt(at('2026-03-02'), 'hi').write(root);
  const folder = path.join(root, '-w-locked');
  fs.mkdirSync(folder);
  fs.chmodSync(locked, 0);
  fs.chmodSync(folder, 0);
  const d = await collect({ root, ...RANGE });
  fs.chmodSync(folder, 0o700);
  assert.deepEqual([d.totals.sessions, d.totals.transcriptsSkipped], [1, 2]);
});
