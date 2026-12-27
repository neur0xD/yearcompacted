#!/usr/bin/env node
// Command line entry point: options in, page (or JSON) out.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { collect } from '../src/collect.mjs';
import { renderPage, shareable } from '../src/page.mjs';

const HELP = `yearcompacted: an unofficial year in review for Claude Code

Usage: yearcompacted [options]

Range (pick one; the default is this year, or last year during January)
  --year <yyyy>        One calendar year
  --days <n>           The last n days
  --all                Everything on this machine

Output
  --out <file>         Where to write the page (default: ~/yearcompacted/yearcompacted-<range>.html)
  --share              Leave out project names, words, connectors and other private names
  --json               Print the stats as JSON instead of writing a page
  --no-open            Don't open the page when it's done

Input
  --dir <path>         Transcripts to read (default: ~/.claude/projects)
  --include-scripted   Count prompts sent by scripts (claude -p, the Agent SDK) as yours

  -h, --help           Show this help
  -v, --version        Show the version

Runs entirely on this machine and makes no network requests.`;

class UsageError extends Error {}
class RunError extends Error {}

const expandHome = (p) => (p === '~' || /^~[\\/]/.test(p) ? path.join(os.homedir(), p.slice(1)) : p);

function readOptions(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        year: { type: 'string' },
        days: { type: 'string' },
        all: { type: 'boolean' },
        out: { type: 'string' },
        share: { type: 'boolean' },
        json: { type: 'boolean' },
        'no-open': { type: 'boolean' },
        dir: { type: 'string' },
        'include-scripted': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    }));
  } catch (e) {
    throw new UsageError(e.message.split('\n')[0]);
  }
  for (const name of ['year', 'days', 'out', 'dir']) {
    if (values[name] !== undefined && !values[name].trim()) throw new UsageError(`--${name} needs a value`);
  }
  const ranges = ['year', 'days', 'all'].filter((name) => values[name] !== undefined);
  if (ranges.length > 1) throw new UsageError(`Use only one of ${ranges.map((r) => `--${r}`).join(' and ')}`);
  if (values.json && values.out !== undefined) throw new UsageError('--json prints to the terminal, so it cannot be combined with --out');
  return values;
}

function readRange(values, now = new Date()) {
  if (values.all) return { label: 'All time', slug: 'all-time' };
  if (values.days !== undefined) {
    const n = Number(values.days);
    if (!Number.isInteger(n) || n < 1 || n > 36500) throw new UsageError('--days needs a whole number of days, like 30');
    // Whole calendar days, today included.
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - n + 1);
    return { from, label: n === 1 ? 'Today' : `Last ${n} days`, slug: `last-${n}-days` };
  }
  let year;
  let note;
  if (values.year !== undefined) {
    year = Number(values.year);
    if (!/^\d{4}$/.test(values.year.trim()) || year < 2000) throw new UsageError('--year needs a year, like 2026');
  } else {
    year = now.getFullYear();
    if (now.getMonth() === 0) {
      year--;
      note = `It's January, so this covers ${year}. Use --year ${year + 1} for the new year so far.`;
    }
  }
  return { from: new Date(year, 0, 1), to: new Date(year + 1, 0, 1), label: String(year), slug: String(year), year, note };
}

// Checked before the scan, so a bad path doesn't cost a minute of waiting.
function prepareOutput(file) {
  const out = path.resolve(expandHome(file));
  const fail = (why) => new RunError(`Can't write ${out}: ${why}\nChoose another place with --out <file>.`);
  try {
    const existing = fs.statSync(out, { throwIfNoEntry: false });
    if (existing?.isDirectory()) throw new Error('that is a folder, not a file');
    if (!existing) fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.accessSync(existing ? out : path.dirname(out), fs.constants.W_OK);
  } catch (e) {
    throw fail(e.code ?? e.message);
  }
  return {
    out,
    write(html) {
      try {
        fs.writeFileSync(out, html, { mode: 0o600 });
      } catch (e) {
        throw fail(e.code ?? e.message);
      }
      try {
        fs.chmodSync(out, 0o600); // the mode above only applies to a new file
      } catch {
        console.error('Other users of this computer may be able to read the page: its permissions could not be set.');
      }
    },
  };
}

function isFolder(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function openInBrowser(file) {
  const quiet = { stdio: 'ignore', detached: true };
  const child =
    process.platform === 'darwin'
      ? spawn('open', [file], quiet)
      : process.platform === 'win32'
        ? // Quoted by hand: Node leaves "&" bare, and cmd would run what follows it.
          spawn('cmd', ['/c', 'start', '""', `"${file}"`], { ...quiet, windowsVerbatimArguments: true, windowsHide: true })
        : spawn('xdg-open', [file], quiet);
  child.on('error', () => console.error('No browser could be opened. Open the file above yourself.'));
  child.unref();
}

const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

async function main() {
  const values = readOptions(process.argv.slice(2));
  if (values.help) return console.log(HELP);
  if (values.version) {
    return console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  }

  const range = readRange(values);
  const config = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const root = path.resolve(expandHome(values.dir ?? path.join(config, 'projects')));
  if (!isFolder(root)) {
    throw new RunError(`No Claude Code history found at ${root}\nIf yours is somewhere else, pass --dir <path>.`);
  }
  try {
    fs.readdirSync(root);
  } catch (e) {
    throw new RunError(`Can't read ${root}: ${e.code}`);
  }
  const slug = `yearcompacted-${range.slug}${values.share ? '-share' : ''}`;
  const output = values.json ? null : prepareOutput(values.out ?? path.join(os.homedir(), 'yearcompacted', `${slug}.html`));

  if (range.note) console.error(range.note);
  const started = Date.now();
  const progress = process.stderr.isTTY;
  let data = await collect({
    root,
    from: range.from,
    to: range.to,
    label: range.label,
    includeScripted: values['include-scripted'],
    onProgress: progress ? (i, n) => process.stderr.write(`\rReading transcripts ${i}/${n}`) : undefined,
  });
  if (progress) process.stderr.write(`\r${' '.repeat(50)}\r`);

  const t = data.totals;
  if (t.transcriptsSkipped) console.error(`Skipped ${plural(t.transcriptsSkipped, 'transcript')} that couldn't be read.`);
  if (!t.sessions) {
    const hints = [];
    if (t.scriptedRuns) hints.push(`Found ${plural(t.scriptedRuns, 'scripted run')} (claude -p or the Agent SDK). Add --include-scripted to count them.`);
    if (!values.all) hints.push(`Try --all${range.year ? ` or --year ${range.note ? range.year + 1 : range.year - 1}` : ''}.`);
    if (values.dir) hints.push('--dir should point at the projects folder, for example ~/.claude/projects.');
    throw new RunError([`No Claude Code sessions found for ${range.label}.`, ...hints].join('\n'));
  }
  if (data.range.partial) {
    console.error(
      `Note: the history on this machine starts on ${data.range.first}. Claude Code deletes old transcripts,\n` +
        `by default after 30 days in the terminal. Raise "cleanupPeriodDays" in ${path.join(config, 'settings.json')} to keep more.`,
    );
  }

  if (values.share) data = shareable(data);
  if (values.json) return console.log(JSON.stringify(data, null, 2));

  output.write(renderPage(data));
  console.log(`${range.label}: ${plural(t.sessions, 'session')}, ${plural(t.prompts, 'prompt')}, ${plural(t.toolCalls, 'tool call')}, ${plural(t.activeDays, 'active day')}`);
  console.log(`You are: ${data.persona.title}`);
  console.log(`Wrote ${output.out} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  if (!values.share) console.log('It shows project names and words from your prompts. For a version without them, add --share.');
  if (!values['no-open']) openInBrowser(output.out);
}

main().catch((e) => {
  if (e instanceof UsageError) {
    console.error(`${e.message}\nRun yearcompacted --help to see the options.`);
    process.exitCode = 2;
  } else {
    console.error(e instanceof RunError ? e.message : e);
    process.exitCode = 1;
  }
});
