// Reads Claude Code transcripts and boils them down to one stats object.
// docs/STATS.md defines every number. Keep the two in step.
import os from 'node:os';
import { listTranscripts, readLines, resolveRoot } from './files.mjs';
import { persona } from './persona.mjs';
import { KNOWN_COMMANDS, KNOWN_TOOLS, fileType, isKnownModel, modelId } from './known.mjs';
import { isGitCommit, isHome, lastSegment, projectRoot, promptWords, readPrompt, shellCommand } from './text.mjs';

const IDLE_GAP_MS = 5 * 60 * 1000; // longer gaps don't count as active time
const MIN_WORD_PROMPTS = 3; // a word needs this many prompts, over 2 sessions or days, to be listed

// Cheap check before JSON.parse: about half of all lines are types nothing here uses.
const WANTED = /"type"\s*:\s*"(?:user|assistant|system|queued_command|summary|custom-title|ai-title)"/;

const bump = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
const top = (map, n, keyName = 'name') =>
  [...map.entries()]
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, count]) => ({ [keyName]: k, count }));
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const lineCount = (s) => (typeof s === 'string' && s.length ? s.split('\n').length - (s.endsWith('\n') ? 1 : 0) : 0);
const num = (n) => (Number.isFinite(n) ? n : 0);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export async function collect({ root, from, to, label, includeScripted = false, home = os.homedir(), onProgress }) {
  const { files, unreadable } = listTranscripts(resolveRoot(root));
  const fromMs = from ? from.getTime() : -Infinity;
  const toMs = to ? to.getTime() : Infinity;

  // Resumed and forked sessions copy earlier records into a new file, ids included.
  const seenRecords = new Set();
  const seenMessages = new Set();

  const tools = new Map(); // built-in tools by name
  const mcpTools = new Map();
  const mcpServers = new Map();
  const bash = new Map();
  const slash = new Map();
  const skills = new Map();
  const langs = new Map();
  const models = new Map();
  const words = new Map(); // word -> { prompts, where, repeated }
  const projects = new Map(); // root folder -> stats
  const days = new Map(); // yyyy-mm-dd -> prompts
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  const filesEdited = new Map(); // path -> successful edits
  const filesRead = new Set();

  const t = {
    sessions: 0, scriptedRuns: 0, prompts: 0, assistantMessages: 0, toolCalls: 0,
    subagentRuns: 0, subagentsSpawned: 0, activeMs: 0, agentMs: 0, linesWritten: 0,
    commits: 0, interrupts: 0, compactions: 0, toolErrors: 0, webLookups: 0,
    thinkingBlocks: 0, promptChars: 0, please: 0, thanks: 0, polite: 0, questions: 0,
  };
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let textPrompts = 0;
  let longestPrompt = 0;
  let longestSession = null;
  let latestNight = null;
  let firstTs = Infinity;
  let lastTs = -Infinity;
  let bytes = 0;
  let skipped = unreadable;
  let older = false; // is there anything from before the range?
  let earliest = Infinity; // the first record in the range, typed or not

  function addPrompt(p, ts, s) {
    if (p.kind === 'interrupt') {
      t.interrupts++;
      return;
    }
    if (p.command) bump(slash, p.command);
    t.prompts++;
    s.prompts++;
    const date = new Date(ts);
    const day = dayKey(ts);
    bump(days, day);
    hours[date.getHours()]++;
    weekdays[date.getDay()]++;
    const minutes = date.getHours() * 60 + date.getMinutes();
    if (minutes < 5 * 60 && (!latestNight || minutes > latestNight.minutes)) latestNight = { minutes, ts };
    if (!p.text) return;

    textPrompts++;
    t.promptChars += p.text.length;
    longestPrompt = Math.max(longestPrompt, p.text.length);
    const start = p.text.slice(0, 4000);
    const please = /\b(?:please|pls)\b/i.test(start);
    const thanks = /\b(?:thanks|thank you|thx)\b/i.test(start);
    if (please) t.please++;
    if (thanks) t.thanks++;
    if (please || thanks) t.polite++;
    if (/[?？]/.test(start)) t.questions++;
    const where = `${s.index} ${day}`;
    for (const w of promptWords(p.text)) {
      const entry = words.get(w);
      if (!entry) words.set(w, { prompts: 1, where, repeated: false });
      else {
        entry.prompts++;
        if (entry.where !== where) entry.repeated = true;
      }
    }
  }

  function addToolUse(b, pending, scripted) {
    t.toolCalls++;
    const name = typeof b.name === 'string' && b.name ? b.name : 'unknown';
    const input = isObject(b.input) ? b.input : {};
    const mcp = name.match(/^mcp__(.+?)__(.+)$/);
    if (mcp) {
      // Some connectors are named by a generated id, which means nothing to a reader.
      if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(mcp[1])) bump(mcpServers, mcp[1].replace(/_/g, ' '));
      bump(mcpTools, mcp[2].replace(/^.*__/, ''));
      return;
    }
    bump(tools, name);

    if (name === 'Bash' || name === 'PowerShell') {
      const head = shellCommand(input.command);
      if (head) bump(bash, head);
      if (isGitCommit(input.command)) {
        t.commits++;
        pending.set(b.id, () => t.commits--);
      }
    } else if (name === 'Write' || name === 'Edit' || name === 'MultiEdit' || name === 'NotebookEdit') {
      let n = 0;
      if (name === 'Write') n = lineCount(input.content);
      else if (name === 'MultiEdit') for (const e of Array.isArray(input.edits) ? input.edits : []) n += lineCount(e?.new_string);
      else n = lineCount(input.new_string ?? input.new_source);
      const file = [input.file_path, input.notebook_path].find((f) => typeof f === 'string' && f);
      const type = file ? fileType(file) : null;
      t.linesWritten += n;
      if (type) bump(langs, type, n);
      if (file) bump(filesEdited, file);
      pending.set(b.id, () => {
        t.linesWritten -= n;
        if (type) bump(langs, type, -n);
        if (file) bump(filesEdited, file, -1);
      });
    } else if (name === 'Read') {
      if (typeof input.file_path === 'string') filesRead.add(input.file_path);
    } else if (name === 'Agent' || name === 'Task') t.subagentsSpawned += scripted ? 0 : 1;
    else if (name === 'WebSearch' || name === 'WebFetch') t.webLookups++;
    else if (name === 'Skill' && typeof input.skill === 'string') bump(skills, input.skill);
  }

  function addRecord(d, s, main) {
    if (d.type === 'custom-title' && typeof d.customTitle === 'string') s.title = d.customTitle;
    else if (d.type === 'ai-title' && typeof d.aiTitle === 'string') s.title ??= d.aiTitle;
    else if (d.type === 'summary' && typeof d.summary === 'string') s.title ??= d.summary;

    const queued = d.type === 'attachment' && d.attachment?.type === 'queued_command' ? d.attachment : null;
    if (!queued && d.type !== 'user' && d.type !== 'assistant' && d.type !== 'system') return;
    const ts = Date.parse(d.timestamp);
    if (ts < fromMs) older = true;
    if (!(ts >= fromMs && ts < toMs)) return;
    earliest = Math.min(earliest, ts);
    if (d.uuid) {
      if (seenRecords.has(d.uuid)) return;
      seenRecords.add(d.uuid);
    }

    // `claude -p` and SDK scripts: the work counts, but nobody typed the prompt.
    const scripted = !includeScripted && /^sdk-/.test(d.entrypoint ?? '');
    if (scripted) s.scripted = true;
    else if (d.entrypoint) s.typed = true;
    if (s.cwd === null && typeof d.cwd === 'string' && d.cwd) s.cwd = d.cwd;
    if (s.last !== null && ts > s.last && ts - s.last < IDLE_GAP_MS) s.activeMs += ts - s.last;
    if (s.first === null || ts < s.first) s.first = ts;
    if (s.last === null || ts > s.last) s.last = ts;

    if (d.type === 'system') {
      if (d.subtype === 'compact_boundary') t.compactions++;
      return;
    }

    if (d.type === 'assistant') {
      const msg = isObject(d.message) ? d.message : {};
      if (msg.model === '<synthetic>') return;
      const id = msg.id || d.uuid;
      if (seenMessages.has(id)) return;
      // One response is written as several records that repeat its usage; the last one is complete.
      const prev = s.messages.get(id);
      if (!prev) t.assistantMessages++;
      s.messages.set(id, { usage: isObject(msg.usage) ? msg.usage : prev?.usage, model: msg.model });
      for (const b of Array.isArray(msg.content) ? msg.content : []) {
        if (b?.type === 'thinking') t.thinkingBlocks++;
        else if (b?.type === 'tool_use') addToolUse(b, s.pending, scripted);
      }
      return;
    }

    const content = queued ? queued.prompt : d.message?.content;
    if (!queued && Array.isArray(content) && content.some((b) => b?.type === 'tool_result')) {
      for (const b of content) {
        if (b?.type !== 'tool_result') continue;
        if (b.is_error) {
          t.toolErrors++;
          s.pending.get(b.tool_use_id)?.(); // it failed, so take back what it claimed
        }
        s.pending.delete(b.tool_use_id);
      }
      return;
    }

    // From here on: only what a person typed.
    if (!main || scripted) return;
    if (d.isSidechain || d.isMeta || d.isCompactSummary || d.isVisibleInTranscriptOnly) return;
    if (queued) {
      if (queued.commandMode !== 'prompt' || queued.isMeta) return;
      if (queued.source_uuid) {
        if (seenRecords.has(queued.source_uuid)) return;
        seenRecords.add(queued.source_uuid);
      }
    }
    const origin = (queued ? queued.origin?.kind : null) ?? d.turnOrigin ?? d.origin?.kind;
    if (origin && origin !== 'human') return;
    const p = readPrompt(content, { human: origin === 'human' });
    if (p) addPrompt(p, ts, s);
  }

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (onProgress && i % 50 === 0) onProgress(i, files.length);
    if (f.mtimeMs < fromMs) {
      older = true;
      continue; // last written before the range, so nothing in it can count
    }
    bytes += f.size;

    const s = {
      index: i, cwd: null, title: null, scripted: false, typed: false, prompts: 0, activeMs: 0, tokens: 0,
      first: null, last: null, messages: new Map(), pending: new Map(),
    };
    try {
      for await (const lines of readLines(f.file)) {
        for (const line of lines) {
          if (!WANTED.test(line)) continue;
          let d;
          try {
            d = JSON.parse(line);
          } catch {
            continue; // cut off mid-write, or not JSON
          }
          if (isObject(d)) addRecord(d, s, f.main);
        }
      }
    } catch {
      skipped++; // keep whatever was read before the error
    }

    for (const [id, { usage, model }] of s.messages) {
      seenMessages.add(id);
      const u = usage ?? {};
      const input = num(u.input_tokens);
      const output = num(u.output_tokens);
      const cacheRead = num(u.cache_read_input_tokens);
      const cacheWrite = num(u.cache_creation_input_tokens);
      tokens.input += input;
      tokens.output += output;
      tokens.cacheRead += cacheRead;
      tokens.cacheWrite += cacheWrite;
      s.tokens += input + output + cacheRead + cacheWrite;
      if (typeof model !== 'string' || !model) continue;
      const name = modelId(model);
      const m = models.get(name) ?? { name, messages: 0, output: 0 };
      m.messages++;
      m.output += output;
      models.set(name, m);
    }

    if (s.first === null) continue; // nothing new in range
    const dir = s.cwd ? projectRoot(s.cwd) : f.folder;
    let p = projects.get(dir);
    if (!p) {
      const name = s.cwd ? (isHome(dir, home) ? 'home' : lastSegment(dir) || dir) : f.folder.replace(/^.*-/, '') || f.folder;
      projects.set(dir, (p = { dir, name, prompts: 0, sessions: 0, activeMs: 0, tokens: 0 }));
    }
    p.tokens += s.tokens;
    if (s.scripted && (f.main ? !s.prompts : !s.typed)) {
      if (f.main) t.scriptedRuns++;
      continue;
    }
    if (f.main && !s.prompts && !s.tokens) continue; // opened and closed again
    firstTs = Math.min(firstTs, s.first);
    lastTs = Math.max(lastTs, s.last);
    if (!f.main) {
      t.subagentRuns++;
      t.agentMs += s.activeMs;
      continue;
    }
    t.sessions++;
    t.activeMs += s.activeMs;
    p.sessions++;
    p.prompts += s.prompts;
    p.activeMs += s.activeMs;
    if (!longestSession || s.activeMs > longestSession.activeMs) {
      longestSession = { project: p, title: s.title, activeMs: s.activeMs, prompts: s.prompts, date: dayKey(s.first) };
    }
  }
  if (onProgress) onProgress(files.length, files.length);

  const used = [...projects.values()].filter((p) => p.sessions > 0);
  nameApart(used, home);
  const active = [...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  const allModels = [...models.values()].sort((a, b) => b.messages - a.messages);
  const knownOnly = (map, names) => new Map([...map].filter(([name]) => names.has(name)));
  const rankedTools = [
    ...top(tools, 12).map((x) => ({ ...x, mcp: false })),
    ...top(mcpTools, 12).map((x) => ({ ...x, mcp: true })),
  ].sort((a, b) => b.count - a.count);

  const data = {
    generatedAt: new Date().toISOString(),
    range: {
      label,
      first: Number.isFinite(firstTs) ? dayKey(firstTs) : null,
      last: Number.isFinite(lastTs) ? dayKey(lastTs) : null,
      // Starting well into the range with nothing older on disk usually means a clean-up.
      partial: Boolean(from) && !older && earliest - fromMs > 31 * 864e5 && Number.isFinite(firstTs) && dayKey(firstTs) === dayKey(earliest),
    },
    totals: {
      ...t,
      subagents: Math.max(t.subagentRuns, t.subagentsSpawned),
      activeDays: active.length,
      filesEdited: [...filesEdited.values()].filter((n) => n > 0).length,
      filesRead: filesRead.size,
      avgPromptChars: textPrompts ? Math.round(t.promptChars / textPrompts) : 0,
      longestPrompt,
      transcriptBytes: bytes,
      transcriptsSkipped: skipped,
    },
    tokens: { ...tokens, total: tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite },
    models: allModels.slice(0, 6),
    modelCount: allModels.length,
    modelMessages: allModels.reduce((a, m) => a + m.messages, 0),
    tools: rankedTools.slice(0, 12),
    mcpServers: top(mcpServers, 6),
    bash: top(bash, 8),
    // The same lists with only names that can't identify anyone, for --share and the summary.
    known: {
      tools: top(knownOnly(tools, KNOWN_TOOLS), 12).map((x) => ({ ...x, mcp: false })),
      bash: top(knownOnly(bash, KNOWN_COMMANDS), 8),
      models: allModels.filter((m) => isKnownModel(m.name)).slice(0, 6),
    },
    slash: top(slash, 6),
    skills: top(skills, 6),
    languages: top(langs, 8, 'ext'),
    projects: used
      .sort((a, b) => b.prompts - a.prompts || b.activeMs - a.activeMs)
      .slice(0, 8)
      .map(({ dir, ...p }) => p),
    projectCount: used.length,
    hours,
    weekdays,
    peakHour: t.prompts ? hours.indexOf(Math.max(...hours)) : null,
    days: Object.fromEntries(active),
    streak: longestStreak(active.map(([day]) => day)),
    busiestDay: active.reduce((best, [date, prompts]) => (!best || prompts > best.prompts ? { date, prompts } : best), null),
    longestSession: longestSession && { ...longestSession, project: longestSession.project.name },
    latestNight: latestNight && {
      time: `${pad(Math.floor(latestNight.minutes / 60))}:${pad(latestNight.minutes % 60)}`,
      date: dayKey(latestNight.ts),
    },
    words: [...words.entries()]
      .filter(([, w]) => w.prompts >= MIN_WORD_PROMPTS && w.repeated)
      .sort((a, b) => b[1].prompts - a[1].prompts)
      .slice(0, 12)
      .map(([word, w]) => ({ word, count: w.prompts })),
  };
  data.persona = persona(data, tools);
  return data;
}

// Two folders called "api" become "work/api" and "personal/api".
function nameApart(list, home) {
  const byName = new Map();
  for (const p of list) byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
  for (const same of byName.values()) {
    if (same.length < 2 || same[0].name === 'home') continue;
    for (const p of same) {
      const parent = p.dir.replace(/[\\/][^\\/]*$/, '');
      if (parent === p.dir || !parent) continue;
      p.name = `${isHome(parent, home) ? '~' : lastSegment(parent)}/${p.name}`;
    }
  }
}

function longestStreak(sortedDays) {
  let best = { length: 0, start: null, end: null };
  let run = 0;
  let start = null;
  let prev = null;
  for (const day of sortedDays) {
    const at = Date.parse(`${day}T00:00:00Z`); // UTC, so clock changes can't stretch a day
    if (prev !== null && at - prev === 864e5) run++;
    else {
      run = 1;
      start = day;
    }
    if (run > best.length) best = { length: run, start, end: day };
    prev = at;
  }
  return best;
}
