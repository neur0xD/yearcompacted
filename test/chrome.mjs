// Drives an installed Chrome over its DevTools protocol, so the tests need no packages.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { tempDir } from './fixture.mjs';

const PLACES = {
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  win32: [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .flatMap((dir) => [path.join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]),
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
};

// Why the browser tests can't run here, or null when they can.
export function whyNoBrowser() {
  if (typeof WebSocket === 'undefined') return 'needs Node.js 22 or newer';
  return findChrome() ? null : 'no Chrome found; set CHROME_PATH to run these';
}
const findChrome = () => process.env.CHROME_PATH || (PLACES[process.platform] ?? []).find((p) => fs.existsSync(p));

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export async function until(check, what, ms = 10000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`Timed out waiting for ${what}`);
}

export async function launch() {
  const profile = tempDir();
  const child = spawn(findChrome(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--hide-scrollbars', ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
  ], { stdio: 'ignore' });
  const exited = new Promise((done) => child.once('exit', done));
  let failure = null;
  child.once('error', (e) => { failure = e; });
  const portFile = path.join(profile, 'DevToolsActivePort');
  const [port, route] = await until(() => {
    if (failure) throw failure;
    const lines = fs.existsSync(portFile) ? fs.readFileSync(portFile, 'utf8').split('\n') : [];
    return lines.length > 1 && lines;
  }, 'Chrome to start', 30000);

  const socket = new WebSocket(`ws://127.0.0.1:${port}${route}`);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('Chrome refused the connection')); });
  let lastId = 0;
  const waiting = new Map();
  const listeners = new Map(); // session id -> function
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) return listeners.get(m.sessionId)?.(m.method, m.params);
    const { done, fail } = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) fail(new Error(m.error.message));
    else done(m.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
    waiting.set(++lastId, { done, fail });
    socket.send(JSON.stringify({ id: lastId, method, params, sessionId }));
  });

  // Opens a page from its HTML. `problems` collects errors and any request that isn't the page itself.
  async function open(html, { width = 390, height = 844, scale = 1, calm = false, scripts = true } = {}) {
    const file = path.join(tempDir(), 'page.html');
    fs.writeFileSync(file, html);
    const url = pathToFileURL(file).href;
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const problems = [];
    let loaded = false;
    listeners.set(sessionId, (method, p) => {
      if (method === 'Page.loadEventFired') loaded = true;
      else if (method === 'Runtime.exceptionThrown') problems.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text);
      else if (method === 'Log.entryAdded') problems.push(p.entry.text);
      else if (method === 'Network.requestWillBeSent' && p.request.url !== url) problems.push(`request to ${p.request.url}`);
    });
    for (const domain of ['Page', 'Runtime', 'Log', 'Network', 'DOM']) await call(`${domain}.enable`);
    const resize = (w, h) => call('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false });
    await resize(width, height);
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: calm ? 'reduce' : 'no-preference' }] });
    if (!scripts) await call('Emulation.setScriptExecutionDisabled', { value: true });
    await call('Page.navigate', { url });
    await until(() => loaded, 'the page to load');
    await call('Page.bringToFront');

    return {
      problems, call, resize,
      async run(expression) {
        const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
      },
      async press(key) {
        const code = { ' ': 32, ArrowLeft: 37, ArrowRight: 39 }[key];
        const event = { key, windowsVirtualKeyCode: code, ...(key === ' ' && { text: ' ' }) };
        await call('Input.dispatchKeyEvent', { type: key === ' ' ? 'keyDown' : 'rawKeyDown', ...event });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', ...event, text: undefined });
      },
      async click(x, y) {
        for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      },
      picture: async (options) => Buffer.from((await call('Page.captureScreenshot', options)).data, 'base64'),
      async close() {
        listeners.delete(sessionId);
        await send('Target.closeTarget', { targetId });
      },
    };
  }

  async function close() {
    await send('Browser.close').catch(() => {});
    await Promise.race([exited, sleep(5000)]);
    child.kill();
    socket.close();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      // Windows can hold on to these files for a while. They are in the temporary folder.
    }
  }
  return { open, close };
}
