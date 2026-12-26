import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { collect } from '../src/collect.mjs';
import { Session, at, tempDir, uuid } from './fixture.mjs';

const YEAR = { from: new Date(2026, 0, 1), to: new Date(2027, 0, 1), label: '2026' };
const run = (root, options = {}) => collect({ root, ...YEAR, home: '/Users/jane', ...options });

test('counts one session', async () => {
  const root = tempDir();
  new Session('a')
    .prompt(at('2026-03-02', '10:00:00'), 'hello there')
    .tool(at('2026-03-02', '10:01:00'), 'Write', { file_path: '/w/demo/a.ts', content: 'one\ntwo\n' })
    .prompt(at('2026-03-02', '10:03:00'), 'more')
    .prompt(at('2026-03-02', '11:00:00'), 'after a break')
    .write(root);
  const d = await run(root);
  assert.equal(d.totals.sessions, 1);
  assert.equal(d.totals.prompts, 3);
  assert.equal(d.totals.toolCalls, 1);
  assert.equal(d.totals.linesWritten, 2);
  assert.equal(d.totals.activeMs, 3 * 60_000, 'the 57 minute break does not count');
  assert.equal(d.tokens.total, 1160);
  assert.equal(d.peakHour, 10);
  assert.deepEqual(d.languages, [{ ext: '.ts', count: 2 }]);
  assert.equal(d.projects[0].name, 'demo');
});

test('history copied into a fork counts once, and the original keeps it', async () => {
  for (const [a, b] of [['one', 'two'], ['two', 'one']]) {
    const root = tempDir();
    const original = new Session(a)
      .prompt(at('2026-03-02', '10:00:00'), 'start')
      .tool(at('2026-03-02', '10:02:00'), 'Bash', { command: 'false' }, { error: true })
      .add({ type: 'system', subtype: 'compact_boundary', timestamp: at('2026-03-02', '10:03:00') })
      .prompt(at('2026-03-02', '10:04:00'), 'go on');
    const fork = original.fork(b).prompt(at('2026-03-02', '10:05:00'), 'try another way');
    fork.write(root); // written first, so file dates point the wrong way
    original.write(root);
    const d = await run(root);
    assert.equal(d.totals.sessions, 2);
    assert.equal(d.totals.prompts, 3);
    assert.equal(d.totals.activeMs, 4 * 60_000);
    assert.equal(d.totals.toolErrors, 1);
    assert.equal(d.totals.compactions, 1);
    assert.equal(d.longestSession.prompts, 2);
    assert.equal(d.tokens.total, 1160);
  }
});

test('usage is counted once for a response split over several records', async () => {
  const root = tempDir();
  const usage = (output_tokens) => ({ input_tokens: 1, output_tokens });
  new Session('a')
    .prompt(at('2026-03-02'), 'hi')
    .reply(at('2026-03-02', '12:00:01'), [{ type: 'thinking' }], { id: 'm1', usage: usage(5) })
    .reply(at('2026-03-02', '12:00:02'), [{ type: 'text', text: 'x' }], { id: 'm1', usage: usage(50) })
    .write(root);
  const d = await run(root);
  assert.equal(d.totals.assistantMessages, 1);
  assert.equal(d.totals.thinkingBlocks, 1);
  assert.equal(d.tokens.total, 51);
});

test('only typed prompts count', async () => {
  const root = tempDir();
  const ts = at('2026-03-02');
  new Session('a')
    .prompt(ts, 'typed')
    .prompt(ts, '<div> is not centered', { turnOrigin: 'human' })
    .prompt(ts, [{ type: 'image' }], { turnOrigin: 'human' })
    .prompt(ts, '<command-name>/model</command-name><command-args>opus</command-args>')
    .add({ type: 'attachment', timestamp: ts, attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'typed while busy' } })
    // none of these
    .add({ type: 'attachment', timestamp: ts, attachment: { type: 'queued_command', commandMode: 'task-notification', prompt: 'x' } })
    .add({ type: 'attachment', timestamp: ts, attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'peer' }, prompt: 'x' } })
    .prompt(ts, 'summary', { isCompactSummary: true })
    .prompt(ts, 'meta', { isMeta: true })
    .prompt(ts, 'synthetic', { turnOrigin: 'host_synthetic' })
    .prompt(ts, 'from another session', { origin: { kind: 'peer' } })
    .prompt(ts, '<system-reminder>be careful</system-reminder>')
    .prompt(ts, '<bash-input>ls</bash-input>', { turnOrigin: 'human' })
    .prompt(ts, '<local-command-stdout>ok</local-command-stdout>')
    .prompt(ts, '[Request interrupted by user]')
    .write(root);
  const d = await run(root);
  assert.equal(d.totals.prompts, 5);
  assert.equal(d.totals.interrupts, 1);
  assert.deepEqual(d.slash, [{ name: '/model', count: 1 }]);
});

test('scripted runs are kept apart unless asked for', async () => {
  const root = tempDir();
  new Session('a').prompt(at('2026-03-02', '15:00:00'), 'mine').write(root);
  for (const day of ['03', '04', '05']) {
    new Session(day, { entrypoint: 'sdk-cli' }).prompt(at(`2026-03-${day}`, '03:00:00'), 'nightly job').reply(at(`2026-03-${day}`, '03:01:00')).write(root);
  }
  const d = await run(root);
  assert.deepEqual([d.totals.sessions, d.totals.scriptedRuns, d.totals.prompts, d.streak.length, d.peakHour], [1, 3, 1, 1, 15]);
  assert.equal(d.tokens.total, 3 * 1160, 'their tokens still count');
  const all = await run(root, { includeScripted: true });
  assert.deepEqual([all.totals.sessions, all.totals.scriptedRuns, all.totals.prompts], [4, 0, 4]);
});

test('typed and scripted prompts in one session', async () => {
  const root = tempDir();
  const nightly = { entrypoint: 'sdk-cli' };
  new Session('a').prompt(at('2026-03-02', '15:00:00'), 'mine').prompt(at('2026-03-03', '03:00:00'), 'cron', nightly).write(root);
  new Session('b').prompt(at('2026-03-04', '03:00:00'), 'cron', nightly).prompt(at('2026-03-04', '15:00:00'), 'mine too').write(root);
  const d = await run(root);
  assert.deepEqual([d.totals.sessions, d.totals.scriptedRuns, d.totals.prompts, d.latestNight], [2, 0, 2, null]);
});

test('scripted runs: no subagents, but their history counts as history', async () => {
  const root = tempDir();
  new Session('a', { entrypoint: 'sdk-cli' }).prompt(at('2026-01-02'), 'cron').tool(at('2026-01-02'), 'Agent', {}).write(root);
  new Session('b').prompt(at('2026-04-01'), 'typed').write(root);
  const d = await run(root);
  assert.deepEqual([d.totals.scriptedRuns, d.totals.subagents, d.range.partial], [1, 0, false]);
});

test('a file still counts as edited when only one of two edits fails', async () => {
  const root = tempDir();
  const ts = at('2026-03-02');
  const edit = (id) => ({ type: 'tool_use', id, name: 'Edit', input: { file_path: '/w/a.ts', new_string: 'x' } });
  new Session('a').prompt(ts, 'hi').reply(ts, [edit('t1'), edit('t2')])
    .prompt(ts, [{ type: 'tool_result', tool_use_id: 't1', is_error: true }, { type: 'tool_result', tool_use_id: 't2' }])
    .write(root);
  const d = await run(root);
  assert.deepEqual([d.totals.filesEdited, d.totals.linesWritten], [1, 1]);
});

test('subagent transcripts add work, not sessions', async () => {
  const root = tempDir();
  const main = new Session('a').prompt(at('2026-03-02'), 'hi').reply(at('2026-03-02', '12:01:00'));
  main.write(root);
  new Session('b').prompt(at('2026-03-02'), 'do this').reply(at('2026-03-02', '12:02:00')).write(root, { file: `${main.id}/subagents/agent-1.jsonl` });
  new Session('c').prompt(at('2026-03-02'), 'and this').reply(at('2026-03-02', '12:02:00')).write(root, { file: 'agent-2.jsonl' });
  const d = await run(root);
  assert.deepEqual([d.totals.sessions, d.totals.subagents, d.totals.prompts, d.totals.assistantMessages], [1, 2, 1, 3]);
  assert.equal(d.totals.activeMs, 60_000);
  assert.equal(d.totals.agentMs, 4 * 60_000);
});

test('a response copied to another session under new record ids counts once', async () => {
  const root = tempDir();
  for (const id of ['a', 'b']) {
    new Session(id).prompt(at('2026-03-02'), 'hi').reply(at('2026-03-02', '12:01:00'), [{ type: 'tool_use', id: 't', name: 'Read', input: {} }], { id: 'msg_same' }).write(root);
  }
  const d = await run(root);
  assert.deepEqual([d.totals.assistantMessages, d.totals.toolCalls, d.tokens.output], [1, 1, 100]);
});

test('failed commits and edits are taken back', async () => {
  const root = tempDir();
  const ts = at('2026-03-02');
  new Session('a')
    .prompt(ts, 'hi')
    .tool(ts, 'Bash', { command: 'git commit -m a' })
    .tool(ts, 'Bash', { command: 'git commit -m b' }, { error: true })
    .tool(ts, 'Edit', { file_path: '/w/a.ts', new_string: 'x\ny' }, { error: true })
    .tool(ts, 'PowerShell', { command: 'git -C C:\\w commit -m c' })
    .write(root);
  const d = await run(root);
  assert.equal(d.totals.commits, 2);
  assert.equal(d.totals.linesWritten, 0);
  assert.equal(d.totals.filesEdited, 0);
  assert.deepEqual(d.languages, []);
  assert.deepEqual(d.bash, [{ name: 'git', count: 3 }]);
});

test('project names', async () => {
  const root = tempDir();
  const cwds = [
    '/Users/jane/work/api', '/Users/jane/work/api/.claude/worktrees/brave-fox', '/Users/jane/play/api',
    '/Users/jane', '/mnt/c/Users/jane', '/c/Users/jane', 'C:\\r\\shop\\.claude\\worktrees\\calm-owl', 'C:\\r\\shop',
  ];
  cwds.forEach((cwd, i) => new Session(`p${i}`, { cwd }).prompt(at('2026-03-02'), 'hi').write(root));
  const d = await run(root);
  assert.deepEqual(d.projects.map((p) => `${p.name}:${p.sessions}`).sort(), ['home:1', 'home:1', 'home:1', 'play/api:1', 'shop:2', 'work/api:2']);
  assert.equal(d.projectCount, 6);
});

test('words need repetition, and private-looking tokens never appear', async () => {
  const root = tempDir();
  const text = 'the password is hunterhorse\nmail jane.doe@acmecorp.com about parser key sk-ant-api03-abcdefghijkl';
  new Session('a').prompt(at('2026-03-02'), text).prompt(at('2026-03-03'), text).prompt(at('2026-03-03'), 'oneday oneday').write(root);
  new Session('b').prompt(at('2026-03-04'), text).write(root);
  const d = await run(root);
  assert.deepEqual(d.words.map((w) => w.word).sort(), ['key', 'mail', 'parser']);
});

test('range edges, streaks and late nights', async () => {
  const root = tempDir();
  const s = new Session('a').prompt(at('2025-12-31', '23:59:59'), 'last year');
  for (const day of ['2026-03-07', '2026-03-08', '2026-03-09', '2026-10-31', '2026-11-01']) s.prompt(at(day, '04:07:00'), 'hi');
  s.prompt(at('2027-01-01', '00:00:00'), 'next year').write(root);
  const d = await run(root);
  assert.equal(d.totals.prompts, 5);
  assert.deepEqual(d.streak, { length: 3, start: '2026-03-07', end: '2026-03-09' });
  assert.equal(d.latestNight.time, '04:07');
  assert.equal(d.range.partial, false, 'there is older history, so nothing was cleaned up');
  const late = tempDir();
  new Session('b').prompt(at('2026-03-07'), 'please and thanks').write(late);
  const e = await run(late);
  assert.equal(e.range.partial, true);
  assert.equal(e.totals.polite, 1);
});

test('damaged input is skipped, not fatal', async () => {
  const root = tempDir();
  const ts = at('2026-03-02');
  const file = new Session('a')
    .prompt(ts, 'line\u2028separator')
    .tool(ts, 'Write', { file_path: 7, content: 'x' })
    .tool(ts, 'MultiEdit', { file_path: '/w/a.ts', edits: [null] })
    .tool(ts, 'MultiEdit', { edits: {} })
    .tool(ts, 'Bash', null)
    .write(root);
  fs.appendFileSync(file, 'null\n[]\n{"type":"user"\n{"type":"user","timestamp":"nope"}\n{"type":"assistant","timestamp":"2026-03-02T12:00:00Z","message":null}');
  fs.symlinkSync(root, path.join(root, '-w-demo', 'loop'), 'junction'); // junctions need no rights on Windows
  const locked = new Session('b').prompt(ts, 'hi').write(root);
  fs.chmodSync(locked, 0);
  const d = await run(root);
  assert.equal(d.totals.toolCalls, 4);
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    assert.equal(d.totals.prompts, 1);
    assert.equal(d.totals.transcriptsSkipped, 1);
  }
});

test('reads the config folder, the projects folder or one project', async () => {
  const config = tempDir();
  fs.writeFileSync(path.join(config, 'history.jsonl'), '{}\n');
  const projects = path.join(config, 'projects');
  new Session('a').prompt(at('2026-03-02'), 'hi').write(projects);
  for (const root of [config, projects, path.join(projects, '-w-demo')]) {
    assert.equal((await run(root)).totals.sessions, 1, root);
  }
});

test('an empty folder gives zeros', async () => {
  const d = await run(tempDir());
  assert.deepEqual([d.totals.sessions, d.peakHour, d.busiestDay, d.longestSession, d.streak.length], [0, null, null, null, 0]);
});

test('persona', async () => {
  const root = tempDir();
  new Session('a').prompt(at('2026-03-02'), 'hi').write(root);
  assert.equal((await run(root)).persona.title, 'The Newcomer');
  const s = new Session(uuid('night'));
  for (let i = 0; i < 60; i++) s.prompt(at('2026-03-03', `02:${String(i).padStart(2, '0')}:00`), 'hi').tool(at('2026-03-03', `02:${String(i).padStart(2, '0')}:10`), i % 2 ? 'Bash' : 'Read', {});
  s.write(root);
  assert.equal((await run(root)).persona.title, 'The Night Shift');
});
