---
name: year-in-review
description: Build a year in review of the user's Claude Code usage from their local history
argument-hint: "[--share] [--year yyyy | --days n | --all]"
disable-model-invocation: true
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/scripts/yearcompacted.mjs" *)
---

Run this command with a timeout of 600000 ms. A large history can take a minute or
more. If it is moved to the background, wait for it to finish.

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/yearcompacted.mjs" $ARGUMENTS
```

The options above come from the user. If they are plain words instead of options, work
out which options they mean (for example "last month" is `--days 30`). Never run it with
`--json`, which would print private details into this conversation. If the user passed
`--json`, leave it out and tell them to run that in their own terminal.

The script reads the transcripts on this machine, writes an HTML page to `~/yearcompacted/`
and opens it. It makes no network requests.

- If it succeeds, tell the user in two or three lines: the persona, the headline
  numbers and where the page is. Don't open or read the page yourself.
- If `node` is missing or older than 18.3, say that this plugin needs Node.js 18.3 or
  newer from https://nodejs.org and stop. Don't install anything.
- If it can't write to `~/yearcompacted/`, run it again with `--out` and a path in the
  system's temporary folder, never inside the current project. Tell the user where it is.
- For any other error, pass on the message it printed.
