// Tests for validation.js: theme files, widget manifests, links, screens and sun times.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  validateThemeFile,
  validateWidgetManifest,
  resolveWidgetFile,
  isLink,
  isSafeLink,
  isVisibleOnScreens,
  sunPeriod,
} = require('../src/main/validation');

const ROOT = path.join(__dirname, '..');

test('a good theme file is accepted', () => {
  const { theme, error } = validateThemeFile({ name: 'Ocean', mode: 'dark', accent: '#2bb3c0', wallpaper: 'wallpapers/ocean.jpg' });
  assert.equal(error, undefined);
  assert.equal(theme.name, 'Ocean');
});

test('bad theme files are refused with a reason', () => {
  const cases = [
    [null, /JSON object/],
    [{ mode: 'dark', accent: '#000000' }, /name/],
    [{ name: 'A', mode: 'purple', accent: '#000000' }, /mode/],
    [{ name: 'A', mode: 'dark', accent: 'red' }, /accent/],
    [{ name: 'A', mode: 'dark', accent: '#000000', wallpaper: '../../secret.jpg' }, /inside the themes folder/],
    [{ name: 'A', mode: 'dark', accent: '#000000', wallpaper: 'C:\\Windows\\a.jpg' }, /inside the themes folder/],
    [{ name: 'A', mode: 'dark', accent: '#000000', wallpaper: '/etc/a.jpg' }, /inside the themes folder/],
    [{ name: 'A', mode: 'dark', accent: '#000000', wallpaper: 'wallpapers/a.exe' }, /image/],
  ];
  for (const [data, reason] of cases) {
    const { error } = validateThemeFile(data);
    assert.match(error || '', reason, JSON.stringify(data));
  }
});

test('every built-in theme file is valid and its wallpaper exists', () => {
  const dir = path.join(ROOT, 'themes');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 1);
  for (const file of files) {
    const { theme, error } = validateThemeFile(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
    assert.equal(error, undefined, file);
    if (theme.wallpaper) assert.ok(fs.existsSync(path.join(dir, theme.wallpaper)), `${file} wallpaper`);
  }
});

test('every built-in widget has a valid manifest and an index.html', () => {
  const dir = path.join(ROOT, 'widgets');
  for (const name of fs.readdirSync(dir)) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, name, 'widget.json'), 'utf8'));
    const result = validateWidgetManifest(name, manifest);
    assert.equal(result.error, undefined, name);
    assert.deepEqual(result.warnings, [], name);
    assert.ok(fs.existsSync(path.join(dir, name, 'index.html')), name);
  }
});

test('widget manifests: sizes are limited and odd values produce warnings', () => {
  const { manifest, warnings } = validateWidgetManifest('big', { width: 99999, height: 'tall' });
  assert.equal(manifest.width, 1200);
  assert.equal(manifest.height, 160);
  assert.equal(manifest.name, 'big', 'name falls back to the folder name');
  assert.equal(warnings.length, 2);
});

test('widget manifests: unsafe folder names are refused', () => {
  for (const name of ['../evil', 'has space', '', '.hidden', 'a/b']) {
    assert.ok(validateWidgetManifest(name, {}).error, name);
  }
});

test('widget files: only files inside the widget folder can be loaded', () => {
  const folder = path.join(ROOT, 'widgets', 'clock');
  const widgets = new Map([['clock', { folder }]]);
  assert.equal(resolveWidgetFile('deskforge-widget://clock/index.html', widgets), path.join(folder, 'index.html'));
  assert.equal(resolveWidgetFile('deskforge-widget://clock/', widgets), path.join(folder, 'index.html'));
  // Attempts to climb out of the folder:
  for (const url of [
    'deskforge-widget://clock/../weather/index.html',
    'deskforge-widget://clock/%2e%2e/%2e%2e/package.json',
    'deskforge-widget://clock/..%2F..%2Fpackage.json',
    'deskforge-widget://clock/%E0%A4%A', // broken encoding
  ]) {
    const file = resolveWidgetFile(url, widgets);
    assert.ok(file === null || file.startsWith(folder + path.sep), `${url} -> ${file}`);
  }
  assert.equal(resolveWidgetFile('deskforge-widget://unknown/index.html', widgets), null);
});

test('links: web and app links count as links, file paths do not', () => {
  for (const link of ['https://github.com', 'ms-settings:', 'calculator:', 'spotify:track:1', 'mailto:a@b.c']) {
    assert.equal(isLink(link), true, link);
    assert.equal(isSafeLink(link), true, link);
  }
  for (const file of ['C:\\Windows\\notepad.exe', 'D:/games/game.exe', '/usr/bin/app', 'notes.txt']) {
    assert.equal(isLink(file), false, file);
  }
});

test('links: code-running and local-file links are refused', () => {
  for (const link of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'vbscript:x', 'data:text/html,hi', 'file:///C:/x.exe']) {
    assert.equal(isSafeLink(link), false, link);
  }
});

test('screens: a window is visible only if enough of it is on a screen', () => {
  const screens = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  assert.equal(isVisibleOnScreens({ x: 100, y: 100, width: 300, height: 200 }, screens), true);
  assert.equal(isVisibleOnScreens({ x: 1900, y: 100, width: 300, height: 200 }, screens), false, 'only 20px on screen');
  assert.equal(isVisibleOnScreens({ x: 2500, y: 100, width: 300, height: 200 }, screens), false, 'unplugged monitor');
  const twoScreens = [...screens, { x: 1920, y: 0, width: 1920, height: 1040 }];
  assert.equal(isVisibleOnScreens({ x: 2500, y: 100, width: 300, height: 200 }, twoScreens), true);
  assert.equal(isVisibleOnScreens({ x: -2000, y: 0, width: 300, height: 200 }, twoScreens), false);
});

test('sun: day between sunrise and sunset, night otherwise', () => {
  const sunrise = new Date('2026-06-01T05:00:00Z');
  const sunset = new Date('2026-06-01T21:00:00Z');
  assert.equal(sunPeriod(new Date('2026-06-01T12:00:00Z'), sunrise, sunset), 'day');
  assert.equal(sunPeriod(new Date('2026-06-01T04:59:00Z'), sunrise, sunset), 'night');
  assert.equal(sunPeriod(new Date('2026-06-01T21:00:00Z'), sunrise, sunset), 'night', 'sunset itself is night');
  assert.equal(sunPeriod(new Date('2026-06-01T05:00:00Z'), sunrise, sunset), 'day', 'sunrise itself is day');
});

test('sun: missing times (polar day/night) give null instead of a wrong answer', () => {
  const now = new Date();
  assert.equal(sunPeriod(now, new Date(NaN), new Date()), null);
  assert.equal(sunPeriod(now, null, undefined), null);
});
