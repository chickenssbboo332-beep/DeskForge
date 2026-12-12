// Tests for diagnostics.js: the bug-report text must not leak private details.

const test = require('node:test');
const assert = require('node:assert/strict');

const { redact, buildReport, captureConsole, _recentLogs } = require('../src/main/diagnostics');
const { normalizeSettings } = require('../src/main/settings-schema');

test('home folders and user names are hidden, in any slash style or case', () => {
  const options = { home: 'C:\\Users\\Angad', user: 'Angad' };
  assert.equal(redact('Could not open C:\\Users\\Angad\\Music\\a.exe', options), 'Could not open <home>\\Music\\a.exe');
  assert.equal(redact('c:/users/angad/Desktop', options), '<home>/Desktop');
  assert.equal(redact('signed in as angad', options), 'signed in as <user>');
});

test('other drive paths are hidden too', () => {
  assert.equal(redact('Skipping D:\\Games\\Secret Game\\game.exe now', { home: '/nope', user: '' }), 'Skipping <path> now');
  assert.ok(!redact('E:\\Private\\notes.txt', { home: '/nope', user: '' }).includes('Private'));
});

test('the report includes useful facts but no location or dock paths', () => {
  const settings = normalizeSettings({
    location: { city: 'Secret Town', latitude: 12.3456, longitude: 65.4321 },
    dock: { items: [{ name: 'Diary', target: 'D:\\Private\\diary.exe' }] },
  });
  const report = buildReport({
    appVersion: '0.2.0',
    versions: { electron: '45.7.0', chrome: '140', node: '22' },
    settings,
    displays: [{ width: 1920, height: 1080, scaleFactor: 1.25 }],
    widgets: [{ id: 'clock', source: 'built-in' }, { id: 'mine', source: 'user' }],
  });
  assert.match(report, /DeskForge: 0\.2\.0/);
  assert.match(report, /1920x1080 @1\.25x/);
  assert.match(report, /Your own widgets installed: 1/);
  for (const secret of ['Secret Town', '12.3456', 'Diary', 'diary.exe', 'Private']) {
    assert.ok(!report.includes(secret), `report leaks "${secret}"`);
  }
});

test('recent warnings are collected (and capped)', () => {
  captureConsole();
  const original = process.stderr.write;
  process.stderr.write = () => true; // keep the test output tidy
  try {
    for (let i = 0; i < 60; i++) console.warn(`warning ${i}`);
  } finally {
    process.stderr.write = original;
  }
  assert.equal(_recentLogs.length, 50);
  assert.match(_recentLogs.at(-1), /warning 59/);
});
