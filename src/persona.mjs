// One archetype, picked from when someone works and what they lean on most.
// Every score runs from 0 to 1 so no single trait can win just by growing with time.

const NEWCOMER = {
  title: 'The Newcomer',
  blurb: 'A few prompts in and the story is just getting started. Come back when there is more to tell.',
};

export function persona(data, tools) {
  const t = data.totals;
  if (t.prompts < 20 || t.toolCalls < 50) return NEWCOMER;

  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const share = (...names) => sum(names.map((n) => tools.get(n) ?? 0)) / t.toolCalls;
  const night = sum([...data.hours.slice(22), ...data.hours.slice(0, 5)]) / t.prompts;
  const morning = sum(data.hours.slice(5, 9)) / t.prompts;
  const streak = data.streak.length;

  const candidates = [
    [t.subagents / Math.max(t.sessions, 1) / 6, 'The Orchestrator', 'Why do it yourself when a fleet of agents can? You delegate like a conductor with a very large orchestra.'],
    [night * 2.2, 'The Night Shift', 'Your best ideas arrive after everyone else has logged off. The terminal glows; you ship.'],
    [morning * 3, 'The Dawn Patrol', 'Coffee, a clean prompt, and a head start on the rest of the world.'],
    [share('Bash', 'PowerShell') * 1.3, 'The Shell Whisperer', 'If it can be done in a terminal, you have Claude do it in a terminal. Constantly.'],
    [share('Edit', 'Write', 'MultiEdit', 'NotebookEdit') * 2.2, 'The Relentless Refactorer', 'No file is ever quite finished. You edit, then edit the edit.'],
    [share('Read', 'Grep', 'Glob') * 1.7, 'The Detective', 'You read everything before touching anything. The codebase has no secrets left.'],
    [streak >= 7 ? (streak / 45) * 0.9 : 0, 'The Streak Keeper', 'Day after day after day. Consistency is your whole brand.'],
    [data.projectCount >= 8 ? (data.projectCount / 40) * 0.9 : 0, 'The Polymath', 'So many projects, so many ideas, all in flight at once.'],
  ].map(([score, title, blurb]) => ({ score: Math.min(score, title === 'The Streak Keeper' || title === 'The Polymath' ? 0.8 : 1), title, blurb }));

  const best = candidates.reduce((a, b) => (b.score > a.score ? b : a));
  return { title: best.title, blurb: best.blurb };
}
