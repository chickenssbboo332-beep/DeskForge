// Tests for launcher-search.js: matching what you type in the quick launcher.

const test = require('node:test');
const assert = require('node:assert/strict');

const { scoreMatch, search } = require('../src/main/launcher-search');

test('better matches score higher', () => {
  const start = scoreMatch('note', 'Notepad');
  const word = scoreMatch('pad', 'Note pad');
  const inside = scoreMatch('tepa', 'Notepad');
  const letters = scoreMatch('ntpd', 'Notepad');
  assert.ok(start > word && word > inside && inside > letters && letters > 0, [start, word, inside, letters].join(' '));
});

test('no match scores zero, an empty search matches everything', () => {
  assert.equal(scoreMatch('xyz', 'Notepad'), 0);
  assert.ok(scoreMatch('', 'Anything') > 0);
  assert.ok(scoreMatch('   ', 'Anything') > 0);
});

test('matching ignores upper and lower case', () => {
  assert.equal(scoreMatch('NOTE', 'notepad'), scoreMatch('note', 'Notepad'));
});

test('search sorts by score, drops non-matches and respects the limit', () => {
  const items = [
    { title: 'Theme: Midnight', keywords: 'dark purple' },
    { title: 'Notepad' },
    { title: 'Profile: Focus' },
    { title: 'Open Settings' },
  ];
  assert.deepEqual(search(items, 'note').map((i) => i.title), ['Notepad']);
  assert.deepEqual(search(items, 'dark').map((i) => i.title), ['Theme: Midnight'], 'keywords count');
  assert.equal(search(items, '', 2).length, 2);
  assert.deepEqual(search(items, 'focus').map((i) => i.title), ['Profile: Focus']);
});

test('items with equal scores keep their original order', () => {
  const items = [{ title: 'Alpha one' }, { title: 'Alpha two' }];
  assert.deepEqual(search(items, 'alpha').map((i) => i.title), ['Alpha one', 'Alpha two']);
});
