# What the numbers mean

Every number comes from the transcripts Claude Code keeps on your machine. This page defines
each one, including where it is only approximate.

## What counts

**Range.** A record counts when its time falls inside the range. Days, hours and years use your
computer's time zone. `--days 7` means today and the six days before it.

**Sessions and subagents.** Each file directly inside a project's folder is a session. Files
deeper down, or named `agent-*.jsonl`, belong to subagents. Tokens, tool calls and lines count
from both. Prompts, streaks, hours of the day and words come from sessions only.

**Copied history.** When you resume or fork a session, Claude Code can copy the earlier records
into a new file. Each record counts once, by its id. The original session gets the credit, and
the fork gets only what was new.

**Scripted runs.** Prompts sent by `claude -p` or the Agent SDK have an entry point that starts
with `sdk-`. They aren't counted, because nobody typed them. A session with only such prompts
adds its tokens, tool calls and lines, but not its time or subagents, and isn't counted as a
session. Some
third-party apps built on the Agent SDK look the same. If you use one, add `--include-scripted`.

## Headline numbers

| Number | Meaning |
| --- | --- |
| Sessions | Sessions with at least one prompt or response in the range. |
| Prompts | Messages you typed, including slash commands, images sent alone, and messages sent while Claude was busy. Automatic messages, `!` shell commands and interruptions are left out. |
| Active days | Days with at least one prompt. |
| Hours in session | The time between neighbouring records, added up, leaving out gaps of five minutes or more. It includes Claude working alone, and sessions running side by side each add their own time. |
| Messages | Responses from Claude, including subagents. |
| Tool calls | Every tool Claude used, including subagents. |

## Rhythm and consistency

| Number | Meaning |
| --- | --- |
| Busiest hour | The hour of the day with the most prompts. 5am to 11am makes you an early riser, noon to 5pm an afternoon regular, 6pm to 9pm on the evening shift, and anything else a night owl. |
| Latest night | Of the prompts sent between midnight and 5am, the one latest on the clock. |
| Longest streak | The most days in a row with at least one prompt. |
| Activity map | One square per day, shaded against your own typical day. The busiest 5% or so get the accent colour. It shows up to 371 days. |

## Projects

A project is the folder a session started in. Claude Code worktrees count as part of their
repository. Two projects with the same folder name also show the folder above, as in
`work/api`. Your home folder is shown as `home`, so your username doesn't appear.

Projects are ranked by prompts, then by time.

## Tools and shell commands

| Number | Meaning |
| --- | --- |
| Top tools | Calls by tool. Connector tools are listed by their short name. |
| Errors | Tool calls that came back with an error. |
| Connectors | Calls by connector (MCP server). Connectors named only by a generated id are left out. |
| Shell commands | The first program in each Bash or PowerShell call, after skipping `cd`, `source`, `export`, comments, variable settings, `sudo`, `timeout` and similar. Calls too tangled to read safely are left out. The rest of a chain or pipe isn't counted. |
| Times git commit ran | Shell calls that include `git commit` and didn't return an error. Several commits in one call count once. |
| Web visits | Web searches plus page fetches. |

## Tokens and models

| Number | Meaning |
| --- | --- |
| Tokens | Input, output, cache reads and cache writes together, counted once per response. Cache reads usually make up most of it. |
| Written by Claude | Output tokens. |
| Served from cache | Cache reads as a share of all input. |
| Novels | Output tokens divided by 120,000, roughly one novel. |
| Models | Each model's share of responses. The number of models counts every one you used. |
| Stopped to think | Thinking blocks in responses. |

There is no cost estimate. Prices depend on your plan, the model and the date, so a figure
would often be wrong.

## Code

| Number | Meaning |
| --- | --- |
| Lines | Lines in files Claude wrote, plus lines in the new text of its edits. Failed calls are left out. An edit includes any unchanged lines it repeats, a rewrite counts again, and deletions aren't subtracted. |
| Files | Different files Claude wrote or edited. |
| File types | Lines by file extension, for common file types. Everything else is grouped as `(other)` and isn't on the page. |

Files that shell commands create or change aren't counted.

## Subagents

| Number | Meaning |
| --- | --- |
| Subagents | Subagent transcripts, or calls to the Agent tool, whichever is higher. |
| Agent-hours | Time with activity in subagent transcripts, measured like hours in session. Agents working side by side each add their own time. |
| Compactions | Times a conversation was compacted, automatically or by you. |

## Words

A word counts once per prompt, and is listed only if it appears in at least three prompts
across two sessions or days. The slide needs five such words.

Left out are common words in several languages, pasted blocks, code, and any token that looks
like a link, path, address, identifier or key. A line that mentions a password,
secret, key or similar is skipped whole, and so is one that gives a value for a token, login,
username or PIN, such as "the token is …". If the value could be on the next line, that line is
skipped too. These checks know common words in a few languages, so they are a safety net and not
a guarantee: look at your words before you send anyone a page made without `--share`.
Only the first 4,000 characters of a
prompt are read.

"Please or thanks" is the number of prompts with either. It only knows the English words.

## Persona

With fewer than 20 prompts or 50 tool calls you are **The Newcomer**. Otherwise each persona
gets a score, and the highest wins.

| Persona | Score | Highest possible |
| --- | --- | --- |
| The Orchestrator | Subagents per session, divided by 6 | 1 |
| The Night Shift | Share of prompts from 10pm to 5am × 2.2 | 1 |
| The Dawn Patrol | Share of prompts from 5am to 9am × 3 | 1 |
| The Shell Whisperer | Share of tool calls that are shell commands × 1.3 | 1 |
| The Relentless Refactorer | Share that are writes or edits × 2.2 | 1 |
| The Detective | Share that are reads or searches × 1.7 | 1 |
| The Streak Keeper | Longest streak ÷ 45 × 0.9, from 7 days | 0.8 |
| The Polymath | Projects ÷ 40 × 0.9, from 8 projects | 0.8 |

The weights are a judgement call, not a measurement. They live in
[`src/persona.mjs`](../src/persona.mjs).

## Known limits

- Only transcripts still on this machine count.
- The transcript format isn't a published interface. If Claude Code changes it, a number may
  drop to zero until `yearcompacted` catches up.
- When Claude itself runs `claude -p` inside a session, the transcript doesn't say so, and that
  prompt counts as typed.
- If you fork a fork, and the files' creation dates were lost in a restore or a move to another
  computer, a session in the middle may not be counted. Prompts and tokens stay right.
- Files last changed before the range starts are skipped without being read.
- Files that can't be read are skipped, and the command says how many.
