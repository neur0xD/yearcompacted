import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { collect } from '../src/collect.mjs';
import { heat, renderPage, shareable } from '../src/page.mjs';
import { Session, at, tempDir } from './fixture.mjs';

const RANGE = { from: new Date(2026, 0, 1), to: new Date(2027, 0, 1), label: '2026' };

// Runs the page's own script against a stand-in for the browser and returns its slides.
function openPage(html) {
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const element = () => ({ style: { setProperty() {} }, children: [], setAttribute() {}, querySelectorAll: () => [], addEventListener() {}, scrollTop: 0 });
  const elements = {};
  const context = vm.createContext({
    document: { getElementById: (id) => (elements[id] ??= element()), hidden: false },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    requestAnimationFrame() {},
    performance,
  });
  vm.runInContext(`${script}\n;globalThis.result = { slides: built, summary: summaryText };`, context);
  const { slides, summary } = context.result;
  return { slides: [...slides], summary, text: slides.join('\n').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') };
}

function history() {
  const root = tempDir();
  for (let n = 1; n <= 6; n++) {
    const day = `2026-05-0${n}`;
    const s = new Session(`s${n}`, { cwd: '/Users/jane/acme-merger' });
    s.add({ type: 'custom-title', customTitle: 'Prepare layoffs' });
    s.prompt(at(day, '10:00:00'), 'please refactor zanzibar parser tests before review <!-- </script><img src=x onerror=alert(1)>');
    s.tool(at(day, '10:04:00'), 'Bash', { command: './deploy-acme-prod.sh' });
    s.tool(at(day, '10:08:00'), 'Bash', { command: n % 2 ? 'git commit -m x' : 'npm test' });
    for (let i = 0; i < 4; i++) s.tool(at(day, '10:11:00'), 'mcp__acme_payroll__get_salary', {});
    s.tool(at(day, '10:12:00'), 'Skill', { skill: 'acme:planner' });
    s.tool(at(day, '10:12:00'), 'Write', { file_path: '/w/layoff-list', content: 'x' });
    s.write(root);
  }
  return root;
}

test('every slide renders for a full history', async () => {
  const data = await collect({ root: history(), ...RANGE });
  const page = openPage(renderPage(data));
  assert.ok(page.slides.length >= 13, `${page.slides.length} slides`);
  assert.doesNotMatch(page.text, /undefined|NaN|null|\[object/);
  assert.match(page.text, /acme-merger/);
});

test('data cannot break out of the page', async () => {
  const data = await collect({ root: history(), ...RANGE });
  data.projects[0].name = '</script><img src=x onerror=alert(1)>';
  data.persona.title = '<b>"x"</b>';
  const html = renderPage(data);
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.ok(openPage(html).slides.every((s) => !s.includes('<img') && !s.includes('<b>"x"')));
});

test('the page holds only what its slides show', async () => {
  const data = await collect({ root: history(), ...RANGE });
  const html = renderPage(data);
  for (const hidden of ['Prepare layoffs', 'acme:planner', 'layoff-list', '"days"', '/Users/jane']) assert.ok(!html.includes(hidden), hidden);
  assert.doesNotMatch(openPage(html).summary, /acme|merger|get_salary/i);
});

test('--share removes every private name', async () => {
  const data = shareable(await collect({ root: history(), ...RANGE }));
  assert.doesNotMatch(renderPage(data), /acme|merger|zanzibar|get_salary|layoff/i);
  assert.doesNotMatch(JSON.stringify(data), /acme|merger|zanzibar|get_salary|layoff/i);
  assert.ok(openPage(renderPage(data)).slides.length >= 9);
});

test('--share and the summary drop unknown models, tools and file types', async () => {
  const root = tempDir();
  const s = new Session('a').prompt(at('2026-05-01'), 'hi');
  for (let i = 0; i < 3; i++) s.tool(at('2026-05-01'), 'acme_ledger', {}, { model: 'claude-acmecorp-internal' });
  s.tool(at('2026-05-01'), 'Write', { file_path: '/w/.env.acmecorp', content: 'x' }).write(root);
  const data = await collect({ root, ...RANGE });
  assert.doesNotMatch(openPage(renderPage(data)).summary, /acme/i);
  assert.match(openPage(renderPage(data)).summary, /Top built-in tool: Write\nTop Claude model: Opus 5\.5/);
  assert.doesNotMatch(renderPage(shareable(data)), /acme/i);
  assert.doesNotMatch(JSON.stringify(shareable(data)), /acme/i);
});

test('--share keeps common names that private ones outrank, and says so', async () => {
  const root = tempDir();
  const s = new Session('a').prompt(at('2026-05-01'), 'hi');
  for (let i = 0; i < 9; i++) for (let n = 0; n < 2; n++) s.tool(at('2026-05-01'), 'Bash', { command: `./acme${'abcdefghi'[i]}.sh` });
  for (const command of ['git status', 'npm test', 'ls']) s.tool(at('2026-05-01'), 'Bash', { command });
  for (let i = 0; i < 40; i++) s.tool(at('2026-05-01'), 'mcp__acme__pay', {});
  s.write(root);
  const data = shareable(await collect({ root, ...RANGE }));
  assert.deepEqual(data.bash.map((b) => b.name).sort(), ['git', 'ls', 'npm']);
  const { text } = openPage(renderPage(data));
  assert.match(text, /The common command on repeat/);
  assert.match(text, /Among built-in tools, Claude reached for Bash the most/);
  assert.doesNotMatch(text, /acme/);
});

test('lists too short for a slide are not in the page either', async () => {
  const root = tempDir();
  for (const n of [1, 2, 3]) new Session(`s${n}`).prompt(at(`2026-05-0${n}`), 'zanzibar').tool(at(`2026-05-0${n}`), 'Bash', { command: './deploy-acme.sh' }).write(root);
  const data = await collect({ root, ...RANGE });
  assert.deepEqual([data.words.length, data.bash.length], [1, 1]);
  assert.doesNotMatch(renderPage(data), /zanzibar|deploy-acme/);
});

test('text stays readable wherever the background drifts', () => {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (x, y) => (Math.max(lum(x), lum(y)) + 0.05) / (Math.min(lum(x), lum(y)) + 0.05);
  const over = (top, bottom, o) => top.map((v, i) => v * o + bottom[i] * (1 - o));
  const themes = [...fs.readFileSync(new URL('../src/template.html', import.meta.url), 'utf8').matchAll(/bg: '(#\w+)', a: '(#\w+)', b: '(#\w+)', accent: '(#\w+)', fade: ([\d.]+)/g)];
  assert.equal(themes.length, 8);
  for (const [, ...hex] of themes) {
    const [bg, a, b, accent] = hex.slice(0, 4).map(rgb);
    const o = Number(hex[4]);
    for (const behind of [bg, over(a, bg, o), over(b, bg, o), over(b, over(a, bg, o), o)]) {
      assert.ok(contrast([255, 255, 255], behind) >= 4.5 && contrast(accent, behind) >= 3, hex.join(' '));
    }
  }
});

test('a single prompt reads correctly', async () => {
  const root = tempDir();
  new Session('a').prompt(at('2026-05-01'), 'hi').tool(at('2026-05-01', '12:00:05'), 'Write', { file_path: '/w/a.ts', content: 'x' }).write(root);
  const { text } = openPage(renderPage(await collect({ root, ...RANGE })));
  assert.doesNotMatch(text, /\b1 (?:sessions|prompts|days|lines|files|messages|calls|times|projects)\b/);
  assert.match(text, /All from May 1\./);
});

test('dates carry the year when the range spans two', async () => {
  const root = tempDir();
  new Session('a').prompt(at('2025-06-03'), 'hi').prompt(at('2026-03-03'), 'hi').write(root);
  const { text } = openPage(renderPage(await collect({ root, label: 'All time' })));
  assert.match(text, /From June 3, 2025 to March 3, 2026/);
});

test('the page asks the network for nothing', async () => {
  const html = renderPage(await collect({ root: history(), ...RANGE }));
  assert.match(html, /default-src 'none'/);
  assert.doesNotMatch(html, /\bfetch\(|@import|<link/);
  // The only addresses are the social sites, opened when their button is pressed.
  assert.deepEqual(html.match(/https?:\/\/[^/]+/g), ['https://x.com', 'https://bsky.app', 'https://www.threads.com', 'https://www.linkedin.com']);
});

test('heat', () => {
  assert.equal(heat({ '2026-01-01': 1 }), null);
  const h = heat({ '2026-01-01': 1, '2026-01-03': 9 });
  assert.equal(h.offset, 4);
  assert.match(h.levels, /^[1-4]0[1-4]$/);
  assert.equal(heat({ '2020-01-01': 1, '2026-01-01': 1 }).levels.length, 371);
});
