# yearcompacted

An unofficial year in review for Claude Code.

`yearcompacted` reads the history Claude Code already keeps on your machine and turns it
into a story you tap through: when you work, your longest streak, your top projects,
tools and models, how many tokens and lines went by, your word of the year, and a persona.

The name: Claude Code *compacts* a long conversation into a short summary. This does it to your year.

<p align="center">
  <img src="docs/images/start.webp" width="24%" alt="Opening slide: Your time with Claude Code, compacted">
  <img src="docs/images/numbers.webp" width="24%" alt="Headline numbers: sessions, prompts, active days and hours">
  <img src="docs/images/rhythm.webp" width="24%" alt="A bar chart of prompts by hour of the day">
  <img src="docs/images/streak.webp" width="24%" alt="Longest streak, with a calendar of active days">
  <img src="docs/images/projects.webp" width="24%" alt="Top projects, ranked by prompts">
  <img src="docs/images/words.webp" width="24%" alt="Your most used words">
  <img src="docs/images/persona.webp" width="24%" alt="Your persona: The Streak Keeper">
  <img src="docs/images/summary.webp" width="24%" alt="Summary card with a Copy summary button">
</p>

*Made-up data. Yours stays on your machine.*

- **Runs on your machine.** It makes no network requests. Neither does the page, unless you press
  one of its social buttons.
- **No dependencies.** One small Node.js script that writes one HTML file.
- **Made to be shared.** Share any card, or save them all as pictures or a PDF. Private names can
  be left out.

## Quick start

You need [Node.js](https://nodejs.org) 18.3 or newer.

```bash
npx yearcompacted
```

It reads this year's history, writes `~/yearcompacted/yearcompacted-<year>.html` and opens it. A
large history takes a while: about 30 seconds for 14 GB on a recent Mac.

To run it from a copy of this repository instead:

```bash
node scripts/yearcompacted.mjs
```

### In Claude Code

`yearcompacted` is also a Claude Code plugin. Add it from inside Claude Code:

```text
/plugin marketplace add neur0xD/yearcompacted
/plugin install yearcompacted@yearcompacted
```

Then run `/yearcompacted:year-in-review`, with any of the options below except `--json`, which
would print private details into the conversation. The short form `/year-in-review` works too if
nothing else uses that name. The plugin also needs Node.js 18.3 or newer.

## Before you start: how far back it can see

**Claude Code deletes old transcripts, by default after 30 days.** `yearcompacted` can only
count what is still there, so your first year in review may cover just the last month.
The opening slide shows the dates it really covers. (Recent versions keep sessions from the
Claude desktop app for longer.)

To keep more for next time, add this to `~/.claude/settings.json` (or `$CLAUDE_CONFIG_DIR/settings.json`, if you use that):

```json
{ "cleanupPeriodDays": 3650 }
```

This can't bring back anything already deleted, and transcripts take up disk space.

## Options

| Option | What it does |
| --- | --- |
| `--year <yyyy>` | One calendar year. The default is this year, or last year during January. |
| `--days <n>` | The last `n` days, today included. |
| `--all` | Everything on this machine. |
| `--share` | Leave out private names. See [Sharing](#sharing). |
| `--out <file>` | Where to write the page. The default is `~/yearcompacted/yearcompacted-<range>.html`. |
| `--json` | Print the stats as JSON and write no page. |
| `--no-open` | Don't open the page when it's done. |
| `--dir <path>` | Transcripts to read. The default is `~/.claude/projects`, or `$CLAUDE_CONFIG_DIR/projects` if that is set. |
| `--include-scripted` | Count prompts sent by scripts (`claude -p`, the Agent SDK) as yours. |
| `-h`, `--help` | Show the options. |
| `-v`, `--version` | Show the version. |

Pick one of `--year`, `--days` and `--all`. The exit code is 0 when it worked, 1 when there
was nothing to show, the history couldn't be opened or the page couldn't be written, and 2 for a
mistake in the options. A single transcript that can't be read is skipped with a message.

## Using the page

| To | Do this |
| --- | --- |
| Move on | Tap the card, press → or use the arrow button |
| Go back | Tap its left edge, press ← or use the arrow button |
| Pause or play | Use the button at the top right, or press Space |

Slides change every eight seconds. If your system asks for reduced motion, the page starts
paused and without animation. The last slide has a summary you can copy.

## Sharing

### Cards

Every card has a share button at the top right. It shows the picture first, 1080 by 1920 pixels,
and then you can:

- **Share** it with your device's own share menu, in browsers that have one for pictures
- **Save as PNG**, or copy the picture
- **Post it** on X, Bluesky, Threads or LinkedIn. These sites can't be handed a picture, so it is
  copied for you to paste into the post. Only a fixed sentence without your numbers goes into the
  link.
- **Save all cards** as PNGs in one zip file, or as a PDF with a card per page

<img src="docs/images/share.webp" width="70%" alt="The share menu, with a preview of the Top projects card and the option to hide private names">

Pictures show what the card shows, project names and your words included. Turn on **Hide private
names** to replace names with stand-ins such as "Project 1", and your words with dots. The menu says
when a card shows something private, and **Save all cards** follows the same choice.

### Pages

A normal page is meant for you. It can show:

- the folder names of your top five projects
- up to ten words you use often in prompts
- names of tools, connectors and shell commands, including your own scripts
- your working hours, busiest day and latest night

The page file holds those names even if you hide them in pictures. For a page to post or send, use
`--share`:

```bash
npx yearcompacted --share
```

That leaves out projects, words, connectors, connector tools, unfamiliar shell commands,
names of tools and models it doesn't recognise, and your latest night. What remains is counts,
dates, hours of the day, and the names of built-in tools, common commands, common file types
and Claude models, plus your persona.

**Copy summary** on the last slide never includes project names, words, connector tools or
model names it doesn't recognise, with or without `--share`.

Two things worth knowing:

- The word list drops anything that looks like a key, address, path or link, and a word must
  appear in at least three prompts across two sessions or days. A name or an ordinary word you
  repeat can still show up, so look before you share a normal page.
- `yearcompacted` itself sends nothing anywhere. When you run it as a plugin, Claude sees the few
  lines it prints (totals, persona and file path), but not the page or your transcripts.

## Good to know about the numbers

- **Hours in session** is time with activity, and includes Claude working while you were away.
  It is not time at the keyboard.
- **Prompts** are what you typed. Scripts, subagents and automatic messages are left out.
- **Lines written** is everything in Claude's successful writes and edits. Rewriting a file
  counts again, and deletions aren't subtracted.
- Resumed and forked sessions copy their earlier history. It is counted once.

[docs/STATS.md](docs/STATS.md) defines every number.

## Troubleshooting

**"No Claude Code history found"**: your history is somewhere else. Pass its folder with `--dir`.

**"No Claude Code sessions found"**: there is history, but none in that range. Try `--all`. If
everything you do runs through scripts or an app built on the Agent SDK, add `--include-scripted`.

**"Can't write ..."**: choose another place with `--out`.

**The numbers look low**: see [how far back it can see](#before-you-start-how-far-back-it-can-see).
Only this machine's history is read.

**The page didn't open**: open the printed path yourself. On Linux, opening it needs `xdg-open`.

Still stuck? [Open an issue](https://github.com/neur0xD/yearcompacted/issues), but **don't attach
your page, `--json` output or transcripts**. They hold private details.

## More documentation

- [docs/STATS.md](docs/STATS.md): what every number means and how the persona is chosen
- [docs/DATA.md](docs/DATA.md): the `--json` output, field by field
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code works
- [CONTRIBUTING.md](CONTRIBUTING.md): how to change, test and release it
- [SECURITY.md](SECURITY.md): how to report a security problem

## License and trademarks

[MIT](LICENSE).

This is an unofficial community project. It is not affiliated with, endorsed by or sponsored
by Anthropic or Spotify. Claude and Claude Code are trademarks of Anthropic.
