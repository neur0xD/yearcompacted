import test from 'node:test';
import assert from 'node:assert/strict';
import { fileType, isKnownModel, modelId } from '../src/known.mjs';
import { isGitCommit, promptWords, readPrompt, shellCommand } from '../src/text.mjs';

test('shellCommand', () => {
  const cases = {
    'npm test': 'npm',
    'cd /w/proj && npm test': 'npm',
    'cd /w/proj\nnpm test': 'npm',
    'cd a && cd "b c"; npm test': 'npm',
    'cd a': null,
    '# run it\nnpm test': 'npm',
    '(cd x && npm test)': 'npm',
    'FOO=1 BAR="a b" npm test': 'npm',
    'API_KEY="alpha bravosecret" curl x': 'curl',
    "TOKEN='a b' curl x": 'curl',
    'A=$(cat my secretfile) curl x': 'curl',
    'RESP="$(curl -s "https://x.test" -H "Authorization: Bearer abc")"; echo "$RESP"': null,
    'V="$(op read "Client Globex Vault")" curl x': null,
    'cd "$(f "a && b c")" && x': null,
    'cd $(git rev-parse --show-toplevel) && npm t': 'npm',
    'cd a 2>/dev/null && npm t': 'npm',
    'cd a || exit 1\nnpm t': 'npm',
    'export A=b C="d e" && npm test': 'npm',
    'source venv/bin/activate && python x': 'python',
    '. venv/bin/activate >/dev/null 2>&1; python x': 'python',
    'set -euo pipefail\nnpm t': 'npm',
    'env -u FOO npm t': 'npm',
    'time -p npm t': 'npm',
    'timeout --signal KILL 60 npm t': 'npm',
    'timeout $T npm t': 'npm',
    'sudo -Hu jane rm x': 'rm',
    'sudo -uroot npm t': 'npm',
    'sudo -l -U janedoe': null,
    'sudo --other-user janedoe -l': null,
    'cd a >>log 2>&1 && npm t': 'npm',
    'sudo -A -p "enter pass for acme" ls': 'ls',
    'A="unclosed secret curl x': null,
    'sudo -u jane rm x': 'rm',
    'timeout 60 npm test': 'npm',
    'timeout -k 5 60 npm test': 'npm',
    '/usr/local/bin/rg foo': 'rg',
    './scripts/run.sh --x': 'run.sh',
    'C:\\tools\\git.exe status': 'git',
    'ls|wc': 'ls',
    'CLIENTS=(globex acmecorp initech)\nfor c in x; do y; done': null,
    'A=`cat my secret` curl x': null,
    'A=1;npm test': 'npm',
    'A=b&&npm test': 'npm',
    'sudo --user jane npm t': 'npm',
    'for f in *; do echo $f; done': null,
    '"quoted program" x': null,
    '': null,
  };
  for (const [cmd, want] of Object.entries(cases)) assert.equal(shellCommand(cmd), want, cmd);
  assert.equal(shellCommand(undefined), null);
});

test('isGitCommit', () => {
  for (const yes of ['git commit -m x', 'git -C /repo commit', 'git -c user.name="A B" commit', 'npm test && git commit -am x', 'GIT_AUTHOR_DATE=x git --no-pager commit']) {
    assert.ok(isGitCommit(yes), yes);
  }
  for (const no of ['git commit-graph write', 'git commit --help', 'git log commit', 'git status', '', null]) assert.ok(!isGitCommit(no), String(no));
  // Must not backtrack without end on long option lists.
  const started = Date.now();
  isGitCommit(`git ${'-a --b '.repeat(2000)}x`);
  isGitCommit(`git ${'--work-tree a --git-dir --no-pager '.repeat(500)}x`);
  isGitCommit(`git ${'--git-dir '.repeat(1000)}x`);
  shellCommand(`timeout ${'-k '.repeat(1000)}x`);
  shellCommand(`sudo ${'-u --user '.repeat(400)}`);
  for (const s of ['export a=b=c', 'export a', 'source a', 'cd a 2>b', 'cd a >>b', 'source a 2>>b', 'set -e', '. $(a) ', 'sudo -u a -Hu ', 'env -u a ', 'cd "$(a)']) shellCommand(s + s.slice(s.indexOf(' ')).repeat(600) + '"');
  shellCommand(`${'A=b '.repeat(1200)}"`);
  assert.ok(Date.now() - started < 1000);
});

test('promptWords', () => {
  const words = (s) => [...promptWords(s)].sort();
  assert.deepEqual(words('Refactor the parser, please! "Parser" (again)'), ['parser', 'refactor']);
  assert.deepEqual(words('don’t doesn’t'), []);
  assert.deepEqual(words('Können wir die nächsten Änderungen prüfen'), ['können', 'nächsten', 'prüfen', 'änderungen']);
  assert.deepEqual(words("vérifier l'été"), ['vérifier', 'été']);
  assert.ok(words('исправь ошибку').includes('ошибку'));
  assert.ok(words('请修复登录页面').length > 0);
  assert.deepEqual(words('token: abcdef, parser\ngrammar'), ['grammar']);
  for (const s of [
    'the password for the staging database is hunterhorse', 'here is my password for the acme staging server, hunterhorse',
    'username/password: jane wombatkey', '`password`: velvetgoose', 'access_token: marblefox', 'accessToken: marblefox', 'pass: copperlynx',
    'the passphrase is anvil bucket candle dagger emerald falcon', '密码是天王盖地虎', 'password:correct horse battery staple', 'password=correct horse battery',
    'API_KEY hunterhorse', 'my passkey is hunterhorse', 'the token for staging is hunterhorse', 'mein Passwort ist hunterhorse', 'otp is hunterhorse', 'mdp: chevalrouge', 'my seed phrase is anvil bucket candle', 'password:\nhunterhorse',
    'login: jane', 'the secret token is hunterhorse', 'password: the password is hunterhorse', 'password for staging is hunterhorse', 'the api key is hunterhorse', 'passphrase: correct horse battery staple',
  ]) {
    assert.deepEqual(words(s), [], s);
  }
  assert.deepEqual(words('token\n\nhunterhorse'), ['token']);
  assert.deepEqual(words('here is the password\nhunterhorse\nparser'), ['parser']);
  assert.deepEqual(words('move the design token colors into tailwind theme'), ['colors', 'design', 'move', 'tailwind', 'theme', 'token']);
  assert.ok(words('please add a login form to the settings page').includes('login'));
  assert.ok(words('the tests pass now, pin eslint across packages').includes('eslint'));
  assert.deepEqual(words('请打开acme.com'), ['打开']);
  for (const s of ['请登录jane.doe的账号', '密钥sk-ant-abcdef放这里', '密码是hunterhorse']) assert.ok(words(s).every((w) => !/[a-z]/i.test(w)), s);
  assert.deepEqual(words('这个我们可以什么然后'), []);
  assert.deepEqual(words('jane@corp.com @jane src/secret.ts https://acme.test camelCase snake_case abc123 KEY=value sk-ant-abc `inline` ```block words```'), []);
});

test('readPrompt', () => {
  const kind = (content, options) => readPrompt(content, options)?.kind ?? null;
  assert.equal(kind('hello'), 'prompt');
  assert.equal(kind('<ide_opened_file>x</ide_opened_file>'), null);
  assert.equal(readPrompt('<ide_opened_file>x</ide_opened_file>why?').text, 'why?');
  assert.deepEqual(readPrompt('look <pasted_content id="a1">secret</pasted_content id="a1"> here').text.split(/\s+/), ['look', 'here']);
  assert.equal(kind('<pasted_content id="a1">x</pasted_content id="a1">'), 'prompt');
  assert.equal(kind('<some-notification>x</some-notification>'), null);
  assert.equal(kind('<some-notification>x</some-notification>', { human: true }), 'prompt');
  assert.equal(kind('<command-name>/x</command-name>'), 'slash');
  assert.equal(readPrompt('typed <command-name>x:y</command-name><command-name>/x</command-name><skill-format>true</skill-format>body').text, 'typed');
  assert.equal(kind(null), null);
  assert.equal(kind([null, 3]), null);
});

test('isKnownModel', () => {
  for (const yes of ['claude-opus-5-5', 'claude-fable-5', 'claude-sonnet-4-5-20250929', 'claude-3-5-sonnet-20241022', 'claude-3-opus-latest', 'claude-opus-4-5[1m]', 'claude-2.1']) assert.ok(isKnownModel(yes), yes);
  for (const no of ['claude-acmecorp-internal', 'claude-opus-acme', 'claude-3-acme', 'claude-', 'glm-4.6', 'my-claude-opus-5']) assert.ok(!isKnownModel(no), no);
});

test('modelId', () => {
  for (const id of ['global.anthropic.claude-sonnet-4-5-20250929-v1:0', 'anthropic.claude-sonnet-4-5-20250929-v1', 'claude-sonnet-4-5@20250929']) assert.equal(modelId(id), 'claude-sonnet-4-5-20250929');
  assert.equal(modelId('anthropic.claude-opus-5-5'), 'claude-opus-5-5');
  for (const same of ['claude-opus-5-5', 'glm-4.6', 'arn:aws:bedrock:us-east-1:123456789012:x/anthropic.claude-opus-5-5']) assert.equal(modelId(same), same);
});

test('fileType keeps ordinary types only', () => {
  assert.equal(fileType('/a/b.TS'), '.ts');
  assert.equal(fileType('C:\\a\\b.py'), '.py');
  for (const f of ['/a/layoff-list', '/a/.env', '/a/.env.acmecorp', '/a/deploy.janedoe', '/a.b/c']) assert.equal(fileType(f), '(other)');
});
