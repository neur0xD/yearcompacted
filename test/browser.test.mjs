// The page in a real browser: does it fit, does it respond, does it keep quiet?
import * as runner from 'node:test';
import assert from 'node:assert/strict';
import { collect } from '../src/collect.mjs';
import { renderPage, shareable } from '../src/page.mjs';
import { launch, sleep, until, whyNoBrowser } from './chrome.mjs';
import { demoHistory } from './demo.mjs';

const { default: test, before, after } = runner; // the first Node.js 18 has no before or after
const why = whyNoBrowser();
if (why && process.env.REQUIRE_BROWSER) throw new Error(`REQUIRE_BROWSER is set, but: ${why}`);
const options = { skip: why ?? false };

let chrome;
let data;
if (!why) before(async () => {
  data = await collect({ root: demoHistory(), from: new Date(2026, 0, 1), to: new Date(2027, 0, 1), label: '2026', home: '/home/sam' });
  chrome = await launch();
});
if (!why) after(() => chrome?.close());

const withPage = (html, settings, check) => chrome.open(html, settings).then(async (page) => {
  try {
    await check(page);
    assert.deepEqual(page.problems, []);
  } finally {
    await page.close();
  }
});

test('every slide fits on every screen, without errors or requests', options, async () => {
  const long = structuredClone(data);
  long.projects[0].name = 'a-very-long-project-name-that-nobody-would-ever-type-by-hand'.repeat(2);
  long.words[0].word = 'donaudampfschifffahrt';
  Object.assign(long.totals, { sessions: 123456, prompts: 1234567, linesWritten: 123456789, subagents: 1234567 });
  for (const [name, d] of Object.entries({ normal: data, long, shared: shareable(data) })) {
    await withPage(renderPage(d), { calm: true }, async (page) => {
      for (const [width, height] of [[390, 844], [360, 640], [320, 568], [844, 390], [768, 1024], [1280, 560], [1920, 1080]]) {
        await page.resize(width, height);
        const bad = await page.run(`built.map((_, i) => {
          show(i);
          const card = stage.getBoundingClientRect(), area = slideEl.getBoundingClientRect(), wrong = [];
          if (card.left < 0 || card.right > innerWidth || card.bottom > innerHeight) wrong.push('card off screen');
          for (const el of slideEl.querySelectorAll('*')) {
            if (el.className === 'sr') continue;
            const r = el.getBoundingClientRect();
            if (r.width && (r.left < area.left - 1 || r.right > area.right + 1)) wrong.push(el.tagName + '.' + el.className + ' too wide');
            if (el.childElementCount === 0 && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 10) wrong.push('tiny text: ' + el.textContent);
          }
          if (slideEl.scrollHeight > slideEl.clientHeight + 1 && getComputedStyle(slideEl).overflowY !== 'auto') wrong.push('cut off');
          return wrong.length ? 'slide ' + i + ': ' + wrong.join(', ') : null;
        }).filter(Boolean)`);
        assert.deepEqual(bad, [], `${name} at ${width}x${height}`);
        const button = await page.run(`$('copy').getBoundingClientRect().bottom <= slideEl.getBoundingClientRect().bottom`);
        assert.ok(button, `${name} at ${width}x${height}: Copy summary is out of sight`);
      }
    });
  }
});

test('keys and clicks', options, () => withPage(renderPage(data), {}, async (page) => {
  const state = () => page.run('[idx, userPaused]');
  const middle = (id) => page.run(`(() => { const r = $('${id}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  await page.press(' ');
  assert.deepEqual(await state(), [0, true], 'Space pauses');
  await page.press('ArrowLeft');
  await page.click(30, 400);
  assert.deepEqual(await state(), [1, true], 'the left edge goes on from the first slide');
  await page.press('ArrowRight');
  await page.click(300, 400);
  assert.deepEqual(await state(), [3, true]);
  await page.click(30, 400);
  assert.deepEqual(await state(), [2, true], 'the left edge goes back');
  await page.click(...(await middle('next')));
  await page.press(' ');
  assert.deepEqual(await state(), [3, false], 'Space still means pause after clicking an arrow');
  await page.run(`$('next').focus()`);
  await page.press(' ');
  assert.equal((await state())[0], 4, 'Space presses a focused button');
  await page.run(`$('next').focus(); show(built.length - 2)`);
  const last = await page.run('built.length - 1');
  await page.press(' ');
  await page.press('ArrowRight');
  await page.press(' ');
  assert.deepEqual(await page.run(`[document.activeElement.id, $('copy').textContent]`), ['slide', 'Copy summary'], 'Space at the end copies nothing');
  assert.deepEqual(await state(), [last, false], 'the last slide is the end');
  await page.run(`$('again').focus()`);
  await page.press(' ');
  assert.deepEqual(await state(), [0, false], 'Watch again');
  assert.equal(await page.run('document.activeElement.id'), 'pause');
}));

test('plays by itself, and stops at the end', options, () => withPage(renderPage(data), {}, async (page) => {
  await page.run('elapsed = HOLD - 50');
  await until(() => page.run('idx === 1'), 'the next slide');
  await page.run('setPaused(true); elapsed = HOLD - 50');
  await sleep(300);
  assert.equal(await page.run('idx'), 1, 'paused');
  await page.run('setPaused(false); show(99); elapsed = HOLD - 50');
  await sleep(300);
  assert.equal(await page.run('idx'), await page.run('built.length - 1'));
}));

test('numbers count up to the exact value', options, () => withPage(renderPage(data), {}, async (page) => {
  await page.run('setPaused(true); show(1)');
  const wanted = data.totals.prompts.toLocaleString('en-US');
  await until(() => page.run(`[...slideEl.querySelectorAll('[data-count]')].every((el) => el.textContent === full(+el.dataset.count))`), 'the count to finish');
  assert.ok((await page.run('slideEl.innerText')).includes(wanted));
}));

test('nothing moves when reduced motion is on', options, () => withPage(renderPage(data), { calm: true }, async (page) => {
  assert.equal(await page.run('userPaused'), true);
  for (let i = 0; i < (await page.run('built.length')); i++) {
    assert.equal(await page.run(`show(${i}); document.getAnimations().length`), 0, `slide ${i}`);
  }
}));

test('Copy summary', options, () => withPage(renderPage(data), { calm: true }, async (page) => {
  await page.run(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => { window.copied = s; } } }); show(99); $('copy').click()`);
  await until(() => page.run(`$('copy').textContent === 'Copied'`), 'the button to say so');
  const copied = await page.run('window.copied');
  assert.match(copied, /^My year with Claude Code \(2026\)\nPersona: The /);
  assert.doesNotMatch(copied, /weather|recipe|forecast|github/);
}));

test('copying the older way leaves the focus alone', options, () => withPage(renderPage(data), { calm: true }, async (page) => {
  await page.run(`let refuse; Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => new Promise((_, no) => { refuse = no; }) } });
    show(99); $('copy').focus(); $('copy').click(); $('again').click(); refuse(); new Promise((done) => setTimeout(done, 50))`);
  assert.deepEqual(await page.run('[idx, document.activeElement.id, document.querySelector("textarea")]'), [0, 'pause', null]);
}));

test('names are shown as text, never run', options, () => {
  const hostile = structuredClone(data);
  const attack = '</script><img src=x onerror="window.owned=1"><script>window.owned=1</script>';
  hostile.projects[0].name = hostile.words[0].word = hostile.bash[0].name = hostile.mcpServers[0].name = hostile.models[0].name = hostile.persona.title = attack;
  return withPage(renderPage(hostile), { calm: true }, async (page) => {
    await page.run('built.forEach((_, i) => show(i))');
    assert.equal(await page.run('window.owned ?? document.images.length'), 0);
  });
});

test('says so when scripts are off', options, () => withPage(renderPage(data), { scripts: false }, async (page) => {
  const { root } = await page.call('DOM.getDocument');
  const { nodeId } = await page.call('DOM.querySelector', { nodeId: root.nodeId, selector: 'noscript p' });
  const [, top, , , , bottom] = (await page.call('DOM.getBoxModel', { nodeId })).model.border;
  assert.ok(top > 0 && bottom < 844, `at ${top} to ${bottom}`);
}));
