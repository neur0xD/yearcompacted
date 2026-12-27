// Turns the full stats object into what the page needs, and nothing more.
// Whatever is embedded can be read by anyone who gets the file, shown on a slide or not.
import fs from 'node:fs';

const TEMPLATE = new URL('./template.html', import.meta.url);

// Removes everything that could name a project, client, colleague or internal system.
export function shareable(data) {
  return {
    ...data,
    shared: true,
    projects: [],
    words: [],
    mcpServers: [],
    skills: [],
    slash: [],
    ...data.known,
    latestNight: null,
    longestSession: data.longestSession && { ...data.longestSession, project: null, title: null },
  };
}

export function pageData(data) {
  const t = data.totals;
  const pick = (o, ...keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
  // `own` marks a name that isn't well known, so pictures of a card can leave it out.
  const mark = (list, kind, ...keys) => list.map((x) => ({ ...pick(x, ...keys), ...(!data.known[kind].some((k) => k.name === x.name) && { own: true }) }));
  return {
    range: data.range,
    shared: Boolean(data.shared),
    totals: pick(
      t, 'sessions', 'prompts', 'activeDays', 'activeMs', 'agentMs', 'assistantMessages', 'toolCalls',
      'toolErrors', 'thinkingBlocks', 'linesWritten', 'filesEdited', 'filesRead', 'commits', 'webLookups',
      'subagents', 'compactions', 'polite', 'interrupts',
    ),
    tokens: data.tokens,
    models: mark(data.models.slice(0, 4), 'models', 'name', 'messages'),
    topModel: data.known.models[0]?.name ?? null,
    modelCount: data.modelCount,
    modelMessages: data.modelMessages,
    tools: mark(data.tools.slice(0, 5), 'tools', 'name', 'count'),
    topBuiltinTool: data.known.tools[0]?.name ?? null,
    mcpServers: data.mcpServers.slice(0, 5).map((x) => x.name),
    // These two slides are left out when the list is short, so the list is too.
    bash: data.bash.length >= 3 ? mark(data.bash.slice(0, 5), 'bash', 'name', 'count') : [],
    languages: data.languages.filter((l) => l.ext.startsWith('.')).slice(0, 4),
    projects: data.projects.slice(0, 5).map((p) => pick(p, 'name', 'prompts', 'sessions', 'activeMs')),
    projectCount: data.projectCount,
    hours: data.hours,
    peakHour: data.peakHour,
    heat: heat(data.days),
    streak: data.streak,
    busiestDay: data.busiestDay,
    longestSession: data.longestSession && pick(data.longestSession, 'project', 'activeMs', 'prompts', 'date'),
    latestNight: data.latestNight,
    words: data.words.length >= 5 ? data.words.slice(0, 10) : [],
    persona: data.persona,
  };
}

// Activity per day as shades 0 to 4, relative to this person's own typical day.
export function heat(days) {
  const keys = Object.keys(days);
  if (keys.length < 2) return null;
  const sorted = Object.values(days).sort((a, b) => a - b);
  const at = (f) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))];
  const cuts = [at(0.5), at(0.75), at(0.95)];
  const utc = (key) => Date.parse(`${key}T00:00:00Z`);
  const end = utc(keys[keys.length - 1]);
  const start = Math.max(utc(keys[0]), end - 370 * 864e5);
  let levels = '';
  for (let ts = start; ts <= end; ts += 864e5) {
    const v = days[new Date(ts).toISOString().slice(0, 10)] || 0;
    levels += !v ? 0 : v > cuts[2] ? 4 : v > cuts[1] ? 3 : v > cuts[0] ? 2 : 1;
  }
  return { offset: new Date(start).getUTCDay(), levels };
}

export function renderPage(data) {
  const template = fs.readFileSync(TEMPLATE, 'utf8');
  // "<" is escaped so nothing in the data can close the script tag.
  const json = JSON.stringify(pageData(data)).replace(/</g, '\\u003c');
  return template.replace('/*__DATA__*/null', () => json);
}
