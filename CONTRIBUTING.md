# Contributing

Bug reports and pull requests are welcome. There is nothing to install: clone the repository
and use Node.js 18.3 or newer.

Run the tests:

```bash
npm test
```

Some of them open the page in a real Chrome. They need Node.js 22 or newer, and are skipped if
there is no Chrome. If yours is somewhere unusual, set `CHROME_PATH` to its program file.
`npm run coverage` shows which lines the tests miss, and fails if too many do.

On GitHub the same tests run on Linux, macOS and Windows, with the oldest supported Node.js and
two current versions.

Try your change on your own history:

```bash
node scripts/yearcompacted.mjs --days 7
```

## Ground rules

- **Never commit or attach real history.** That covers transcripts, generated pages, `--json`
  output and screenshots of your own page. Tests build made-up transcripts with
  [`test/fixture.mjs`](test/fixture.mjs).
- No dependencies and no network requests.
- Read the privacy rules in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before you add
  anything to the page.
- When a number changes, update [docs/STATS.md](docs/STATS.md) and add a test.
- When you change the page, look at it on a phone-sized screen, in a short wide window and with
  `--days 7`. Then run `npm run screenshots` to update the pictures in the README. They come from
  a made-up year in [`test/demo.mjs`](test/demo.mjs).

## Releasing

1. Set the same new version in `package.json` and `.claude-plugin/plugin.json`. A test checks
   that they match. Plugin users only get an update when the version changes.
2. Add the release to [CHANGELOG.md](CHANGELOG.md), with its date.
3. Commit and push, and wait for the checks on GitHub to pass.
4. Publish a GitHub release with the tag `v` and the version, like `v0.1.0`. The
   [release workflow](.github/workflows/release.yml) runs the tests again and publishes to npm.

### Once, for the first release

1. Make the repository public. In its security settings, turn on private vulnerability
   reporting. The link in [SECURITY.md](SECURITY.md) needs it.
2. Publish the first version by hand with `npm publish`, because npm can only trust a workflow for
   a package that exists. The release workflow sees that the version is there and leaves it alone.

### Once, for the second release

Just before you publish it on GitHub, open the package's settings on npmjs.com and add GitHub
Actions as a trusted publisher, with the workflow file name `release.yml`. Under the allowed
actions, also allow `npm publish`. Don't do this earlier: npm drops a new trusted publisher that
hasn't published anything within 2 days. If that happens, delete it, add it again and rerun the
workflow.
