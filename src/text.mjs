// Parsing helpers: what a person typed, which words count, and what a shell command ran.

// ---------------------------------------------------------------- prompts

// Blocks Claude Code or an editor adds around what the person typed.
const INJECTED =
  /<(system-reminder|ide_opened_file|ide_selection|ide_diagnostics|artifact-view-context|local-command-caveat|local-command-stdout|local-command-stderr|bash-input|bash-stdout|bash-stderr|command-name|command-message|command-args|command-contents|task-notification)\b[^>]*>[\s\S]*?<\/\1\b[^>]*>/g;
const PASTED = /<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content\b[^>]*>/g;

// Returns null when nothing here was typed by a person, otherwise
// { kind: 'prompt' | 'slash' | 'interrupt', text, command }.
export function readPrompt(content, { human = false } = {}) {
  let raw = '';
  let hasImage = false;
  if (typeof content === 'string') raw = content;
  else if (Array.isArray(content)) {
    const parts = [];
    for (const b of content) {
      if (b?.type === 'text' && typeof b.text === 'string') parts.push(b.text);
      else if (b?.type === 'image' || b?.type === 'document') hasImage = true;
    }
    raw = parts.join('\n');
  }

  const command = raw.match(/<command-name>\s*(\/[\w:.-]+)/)?.[1] ?? null;
  // An expanded skill can carry its whole body after this tag. None of that was typed.
  const skillBody = command ? raw.indexOf('<skill-format>') : -1;
  if (skillBody >= 0) raw = raw.slice(0, skillBody);

  let text = raw.replace(INJECTED, ' ');
  const withoutPaste = text.replace(PASTED, ' ');
  const hasPaste = withoutPaste !== text;
  text = withoutPaste.trim();

  if (text.startsWith('[Request interrupted')) return { kind: 'interrupt', text: '', command: null };
  // An unknown machine-looking tag, on a record that doesn't say a person sent it.
  if (!human && /^<[a-z]+[-_][a-z_-]+[\s>]/.test(text)) return null;
  if (text || hasImage || hasPaste) return { kind: 'prompt', text, command };
  if (command) return { kind: 'slash', text: '', command };
  return null;
}

// ---------------------------------------------------------------- words

const STOP = new Set(
  `the and for that this with you can are not but have from what was will just all any its it's
  i'm use let let's get got out when how how's why then them they there here also into should would could does
  did done doing don't doesn't can't couldn't shouldn't wouldn't cannot one two three more some like make made want need now new see add only our your
  has had been being were which who whose what's who's about than too very still each other another after before over under
  such these those his her him she he's she's their well yes sure okay please thanks thank file files code
  using used way run look looks looking think know try sure thing things work works working going gonna able back same
  both while where because since instead actually already even much many most few bit lets every everything anything something nothing
  yea yeah yep nope hey right good great really maybe again next first last time give take put
  i've i'll i'd it'll we're we'll we've you're you'll you've that's there's they're isn't aren't won't didn't wasn't weren't haven't hasn't
  und der die das den dem des ein eine einen einem einer ist nicht mit auf für von wie was wir ich sie auch aus bei nach noch oder aber wenn dann
  les des une est pas que qui dans pour sur avec sont mais plus tout cette ces par nous vous ils elle être fait
  los las del una por para con como más pero sus este esta esto está son hay muy cuando donde
  não uma dos das nos isso esse essa você mais seu sua
  gli che non sono della delle nel nella questo questa come anche
  это как что для или так его еще ещё если меня надо можно`.split(/\s+/),
);

// A line that names a secret is skipped whole, because the secret can stand anywhere in it.
// Words that are also everyday work, such as "login page", only count when a value follows.
const whole = (list) => String.raw`(?<!\p{L})(?:${list})(?!\p{L})`;
const SECRET =
  whole(String.raw`pass ?words?|passwd|pswd|otp|bearer|(?:seed|recovery) phrases?|pass ?phrases?|pass ?codes?|pass ?keys?|pwd?|secrets?|credentials?|creds|(?:api|access|private|signing|encryption|license|ssh) ?keys?|passwort|kennwort|contraseñas?|mots? de passe|mdp|wachtwoord(?:en)?|senhas?|парол[ьяюией]+`) +
    '|密码|密碼|口令|密钥|密鑰|パスワード|暗証番号|비밀번호|รหัสผ่าน';
const LABEL = 'tokens?|log ?in|user ?names?|pin';
const ASSIGNED = new RegExp(
  `${whole(LABEL)}(?: (?:for|to|of|on|in|at) [^:=]*)?(?: ?[:=]| (?:is|are|was) )|${whole('pass|user|key')} ?[:=]|${whole('pass')} is `,
  'iu',
);
const VALUE_NEXT = new RegExp(`(?:${SECRET}|${whole(LABEL)})[ .:=]*$`, 'iu');
const NAMES_SECRET = new RegExp(SECRET, 'iu');

function* harmlessLines(text) {
  let skipNext = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    // "accessToken", "access_token" and "user/password" are read as separate words.
    const plain = line.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/[^\p{L}\p{M}\p{N}:=.]+/gu, ' ').trimEnd();
    const skip = skipNext || NAMES_SECRET.test(plain) || ASSIGNED.test(plain);
    // The value can also be on the line below.
    skipNext = VALUE_NEXT.test(plain);
    if (!skip) yield line;
  }
}

// Scripts written without spaces need a segmenter to find their words.
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const NO_SPACES_WORD = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{M}ー]{2,12}$/u;
const NO_SPACES_STOP = new Set(
  `这个 那个 这些 那些 我们 你们 他们 可以 什么 怎么 然后 现在 一个 一下 没有 这里 那里 就是 不是 还是 如果 因为 所以 但是 需要 进行 使用 已经 应该
  一种 時候 时候 這個 那個 我們 你們 他們 什麼 怎麼 現在 一個 沒有 這裡 需要 使用`.split(/\s+/),
);
let segmenter = null;

// The distinct words of one prompt. Anything that could be an identifier, address,
// path, link or key is dropped whole, so its pieces never reach the word list.
export function promptWords(text) {
  const out = new Set();
  const prose = text.slice(0, 4000).replace(/```[\s\S]*?(?:```|$)/g, ' ');
  const body = [...harmlessLines(prose)].join('\n').replace(/`[^`\n]*`/g, ' ');
  for (const token of body.split(/\s+/)) {
    if (!token) continue;
    const bare = token
      .replace(/^[("'“‘[*¿¡«„]+/u, '')
      .replace(/[)"'”’\].,!?;:…*»。，！？、]+$/u, '');
    if (NO_SPACES.test(bare)) {
      segmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' });
      for (const { segment } of segmenter.segment(bare)) {
        // Names, hosts and keys in Latin letters are often written right up against the text.
        if (NO_SPACES_WORD.test(segment) && !/^\p{Script=Hiragana}+$/u.test(segment) && !NO_SPACES_STOP.has(segment)) out.add(segment);
      }
      continue;
    }
    if (!/^\p{L}[\p{L}\p{M}'’]*$/u.test(bare)) continue;
    if (/\p{Ll}\p{Lu}/u.test(bare)) continue; // camelCase
    const word = bare.toLowerCase().replace(/’/g, "'").replace(/^(?:[ldnmtscj]|qu)'(?=\p{L}{3})/u, '');
    if (word.length < 3 || word.length > 20 || STOP.has(word)) continue;
    out.add(word);
  }
  return out;
}

// ---------------------------------------------------------------- shell

// Each alternative below starts differently from the others, so long commands can't make
// these patterns backtrack. test/text.test.mjs guards that.
const SUBSHELL = String.raw`\$\([^()"'${'`'}]*\)`; // a simple one; anything deeper isn't worth guessing at
const CHUNK = String.raw`(?:"(?:\\.|${SUBSHELL}|\$(?!\()|[^"\\$${'`'}])*"|'[^']*'|\\.|${SUBSHELL}|\$(?!\()|[^\s"'\\$()&|;${'`'}])`;
const VALUE = `${CHUNK}*`;
const ARG = `${CHUNK}+`;
const NEXT = String.raw`[ \t]*(?:&&|;|\n)\s*`;
// The end of a set-up command: "2>/dev/null || exit 1 &&"
const DONE = String.raw`(?:[ \t]+\d?>>?(?!>)&?${VALUE})*(?:[ \t]*\|\|[ \t]*(?:exit|return|true)(?:[ \t]+\d+)?)?${NEXT}`;
const SUDO_OPTION = String.raw`(?:-[ABbEeHiKklnPSsv]*[ugCDhpRrTtU]|--(?:user|other-user|group|chdir|host|prompt))`;
const TIMEOUT_OPTION = '(?:-[ks]|--signal|--kill-after)';
const PREFIXES = [
  /^#[^\n]*(?:\n\s*|$)/,
  /^[({]\s*/,
  new RegExp(String.raw`^cd(?:[ \t]+${ARG})?${DONE}`),
  new RegExp(String.raw`^(?:source|\.)(?:[ \t]+${ARG})+?${DONE}`),
  new RegExp(String.raw`^export(?:[ \t]+\w+(?:=${VALUE})?)+${NEXT}`),
  new RegExp(String.raw`^set(?:[ \t]+[-+\w]+)+${NEXT}`),
  new RegExp(String.raw`^(?:\w+=${VALUE}(?:[ \t]*(?:&&|;)\s*|\s+|$))+`),
  new RegExp(String.raw`^sudo\s+(?:${SUDO_OPTION}\s+${ARG}\s+|(?!${SUDO_OPTION}\s)-\S+\s+)*`),
  new RegExp(String.raw`^timeout\s+(?:${TIMEOUT_OPTION}\s+\S+\s+|(?!${TIMEOUT_OPTION}\s)-\S+\s+)*(?:\d\S*|"?\$\{?\w+\}?"?)\s+`),
  /^env\s+(?:-u\s+\w+\s+|-i\s+)*/,
  /^time\s+(?:-p\s+)?/,
  /^(?:nohup|command|exec)\s+/,
];
const SHELL_WORDS = new Set(
  'cd for while until if case do then else fi done function export set unset source declare local return exit'.split(' '),
);

// The name of the program a command line starts, or null when that isn't clear.
export function shellCommand(cmd) {
  if (typeof cmd !== 'string') return null;
  let s = cmd.slice(0, 5000).trim();
  for (let i = 0; i < 20; i++) {
    const before = s;
    for (const p of PREFIXES) s = s.replace(p, '');
    if (s === before) break;
  }
  const m = s.match(/^([A-Za-z.~/\\][\w.+/\\~:-]*)(?=\s|$|[;|&<>()])/);
  if (!m) return null;
  const head = m[1].split(/[\\/]/).pop().replace(/\.(?:exe|cmd|bat)$/i, '');
  return /^[A-Za-z]/.test(head) && !SHELL_WORDS.has(head) ? head : null;
}

const GIT_ARG = String.raw`(?:"[^"]*"|'[^']*'|[^\s"'])+`;
const GIT_COMMIT = new RegExp(
  String.raw`\bgit\s+(?:(?:-[cC]|--git-dir|--work-tree|--namespace)\s+${GIT_ARG}\s+|(?!(?:-[cC]|--git-dir|--work-tree|--namespace)\s)-[\w-]+(?:=${GIT_ARG})?\s+)*commit(?![\w-])(?!\s+(?:--help|-h|--dry-run)\b)`,
);
export const isGitCommit = (cmd) => typeof cmd === 'string' && GIT_COMMIT.test(cmd.slice(0, 20000));

// ---------------------------------------------------------------- names

export const lastSegment = (p) => p.split(/[\\/]/).filter(Boolean).pop() ?? '';

// The repository a session ran in: worktrees are folded back into it.
export const projectRoot = (cwd) =>
  cwd.replace(/[\\/]\.claude(?:[\\/]|-)worktrees(?:[\\/].*)?$/, '').replace(/[\\/]+$/, '') || cwd;

export const isHome = (dir, home) =>
  dir === home || dir === '/root' || /^(?:\/mnt)?(?:\/[a-z])?\/(?:Users|home)\/[^/]+$/i.test(dir) || /^[A-Za-z]:[\\/]Users[\\/][^\\/]+$/i.test(dir);
