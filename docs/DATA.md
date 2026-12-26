# The JSON output

`--json` prints everything `yearcompacted` worked out, including details the page never shows,
such as session titles. Treat it as private. With `--share`, private names are removed first.

```bash
yearcompacted --json > my.stats.json
```

Times are in milliseconds, dates are `YYYY-MM-DD` in your time zone, and lists are sorted with
the highest first. [STATS.md](STATS.md) explains what each number means.

## Top level

| Field | Type | Contents |
| --- | --- | --- |
| `generatedAt` | string | When it ran, as an ISO time |
| `range` | object | `label`, `first` and `last` active dates (or null), and `partial`: true when the history starts over a month into the range and there is nothing older |
| `totals` | object | See below |
| `tokens` | object | `input`, `output`, `cacheRead`, `cacheWrite`, `total` |
| `models` | array | Up to 6 × `{ name, messages, output }`, with full model ids |
| `modelCount`, `modelMessages` | number | Models used, and responses from all of them |
| `tools` | array | Up to 12 × `{ name, count, mcp }`; `mcp` is true for connector tools |
| `mcpServers` | array | Up to 6 × `{ name, count }` |
| `bash` | array | Up to 8 × `{ name, count }` |
| `known` | object | `tools`, `bash` and `models` again, with only well-known names. `--share` uses these |
| `slash`, `skills` | array | Up to 6 × `{ name, count }`; not on the page |
| `languages` | array | Up to 8 × `{ ext, count }`, where `count` is lines; `(other)` covers uncommon types |
| `projects` | array | Up to 8 × `{ name, prompts, sessions, activeMs, tokens }` |
| `projectCount` | number | All projects with a session in the range |
| `hours` | array | Prompts for each hour of the day, 24 numbers from midnight |
| `weekdays` | array | Prompts for each weekday, 7 numbers from Sunday; not on the page |
| `peakHour` | number or null | The busiest hour, 0 to 23 |
| `days` | object | Prompts by date, active days only |
| `streak` | object | `{ length, start, end }` |
| `busiestDay` | object or null | `{ date, prompts }` |
| `longestSession` | object or null | `{ project, title, activeMs, prompts, date }`; the title isn't on the page |
| `latestNight` | object or null | `{ time, date }`, with `time` as `HH:MM` |
| `words` | array | Up to 12 × `{ word, count }`, where `count` is prompts |
| `persona` | object | `{ title, blurb }` |
| `shared` | boolean | Only present, and true, with `--share` |

## `totals`

| Field | Contents |
| --- | --- |
| `sessions`, `prompts`, `activeDays` | Headline counts |
| `scriptedRuns` | Sessions left out because a script started them |
| `assistantMessages`, `toolCalls`, `thinkingBlocks` | Claude's responses, tool calls and thinking blocks |
| `activeMs`, `agentMs` | Time with activity in sessions and in subagents |
| `subagents` | The number on the page: the higher of the next two |
| `subagentRuns`, `subagentsSpawned` | Subagent transcripts, and calls to the Agent tool |
| `linesWritten`, `filesEdited`, `filesRead`, `commits` | Code counts |
| `webLookups`, `toolErrors`, `compactions`, `interrupts` | Event counts |
| `promptChars`, `avgPromptChars`, `longestPrompt` | Prompt length in characters, without pasted blocks |
| `please`, `thanks`, `polite`, `questions` | Prompts with a please, with a thank you, with either, and with a question mark |
| `transcriptBytes`, `transcriptsSkipped` | How much was read, and how many files couldn't be |

New fields may be added in any release. Renaming or removing one is a breaking change.
