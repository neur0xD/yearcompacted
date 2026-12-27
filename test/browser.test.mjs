// The page in a real browser: does it fit, does it respond, does it keep quiet?
import * as runner from 'node:test';
import assert from 'node:assert/strict';
import * as zlib from 'node:zlib';
import { collect } from '../src/collect.mjs';
import { renderPage, shareable } from '../src/page.mjs';
import { launch, sleep, until, whyNoBrowser } from './chrome.mjs';
import { demoHistory } from './demo.mjs';

const { default: test, before, after } = runner; // the first Node.js 18 has no before or after
const why = whyNoBrowser();
if (why && process.env.REQUIRE_BROWSER) throw new Error(`REQUIRE_BROWSER is set, but: ${why}`);
const options = { skip: why ?? false };
const { crc32 } = zlib; // older versions of Node.js don't have it, and don't run these tests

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
            if (el.className === 'sr' || el.parentElement.className === 'name') continue; // names are cut off with an ellipsis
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

// Records what is written on the pictures, and where, and catches files instead of saving them.
const SPY = `window.drawn = []; window.saved = []; window.opened = [];
  const write = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, max) {
    const m = this.getTransform(), from = m.transformPoint({ x, y }), to = m.transformPoint({ x: x + Math.min(max, this.measureText(text).width), y });
    drawn.push({ text, left: from.x, right: to.x, y: from.y });
    return write.call(this, text, x, y, max);
  };
  const address = URL.createObjectURL;
  let last;
  URL.createObjectURL = (blob) => { last = blob; return address.call(URL, blob); };
  HTMLAnchorElement.prototype.click = function () { saved.push({ name: this.download, blob: last }); };
  window.open = (url) => { opened.push(url); return {}; };
  const press = (what) => document.querySelector('#sheet [data-do="' + what + '"]').click();
  const base64 = async (blob) => { let s = ''; for (const b of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(b); return btoa(s); };0`;
const PRIVATE = /weather-app|recipe-box|chess-engine|dotfiles|blog|forecast|animation|github|calendar|deploy-acme|acme_ledger|acmecorp|2:42am/i;

// The same year, with a tool, script and model of someone's own on top.
function withOwnNames() {
  const d = structuredClone(data);
  d.tools.unshift({ name: 'acme_ledger', count: 9999 });
  d.bash.unshift({ name: 'deploy-acme.sh', count: 9999 });
  d.models.unshift({ name: 'claude-acmecorp', messages: 9999 });
  return d;
}

test('every card becomes a picture, with private names or without', options, () => withPage(renderPage(withOwnNames()), { calm: true }, async (page) => {
  await page.run(SPY);
  const draw = (names) => page.run(`built.map((_, i) => { drawn.length = 0; const c = picture(i, ${names}); return { size: [c.width, c.height], drawn: drawn.slice() }; })`);
  const text = (cards) => cards.map((c) => c.drawn.map((d) => d.text).join(' ')).join('\n');
  const [hidden, named] = [await draw(false), await draw(true)];
  assert.equal(hidden.length, 15);
  for (const [i, { size, drawn }] of [...hidden, ...named].entries()) {
    assert.deepEqual(size, [1080, 1920]);
    assert.equal(drawn.at(-1).text, 'yearcompacted · unofficial');
    for (const d of drawn) assert.ok(d.left >= 0 && d.right <= 1080 && d.y > 0 && d.y < 1920, `card ${i}: ${JSON.stringify(d)}`);
  }
  assert.doesNotMatch(text(hidden), PRIVATE);
  // Long names are cut off where the card cuts them, which depends on the computer's fonts.
  for (const name of ['Project 1', 'Connector 1', 'Custom tool 1', 'Own script 1', 'Custom mod', '•••••', 'one project']) assert.ok(text(hidden).includes(name), name);
  for (const name of ['weather-app', 'forecast', 'github', 'acme_ledger', 'deploy-acme', '2:42am']) assert.ok(text(named).includes(name), name);
  assert.doesNotMatch(text(named), /Tap to continue|Copy summary/);
  assert.match(text(named), new RegExp(`${data.totals.prompts.toLocaleString('en-US')} prompts sent`));
  assert.equal(await page.run('document.querySelector(".copy")'), null, 'nothing is left behind');
}));

test('long names stay inside the picture', options, () => {
  const d = structuredClone(data);
  d.projects[0].name = d.words[0].word = d.mcpServers[0].name = 'averylongnamethatnobodywouldtypebyhand'.repeat(4);
  d.words[1].word = '東京タワー😀';
  return withPage(renderPage(d), { calm: true }, async (page) => {
    await page.run(SPY);
    const drawn = await page.run('built.forEach((_, i) => picture(i, true)); drawn');
    for (const x of drawn) assert.ok(x.left >= 0 && x.right <= 1080 && x.y > 0 && x.y < 1920, JSON.stringify(x));
    assert.ok(drawn.some((x) => x.text.startsWith('avery') && x.text.endsWith('…')));
    assert.ok(drawn.some((x) => x.text === '東京タワー😀'));
  });
});

test('the share sheet', options, () => withPage(renderPage(data), {}, async (page) => {
  await page.run(SPY);
  const ready = () => until(() => page.run('Boolean(ready)'), 'the picture');
  await page.run(`show(4); $('share').click()`);
  await ready();
  assert.deepEqual(await page.run('[sheet.open, playing(), $("hide").checked]'), [true, false, false]);
  await page.press('ArrowRight');
  assert.equal(await page.run('idx'), 4, 'arrow keys leave the card alone');
  assert.match(await page.run('drawn.map((d) => d.text).join(" ")'), /weather-app/, 'the picture shows what the card shows');
  assert.match(await page.run(`$('note').textContent`), /^This card shows private names/);

  await page.run(`drawn.length = 0; $('hide').click()`);
  await ready();
  assert.doesNotMatch(await page.run('drawn.map((d) => d.text).join(" ")'), PRIVATE);
  assert.equal(await page.run(`$('note').textContent`), '');
  await page.run(`press('png')`);
  assert.deepEqual(await page.run('[saved[0].name, saved[0].blob.type]'), ['yearcompacted-2026-05.png', 'image/png']);

  await page.run(`press('close'); $('share').click()`);
  assert.equal(await page.run('$("hide").checked'), true, 'the choice is kept');
  await ready();

  // Without a clipboard the picture is saved, so there is always something to post.
  for (const [works, message] of [[true, /^Picture copied\. Paste it into your post on X\.$/], [false, /^Saved as yearcompacted-2026-05\.png\. Add it to your post on X\.$/]]) {
    await page.run(`$('said').textContent = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => { if (!${works}) throw new Error('no'); } } }); press('post')`);
    await until(() => page.run(`$('said').textContent`), 'an answer');
    assert.match(await page.run(`$('said').textContent`), message);
  }
  await page.run(`const Item = window.ClipboardItem; delete window.ClipboardItem; saved.length = 0; $('said').textContent = ''; press('post')`);
  await until(() => page.run(`$('said').textContent`), 'an answer');
  assert.equal(await page.run('saved.length'), 1, 'also saved where pictures cannot be copied at all');
  await page.run(`window.ClipboardItem = Item; window.open = () => null; $('said').textContent = ''; press('post')`);
  await until(() => page.run(`$('said').textContent`), 'an answer');
  assert.match(await page.run(`$('said').querySelector('a').href`), /^https:\/\/x\.com\//, 'a link when the tab is blocked');
  const [url] = await page.run('opened');
  assert.equal(new URL(url).searchParams.get('text'), 'My 2026 with Claude Code, compacted. Made with yearcompacted (unofficial)');

  await page.run(`window.shared = null; navigator.canShare = () => true; navigator.share = async (x) => { shared = x.files[0].name; }; press('close'); $('share').click()`);
  await ready();
  assert.equal(await page.run(`$('native').hidden`), false);
  await page.run(`press('share')`);
  assert.equal(await page.run('shared'), 'yearcompacted-2026-05.png');
  await page.run('setPaused(false); sheet.close(); elapsed = HOLD - 50');
  await until(() => page.run('idx === 5'), 'the story to go on');
}));

test('the share sheet on a small phone', options, () => withPage(renderPage(shareable(data)), { calm: true, width: 320, height: 568 }, async (page) => {
  await page.run(`${SPY}; openSheet()`);
  await until(() => page.run('Boolean(ready)'), 'the picture');
  assert.notEqual(await page.run('document.activeElement.tagName'), 'BODY');
  assert.equal(await page.run('$("names-row").hidden'), true, 'a --share page has no names to show');
  await page.run(`press('png')`);
  assert.ok(await page.run(`$('said').getBoundingClientRect().bottom <= sheet.getBoundingClientRect().bottom && $('said').textContent.startsWith('Saved as')`), 'the answer is in view');
  const edge = await page.run('sheet.getBoundingClientRect().left');
  await page.click(edge + 8, 200);
  assert.equal(await page.run('sheet.open'), true, 'its own edge does not close it');
  await page.click(edge / 2, 200);
  assert.equal(await page.run('sheet.open'), false, 'the area around it does');
}));

test('a picture that is late does not replace a newer one', options, () => withPage(renderPage(data), { calm: true }, async (page) => {
  await page.run(`const quick = HTMLCanvasElement.prototype.toBlob; let calls = 0;
    HTMLCanvasElement.prototype.toBlob = function (done, ...rest) { const wait = calls++ ? 0 : 300; quick.call(this, (b) => setTimeout(done, wait, wait ? new Blob(['old']) : b), ...rest); };
    show(4); openSheet(); sheet.close(); show(5); openSheet(); new Promise((done) => setTimeout(done, 600))`);
  assert.deepEqual(await page.run('[ready.name, ready.size > 1000]'), ['yearcompacted-2026-06.png', true]);
}));

test('Save all, as a zip of PNGs and as a PDF', options, () => withPage(renderPage(data), { calm: true }, async (page) => {
  await page.run(`${SPY}; openSheet()`);
  const get = async (what) => {
    await page.run(`saved.length = 0; press('${what}')`);
    await until(() => page.run('saved.length'), what, 30000);
    return { name: await page.run('saved[0].name'), bytes: Buffer.from(await page.run('base64(saved[0].blob)'), 'base64') };
  };
  const zip = await get('all-png');
  assert.equal(zip.name, 'yearcompacted-2026.zip');
  const end = zip.bytes.length - 22;
  assert.equal(zip.bytes.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.bytes.readUInt16LE(end + 10), 15);
  let at = zip.bytes.readUInt32LE(end + 16);
  for (let i = 1; i <= 15; i++) {
    const [sum, size, title, start] = [zip.bytes.readUInt32LE(at + 16), zip.bytes.readUInt32LE(at + 24), zip.bytes.readUInt16LE(at + 28), zip.bytes.readUInt32LE(at + 42)];
    assert.equal(zip.bytes.toString('latin1', at + 46, at + 46 + title), `yearcompacted-2026-${String(i).padStart(2, '0')}.png`);
    const png = zip.bytes.subarray(start + 30 + title, start + 30 + title + size);
    assert.deepEqual([png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)], ['PNG', 1080, 1920]);
    assert.equal(crc32(png), sum);
    at += 46 + title;
  }
  assert.equal(at, end);
  assert.match(await page.run('drawn.map((d) => d.text).join(" ")'), /weather-app.*forecast/);
  assert.equal(await page.run(`$('said').textContent`), 'Saved all 15 cards, with private names, as yearcompacted-2026.zip');

  const pdf = await get('all-pdf');
  assert.equal(pdf.name, 'yearcompacted-2026.pdf');
  const text = pdf.bytes.toString('latin1');
  assert.match(text, /^%PDF-1\.4\n/);
  assert.equal(text.match(/\/Type \/Page /g).length, 15);
  await page.run(`saved.length = drawn.length = 0; $('hide').click(); press('all-pdf')`);
  assert.equal(await page.run(`$('hide').disabled`), true, 'the choice holds while saving');
  await until(() => page.run('saved.length'), 'the file without names', 30000);
  assert.deepEqual(await page.run(`[$('hide').disabled, $('said').textContent]`), [false, 'Saved all 15 cards as yearcompacted-2026.pdf']);
  assert.doesNotMatch(await page.run('drawn.map((d) => d.text).join(" ")'), PRIVATE);
  const table = text.slice(Number(text.match(/startxref\n(\d+)\n%%EOF\n$/)[1]));
  const starts = [...table.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(starts.length, 47);
  starts.forEach((start, i) => assert.ok(text.startsWith(`${i + 1} 0 obj\n`, start), `object ${i + 1}`));
}));

test('names are shown as text, never run', options, () => {
  const hostile = structuredClone(data);
  const attack = '</script><img src=x onerror="window.owned=1"><script>window.owned=1</script>';
  hostile.projects[0].name = hostile.words[0].word = hostile.bash[0].name = hostile.mcpServers[0].name = hostile.models[0].name = hostile.persona.title = attack;
  return withPage(renderPage(hostile), { calm: true }, async (page) => {
    await page.run('built.forEach((_, i) => { show(i); picture(i, true); picture(i, false); })');
    assert.equal(await page.run('window.owned ?? document.images.length'), 0);
  });
});

test('says so when scripts are off', options, () => withPage(renderPage(data), { scripts: false }, async (page) => {
  const { root } = await page.call('DOM.getDocument');
  const { nodeId } = await page.call('DOM.querySelector', { nodeId: root.nodeId, selector: 'noscript p' });
  const [, top, , , , bottom] = (await page.call('DOM.getBoxModel', { nodeId })).model.border;
  assert.ok(top > 0 && bottom < 844, `at ${top} to ${bottom}`);
}));
