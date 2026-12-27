# How it works

There is no build step and there are no dependencies.

| File | Job |
| --- | --- |
| `scripts/yearcompacted.mjs` | The command: reads options, checks the output path, prints messages, opens the page |
| `src/files.mjs` | Finds transcripts, decides their order, reads them line by line |
| `src/collect.mjs` | Goes through every record and builds the stats object |
| `src/text.mjs` | Works out what a person typed, which words count, and what a shell command ran |
| `src/known.mjs` | Lists of tools, commands, file types and models that can't identify anyone |
| `src/persona.mjs` | Picks the persona |
| `src/page.mjs` | Cuts the stats down to what the page needs, applies `--share`, fills in the template |
| `src/template.html` | The page: styles, slides and player |
| `skills/year-in-review/SKILL.md` | The plugin's slash command |
| `.claude-plugin/` | Plugin and marketplace manifests |
| `test/` | Tests, builders for made-up transcripts, and a small Chrome driver |
| `dev/screenshots.mjs` | Takes the pictures in the README |

## From transcripts to page

1. The command works out the range and makes sure it can write the page.
2. `listTranscripts()` lists every `.jsonl` file. `collect()` reads them one at a time and
   returns one plain object, described in [DATA.md](DATA.md).
3. With `--share`, `shareable()` removes private names.
4. `pageData()` keeps only what the slides show, and `renderPage()` puts that into the template
   in place of `/*__DATA__*/null`.
5. In the browser, the page builds its slides from that object. It loads nothing else.

## What it expects in a transcript

Claude Code keeps one folder per project, with one `.jsonl` file per session and subagent
transcripts in deeper folders. Each line is a JSON record. These are the ones used:

| Record | What is read |
| --- | --- |
| `user` | Prompts and tool results. `isMeta`, `isSidechain`, `isCompactSummary`, `isVisibleInTranscriptOnly`, `turnOrigin` and `origin.kind` show whether a person typed it |
| `attachment` with `queued_command` | Prompts typed while Claude was busy |
| `assistant` | `message.id`, `model`, `usage`, and the `tool_use` and `thinking` blocks |
| `system` with `compact_boundary` | Compactions |
| `custom-title`, `ai-title`, `summary` | The session title |

`uuid`, `timestamp`, `cwd`, `entrypoint` and `sessionId` are read from any of them. Everything
else is ignored, and lines that aren't valid JSON are skipped. The format isn't a published
interface, so expect to adjust this now and then.

## Details that are easy to break

- **Forks copy history.** A forked session starts with the original's records, ids and times
  included. In one real history, 71% of session records were copies. `seenRecords` skips them
  before they touch anything.
- **Originals go first.** Whichever file is read first gets the credit. The first record of a
  fork still names the original session, and that is how `ownsFirstRecord()` tells them apart.
- **One response, several records.** Claude Code writes a record per content block and repeats
  the usage each time. Tokens are taken once per `message.id`, from the last record.
- **Split on `\n` only.** Node's `readline` also splits on U+2028, which is legal inside JSON
  strings and would cut records in half.
- **Errors take things back.** A write or commit counts when it is called. If its result is an
  error, the function stored in `pending` undoes it.
- **Regular expressions run on untrusted text.** Commands can be very long. Avoid patterns that
  can match the same text in two ways; a test guards against runaway ones.

## Privacy rules in the code

- The page contains only what its slides show, because anyone who gets the file can read the
  source. Add a field to `pageData()` only when a slide uses it.
- Anything that could name a project, person, client or internal system must be removed in
  `shareable()`. Names are checked against the lists in `src/known.mjs`, so something new is left
  out until it is added there. The tests fail if known private names get through.
- Pictures of cards leave private names out unless the viewer ticks a box. In a slide, wrap such a
  name in `own(html, stand-in)`. In a list, give `rank()` a function that returns the stand-in.
  `pageData()` marks tools, commands and models that aren't well known with `own: true`.
- The last slide and its summary never use project names, words or connector names.
- Everything from the data goes through `esc()` before it is put on the page. A content
  security policy blocks all network access. The social buttons open a site in a new tab, with one
  fixed sentence in the address.
- Pages are written with permissions that keep other users of the computer out (not on Windows).

## Pictures of cards

`picture()` in `src/template.html` lays a copy of the slide out off screen, asks the browser where
everything landed, and paints that onto a canvas. It only knows what the slides use: backgrounds,
rounded corners, text and the two blurred circles. If a slide needs something else, such as a
border or a shadow, add it to `paint()` too. `zip()` and `pdf()` write the files for **Save all cards**.

## Changing things

**Add a slide.** Add a function to `slides` in `src/template.html`. Return HTML, or `null` when
there is nothing to show. For example, for a new `slash` field in `pageData()`:

```js
() => {
  if (!D.slash.length) return null;
  return `<div class="kicker">Slash commands</div>
    <h2>Your favourite: <span class="accent">${own(esc(D.slash[0].name), 'a command')}</span></h2>
    ${rank(D.slash, (s) => s.count, (s) => s.name, (s) => fmt(s.count), (s, i) => `Command ${i + 1}`)}`;
},
```

`rank()` draws a ranked list, `stat()` a tile and `count()` a number that counts up. `fmt()`
shortens big numbers, `dur()` formats a time, and `plural()` and `w()` pick singular or plural.

**Add a number.** Count it in `src/collect.mjs`, then describe it in [STATS.md](STATS.md) and
[DATA.md](DATA.md).

**Add a persona.** Add a line to `candidates` in `src/persona.mjs`. Keep scores between 0 and 1.

**Change the look.** Colours are in `themes`, and `HOLD` sets how long a slide stays. Small text
needs enough contrast on the background (a test checks the colours), and sizes are relative to the card (`cqw`, `cqh`).
