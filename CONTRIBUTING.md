# Contributing

Bug reports and pull requests are welcome. There is nothing to install: clone the repository
and use Node.js 18.3 or newer.

Run the tests:

```bash
npm test
```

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
  `--days 7`.

## Releasing

1. Set the same new version in `package.json` and `.claude-plugin/plugin.json`. A test checks
   that they match. Plugin users only get an update when the version changes.
2. Add the release to [CHANGELOG.md](CHANGELOG.md).
3. Run `npm test` and `claude plugin validate . --strict`.
4. Check what would be published with `npm pack --dry-run`.
5. Commit, tag it (`git tag v0.1.0`), push the commit and tag, and run `npm publish`.

Before the first public release, also turn on private vulnerability reporting in the
repository's security settings. The link in [SECURITY.md](SECURITY.md) needs it.
