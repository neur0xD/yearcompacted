// Names that can't identify anyone. In share mode, and in the copied summary, a name that
// isn't here is left out, because it could belong to a client, a company or a private script.

const list = (s) => new Set(s.trim().split(/\s+/));

export const KNOWN_TOOLS = list(`
  Agent AskUserQuestion Bash BashOutput CronCreate CronDelete CronList Edit EnterPlanMode EnterWorktree ExitPlanMode
  ExitWorktree Glob Grep KillBash KillShell ListAgents ListMcpResourcesTool ListPlugins ListSkills LS LSP Monitor MultiEdit NotebookEdit NotebookRead
  PowerShell PushNotification Read ReadMcpResourceDirTool ReadMcpResourceTool RemoteTrigger ReportFindings ScheduleWakeup SearchPlugins SearchSkills SendMessage SendUserFile Skill SlashCommand
  StructuredOutput Task TaskCreate TaskGet TaskList TaskOutput TaskStop TaskUpdate TeamCreate TeamDelete TodoRead TodoWrite ToolSearch
  WebFetch WebSearch Workflow Write`);

export const KNOWN_COMMANDS = list(`
  awk aws az bash brew bun bunx cargo cat chmod cmake cp curl date deno df diff docker docker-compose dotnet du echo
  env esbuild eslint ffmpeg file find gcc gcloud gh git go gradle grep head helm java javac jest jq kill kubectl ls lsof
  make mkdir mv mvn mypy mysql next node npm npx perl php pip pip3 pkill playwright pnpm poetry prettier printf ps psql
  pwd pytest python python3 rails rake rg rm rsync ruby ruff rustc scp sed seq sh sleep sort sqlite3 ssh stat swift tail
  tar tee terraform test touch tr tree tsc tsx uniq unzip uv uvx vite vitest wait wc wget which xargs xcodebuild xcrun
  yarn zip zsh Get-ChildItem Get-Content Select-String Set-Location`);

const KNOWN_TYPES = list(`
  .astro .bash .bat .c .cc .cfg .cjs .clj .cmake .conf .cpp .cs .css .csv .cts .cu .dart .diff .dockerfile .ejs .elm
  .erl .ex .exs .fish .fs .gd .glsl .go .gql .gradle .graphql .groovy .h .hbs .hcl .hh .hpp .hrl .hs .htm .html .ini
  .ipynb .java .jl .js .json .json5 .jsonc .jsonl .jsx .kt .kts .less .lock .log .lua .m .md .mdx .metal .mjs .mk .ml
  .mm .mts .nim .nix .patch .php .pl .plist .prisma .properties .proto .ps1 .pug .py .pyi .r .rb .rs .rst .sass .scala
  .scss .sh .sol .sql .svelte .svg .swift .tcl .tex .tf .tfvars .toml .ts .tsv .tsx .txt .v .vb .vue .wat .wgsl .xml
  .yaml .yml .zig .zsh`);

export const OTHER_TYPE = '(other)';
export function fileType(file) {
  const ext = file.match(/\.[^./\\]+$/)?.[0].toLowerCase();
  return KNOWN_TYPES.has(ext) ? ext : OTHER_TYPE;
}

// Bedrock and Google Cloud write the same models as "us.anthropic.claude-…-v1:0" and "claude-…@20250929".
export const modelId = (id) =>
  id.replace(/^(?:[a-z]{2,6}\.)?anthropic\.(?=claude-)/, '').replace(/^(claude-.*?)-v\d(?::\d)?$/, '$1').replace(/^(claude-.*)@(\d{8})$/, '$1-$2');

export const isKnownModel = (id) =>
  /^claude-(?:(?:opus|sonnet|haiku|fable|mythos|instant)|\d(?:-\d)?-(?:opus|sonnet|haiku|instant)|\d(?=-|\.|$))(?:[-.]\d{1,8})*(?:-latest)?(?:\[\w{1,4}\])?$/.test(id);
