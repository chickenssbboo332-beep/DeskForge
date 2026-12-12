// Tests for helper-process.js, using a tiny Node.js program as the helper.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createHelper } = require('../src/main/helper-process');

// A pretend helper: answers "get" with a song, "slow" never, "crash" by exiting,
// "bad" with junk and "fail" with an error. It counts how often it was started.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskforge-helper-'));
const startsFile = path.join(dir, 'starts.txt');
const script = path.join(dir, 'fake-helper.js');
fs.writeFileSync(
  script,
  `
const fs = require('fs');
fs.appendFileSync(${JSON.stringify(startsFile)}, 'x');
let n = 0;
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
  n++;
  if (line === 'get') console.log(JSON.stringify({ ok: true, value: { title: 'Song ' + n } }));
  else if (line === 'none') console.log(JSON.stringify({ ok: true }));
  else if (line === 'fail') console.log(JSON.stringify({ ok: false, error: 'no music' }));
  else if (line === 'bad') console.log('this is not json');
  else if (line === 'crash') process.exit(1);
  // "slow": never answer
});
`
);

const starts = () => (fs.existsSync(startsFile) ? fs.readFileSync(startsFile, 'utf8').length : 0);
const make = (options = {}) =>
  createHelper({ command: process.execPath, args: [script], timeoutMs: 1500, ...options });

test('one helper answers many requests, in order', async () => {
  const before = starts();
  const helper = make();
  const answers = await Promise.all([helper.request('get'), helper.request('get'), helper.request('get')]);
  assert.deepEqual(answers.map((a) => a.title), ['Song 1', 'Song 2', 'Song 3']);
  assert.equal(starts() - before, 1, 'started only once');
  assert.equal(await helper.request('none'), null, 'a missing value becomes null');
  helper.stop();
});

test('errors, junk and timeouts are reported, and the helper recovers', async () => {
  const helper = make();
  await assert.rejects(helper.request('fail'), /no music/);
  await assert.rejects(helper.request('bad'), /something odd/);
  await assert.rejects(helper.request('slow'), /too long/);
  assert.equal((await helper.request('get')).title, 'Song 1', 'a fresh helper after the timeout');
  helper.stop();
});

test('a crashed helper is restarted on the next request', async () => {
  const helper = make();
  await assert.rejects(helper.request('crash'), /stopped unexpectedly/);
  assert.equal((await helper.request('get')).title, 'Song 1');
  helper.stop();
});

test('a helper that keeps crashing is left alone for a while', async () => {
  const helper = make({ maxRestarts: 2 });
  await assert.rejects(helper.request('crash'));
  await assert.rejects(helper.request('crash'));
  await assert.rejects(helper.request('get'), /giving it a rest/);
  helper.stop();
});

test('the helper stops by itself when nobody asks for a while', async () => {
  const helper = make({ idleMs: 200 });
  await helper.request('get');
  assert.equal(helper.isRunning(), true);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(helper.isRunning(), false);
});

test('a missing helper program gives an error, not a hang', async () => {
  const helper = createHelper({ command: path.join(dir, 'does-not-exist'), timeoutMs: 1500 });
  await assert.rejects(helper.request('get'));
  helper.stop();
});
