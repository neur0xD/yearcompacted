// Takes the README pictures from a made-up year: npm run screenshots
// Needs Node.js 22 and Chrome (or CHROME_PATH). Run it after changing how the page looks.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { collect } from '../src/collect.mjs';
import { renderPage } from '../src/page.mjs';
import { launch, whyNoBrowser } from '../test/chrome.mjs';
import { demoHistory } from '../test/demo.mjs';

// File name -> text on the slide it shows.
const SHOTS = {
  start: 'compacted.',
  numbers: 'The headline numbers',
  rhythm: 'Your rhythm',
  streak: 'Consistency',
  projects: 'Top projects',
  words: 'In your own words',
  persona: 'Your persona',
  summary: 'Copy summary',
};

const why = whyNoBrowser();
if (why) throw new Error(why);
const folder = fileURLToPath(new URL('../docs/images/', import.meta.url));
const data = await collect({ root: demoHistory(), from: new Date(2026, 0, 1), to: new Date(2027, 0, 1), label: '2026', home: '/home/sam' });
const chrome = await launch();
try {
  const page = await chrome.open(renderPage(data), { width: 390, height: 693, scale: 2, calm: true });
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(SHOTS)) {
    const found = await page.run(`(() => { const i = built.findIndex((s) => s.includes(${JSON.stringify(text)})); if (i >= 0) show(i); return i; })()`);
    if (found < 0) throw new Error(`No slide says "${text}"`);
    const picture = await page.picture({ format: 'webp', quality: 82 });
    fs.writeFileSync(`${folder}${name}.webp`, picture);
    console.log(`docs/images/${name}.webp ${(picture.length / 1024).toFixed(0)} kB`);
  }
  await page.resize(760, 560);
  await page.run("show(built.findIndex((s) => s.includes('Top projects'))); openSheet(); new Promise((done) => setTimeout(done, 500))");
  await page.run('document.activeElement.blur()');
  fs.writeFileSync(`${folder}share.webp`, await page.picture({ format: 'webp', quality: 82 }));
} finally {
  await chrome.close();
}
