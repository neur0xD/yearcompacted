// A made-up year of history, the same on every run. The browser tests and the README
// screenshots use it, so nothing real ever ends up in the repository.
import path from 'node:path';
import { Session, tempDir, uuid } from './fixture.mjs';

// A small seeded generator (mulberry32).
export function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PROJECTS = ['weather-app', 'weather-app', 'weather-app', 'recipe-box', 'recipe-box', 'chess-engine', 'chess-engine', 'blog', 'dotfiles'];
const PROMPTS = [
  'refactor the forecast parser', 'write tests for the forecast animation', 'why is the animation so slow on mobile',
  'please add a dark theme to the settings', 'fix the flaky tests in the parser', 'make the recipe search faster',
  'thanks, now polish the animation', 'explain how the chess opening table works', 'add an accessibility check to the settings',
  'can you simplify the forecast layout?', 'please review the search endpoint', 'polish the dark theme for the forecast',
];
const COMMANDS = ['npm test', 'npm run build', 'git status', 'git commit -m x', 'rg forecast', 'node x.mjs', 'gh pr view', 'git diff', 'npm test'];
const FILES = ['app.tsx', 'parser.ts', 'theme.css', 'README.md', 'search.ts', 'board.rs', 'screen.tsx'];
const TOOLS = ['Bash', 'Bash', 'Bash', 'Edit', 'Edit', 'Read', 'Read', 'Grep', 'Write', 'WebSearch', 'mcp__github__get_issue', 'mcp__calendar__list_events'];

export function demoHistory(year = 2026) {
  const root = tempDir();
  const next = random(7);
  const pick = (list) => list[Math.floor(next() * list.length)];
  for (let day = 12; day < 355; day++) {
    const date = new Date(year, 0, day);
    const weekend = date.getDay() % 6 === 0;
    const onARoll = day > 210 && day < 245;
    if (!onARoll && next() < (weekend ? 0.75 : 0.3)) continue;
    const sessions = 1 + Math.floor(next() * 2);
    for (let n = 0; n < sessions; n++) {
      const project = pick(PROJECTS);
      const folder = `-home-sam-${project}`;
      const model = next() < 0.65 ? 'claude-opus-5-5' : next() < 0.7 ? 'claude-sonnet-5' : 'claude-haiku-4-5-20251001';
      const s = new Session(`${day}-${n}`, { cwd: `/home/sam/${project}` });
      let minute = Math.floor((8 + next() * 7 + (next() < 0.35 ? 6 : 0) + (next() < 0.03 ? 5 : 0)) * 60);
      const at = () => new Date(year, 0, day, 0, minute).toISOString();
      const usage = () => ({ input_tokens: 900, output_tokens: 400 + Math.floor(next() * 1800), cache_read_input_tokens: 60000 + Math.floor(next() * 90000), cache_creation_input_tokens: 4000 });
      for (let p = 2 + Math.floor(next() * 7); p > 0; p--) {
        s.prompt(at(), pick(PROMPTS));
        for (let c = 2 + Math.floor(next() * 6); c > 0; c--) {
          minute += 1 + Math.floor(next() * 2);
          const name = pick(TOOLS);
          const file_path = `/home/sam/${project}/${pick(FILES)}`;
          const lines = 'x\n'.repeat(1 + Math.floor(next() * 40));
          const input = name === 'Bash' ? { command: pick(COMMANDS) } : name === 'Edit' ? { file_path, new_string: lines } : name === 'Write' ? { file_path, content: lines } : { file_path };
          s.tool(at(), name, input, { model, usage: usage(), error: next() < 0.03 });
        }
        minute += 2;
      }
      if (next() < 0.25) {
        s.tool(at(), 'Agent', { prompt: 'x' }, { model, usage: usage() });
        const helper = new Session(`agent-${day}-${n}`, { cwd: `/home/sam/${project}` });
        for (let m = 0; m < 40; m += 4) helper.reply(new Date(year, 0, day, 0, minute + m).toISOString(), undefined, { model, usage: usage() });
        helper.write(root, { project: folder, file: path.join(s.id, 'subagents', `agent-${uuid(`${day}-${n}`).slice(0, 8)}.jsonl`) });
      }
      s.write(root, { project: folder });
    }
  }
  return root;
}
