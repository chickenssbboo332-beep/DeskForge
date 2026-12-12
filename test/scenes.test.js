// Tests for startup scenes (scenes.js).

const test = require('node:test');
const assert = require('node:assert/strict');

const { exeNameFor, normalizeScene, normalizeScenes, findWindowFor } = require('../src/main/scenes');
const { normalizeSettings } = require('../src/main/settings-schema');

const LAYOUTS = ['halves', 'thirds'];

test('scenes: the program name Windows reports, from a path or shortcut', () => {
  assert.equal(exeNameFor('C:\\Program Files\\Mozilla Firefox\\firefox.exe'), 'firefox');
  assert.equal(exeNameFor('C:\\Users\\me\\Desktop\\Spotify.lnk'), 'spotify');
  assert.equal(exeNameFor('notepad.exe'), 'notepad');
  // A web link could open in any browser window, so it has no name.
  assert.equal(exeNameFor('https://example.com'), null);
  assert.equal(exeNameFor(''), null);
});

test('scenes: saved scenes are checked and repaired', () => {
  const scene = normalizeScene(
    {
      id: 'study',
      name: '  Study  ',
      layout: 'spiral',
      apps: [
        { target: 'C:\\code.exe', zone: 1 },
        { name: 'Notes', target: 'C:\\notes.exe', zone: 99 },
        { target: '' },
        'junk',
      ],
    },
    LAYOUTS
  );
  assert.equal(scene.name, 'Study');
  assert.equal(scene.layout, 'halves'); // unknown layout -> the first one
  assert.deepEqual(scene.apps, [
    { name: 'code.exe', target: 'C:\\code.exe', zone: 1 },
    { name: 'Notes', target: 'C:\\notes.exe', zone: -1 }, // impossible zone -> don't move
  ]);
  assert.equal(normalizeScene({ name: 'no id' }, LAYOUTS), null);
});

test('scenes: duplicate ids are dropped and there is a limit', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `s${i % 25}`, apps: [] }));
  const scenes = normalizeScenes(many, LAYOUTS);
  assert.equal(scenes.length, 20);
  assert.equal(new Set(scenes.map((s) => s.id)).size, 20);
  assert.deepEqual(normalizeScenes('nope', LAYOUTS), []);
});

const windows = [
  { id: '1', exe: 'Code', minimized: false },
  { id: '2', exe: 'firefox', minimized: false },
  { id: '3', exe: 'firefox', minimized: false },
  { id: '4', exe: 'notepad', minimized: true },
];

test('scenes: finds the window for each app, preferring new ones', () => {
  const firefox = { target: 'C:\\Firefox\\firefox.exe' };
  assert.equal(findWindowFor({ target: 'C:\\VS\\code.exe' }, windows).id, '1'); // name case doesn't matter
  // Window 2 was already open before the scene started, so the new window 3 wins.
  assert.equal(findWindowFor(firefox, windows, { before: new Set(['2']) }).id, '3');
  // Two apps never get the same window.
  assert.equal(findWindowFor(firefox, windows, { claimed: new Set(['2', '3']) }), null);
  // Minimised windows and links are left alone.
  assert.equal(findWindowFor({ target: 'notepad.exe' }, windows), null);
  assert.equal(findWindowFor({ target: 'https://example.com' }, windows), null);
});

test('scenes: a shortcut is matched by the program it points to', () => {
  const app = { target: 'C:\\Desktop\\My editor.lnk', exeHint: 'C:\\VS\\Code.exe' };
  assert.equal(findWindowFor(app, windows).id, '1');
});

test('settings: there are no scenes until you make one', () => {
  assert.deepEqual(normalizeSettings({}).scenes, []);
});
