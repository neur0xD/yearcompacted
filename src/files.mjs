// Finding and reading transcript files.
import fs from 'node:fs';
import path from 'node:path';

const SESSION_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i;

// Accepts the projects folder, the Claude config folder above it, or one project's folder.
// `base` is always the projects level, so a file's depth below it means the same thing.
export function resolveRoot(dir) {
  const projects = path.join(dir, 'projects');
  if (isDir(projects)) return { walk: projects, base: projects };
  const direct = safe(() => fs.readdirSync(dir), []).some((n) => SESSION_FILE.test(n));
  return { walk: dir, base: direct ? path.dirname(dir) : dir };
}

const safe = (fn, fallback) => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};
const isDir = (p) => safe(() => fs.statSync(p).isDirectory(), false);

// Every transcript, sessions before subagents, and originals before their forks.
// Forks copy the original's records, and whichever file is read first gets the credit.
export function listTranscripts({ walk, base }) {
  const files = [];
  const seenDirs = new Set();
  let unreadable = 0;

  const visit = (dir) => {
    const real = safe(() => fs.realpathSync(dir), dir);
    if (seenDirs.has(real)) return; // symlink loop
    seenDirs.add(real);
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      unreadable++;
      return;
    }
    for (const e of entries) {
      const file = path.join(dir, e.name);
      const link = e.isSymbolicLink() ? safe(() => fs.statSync(file), null) : e;
      if (!link) continue;
      if (link.isDirectory()) visit(file);
      else if (link.isFile() && e.name.endsWith('.jsonl')) add(file, e.name);
    }
  };
  const add = (file, name) => {
    const st = safe(() => fs.statSync(file), null);
    if (!st) {
      unreadable++;
      return;
    }
    const rel = path.relative(base, file).split(path.sep);
    const main = rel.length === 2 && !name.startsWith('agent-');
    files.push({ file, folder: rel[0], main, size: st.size, mtimeMs: st.mtimeMs, born: st.birthtimeMs || st.mtimeMs, original: false });
  };
  visit(walk);

  for (const f of files) if (f.main) f.original = ownsFirstRecord(f.file);
  files.sort((a, b) => b.main - a.main || b.original - a.original || a.born - b.born || (a.file < b.file ? -1 : 1));
  return { files, unreadable };
}

// A fork starts with records that still carry the original session's id.
function ownsFirstRecord(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(256 * 1024);
    const head = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0));
    for (const line of head.split('\n')) {
      if (!/"uuid"\s*:/.test(line)) continue;
      const id = line.match(/"sessionId"\s*:\s*"([^"]+)"/)?.[1];
      if (id) return id === path.basename(file, '.jsonl');
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

const MAX_LINE = 2 ** 28; // characters; far above any real record, below V8's string limit

// Yields batches of lines, split on \n only. (readline also splits on U+2028, which JSON
// allows inside strings, and would cut those records in half.)
export async function* readLines(file) {
  const stream = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 });
  let tail = [];
  let tailLength = 0;
  for await (const chunk of stream) {
    const parts = chunk.split('\n');
    if (parts.length > 1) {
      parts[0] = tailLength <= MAX_LINE ? tail.join('') + parts[0] : '';
      tail = [];
      tailLength = 0;
      const rest = parts.pop();
      yield parts;
      parts.length = 0;
      parts.push(rest);
    }
    tailLength += parts[0].length;
    if (tailLength <= MAX_LINE) tail.push(parts[0]);
    else tail = [];
  }
  if (tail.length) yield [tail.join('')];
}
