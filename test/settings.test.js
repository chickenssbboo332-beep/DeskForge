// Tests for settings-schema.js and settings-store.js.
// Run all tests with:  npm test

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { normalizeSettings, DEFAULTS, SCHEMA_VERSION } = require('../src/main/settings-schema');
const { createStore } = require('../src/main/settings-store');

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deskforge-test-'));
  return path.join(dir, 'settings.json');
}

test('empty or missing settings become the defaults', () => {
  for (const input of [undefined, null, {}, [], 'nonsense', 42]) {
    const settings = normalizeSettings(input);
    assert.equal(settings.schemaVersion, SCHEMA_VERSION);
    assert.equal(settings.activeThemeId, DEFAULTS.activeThemeId);
    assert.deepEqual(settings.dock, { ...DEFAULTS.dock });
  }
});

test('good values are kept', () => {
  const settings = normalizeSettings({
    activeThemeId: 'aurora',
    temperatureUnit: 'fahrenheit',
    timeFormat: '24h',
    dock: { style: 'bar', position: 'top', iconSize: 64, autoHide: true },
    widgets: { enabled: ['clock'], locked: true },
  });
  assert.equal(settings.activeThemeId, 'aurora');
  assert.equal(settings.temperatureUnit, 'fahrenheit');
  assert.equal(settings.timeFormat, '24h');
  assert.equal(settings.dock.style, 'bar');
  assert.equal(settings.dock.position, 'top');
  assert.equal(settings.dock.iconSize, 64);
  assert.equal(settings.dock.autoHide, true);
  assert.deepEqual(settings.widgets.enabled, ['clock']);
  assert.equal(settings.widgets.locked, true);
});

test('wrong types are replaced with defaults, one value at a time', () => {
  const settings = normalizeSettings({
    activeThemeId: 7,
    temperatureUnit: 'kelvin',
    dock: { style: 'spaceship', iconSize: 'big', enabled: 'yes', position: 'top' },
    widgets: { enabled: 'clock', positions: { clock: { x: 'a', y: 2 }, weather: { x: 10, y: 20 } } },
  });
  assert.equal(settings.activeThemeId, DEFAULTS.activeThemeId);
  assert.equal(settings.temperatureUnit, 'celsius');
  assert.equal(settings.dock.style, 'dock');
  assert.equal(settings.dock.iconSize, 48);
  assert.equal(settings.dock.enabled, true);
  assert.equal(settings.dock.position, 'top', 'a good value next to bad ones survives');
  assert.deepEqual(settings.widgets.enabled, DEFAULTS.widgets.enabled);
  assert.deepEqual(settings.widgets.positions, { weather: { x: 10, y: 20 } });
});

test('numbers are kept within sensible limits', () => {
  const settings = normalizeSettings({
    dock: { iconSize: 5000 },
    widgets: { options: { clock: { scale: 99, opacity: -1 }, bad: 'x' } },
  });
  assert.equal(settings.dock.iconSize, 96);
  assert.deepEqual(settings.widgets.options, { clock: { scale: 2, opacity: 0.2, minimised: false } });
});

test('a location is only kept when latitude and longitude are both valid', () => {
  assert.deepEqual(
    normalizeSettings({ location: { city: 'Delhi', latitude: 28.6, longitude: 77.2 } }).location,
    { city: 'Delhi', latitude: 28.6, longitude: 77.2 }
  );
  assert.deepEqual(normalizeSettings({ location: { city: 'Nowhere', latitude: 200, longitude: 0 } }).location, {
    ...DEFAULTS.location,
  });
});

test('broken custom themes and dock items are dropped, good ones kept', () => {
  const settings = normalizeSettings({
    customThemes: [{ id: 'custom-1', name: 'Mine', mode: 'light', accent: '#123456' }, { name: 'no id' }, null],
    dock: { items: [{ name: 'Notepad', target: 'C:\\notepad.exe' }, { name: 'No target' }, 'junk'] },
  });
  assert.equal(settings.customThemes.length, 1);
  assert.equal(settings.customThemes[0].accent, '#123456');
  assert.equal(settings.customThemes[0].wallpaper, null);
  assert.deepEqual(settings.dock.items, [{ name: 'Notepad', target: 'C:\\notepad.exe' }]);
});

test('settings from version 0.1 (no schemaVersion) are upgraded and keep their values', () => {
  const old = { activeThemeId: 'sakura', dock: { enabled: false, style: 'bar', position: 'bottom', iconSize: 40, items: null } };
  const settings = normalizeSettings(old);
  assert.equal(settings.schemaVersion, 2);
  assert.equal(settings.activeThemeId, 'sakura');
  assert.equal(settings.dock.enabled, false);
  assert.equal(settings.dock.autoHide, false, 'new options get their defaults');
  assert.equal(settings.timeFormat, 'auto');
});

test('store: first run uses defaults and saving creates the file', () => {
  const file = tempFile();
  const store = createStore(() => file);
  assert.equal(store.get().activeThemeId, DEFAULTS.activeThemeId);
  assert.equal(fs.existsSync(file), false, 'reading alone does not write');

  store.update({ dock: { iconSize: 56 } });
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.dock.iconSize, 56);
  assert.equal(saved.dock.style, 'dock', 'other dock settings are kept when one changes');
  assert.equal(fs.existsSync(`${file}.tmp`), false, 'no temporary file is left behind');
});

test('store: settings survive a restart', () => {
  const file = tempFile();
  createStore(() => file).update({ activeThemeId: 'midnight', widgets: { locked: true } });
  const reopened = createStore(() => file);
  assert.equal(reopened.get().activeThemeId, 'midnight');
  assert.equal(reopened.get().widgets.locked, true);
});

test('store: an unreadable settings file is backed up, never silently overwritten', () => {
  const file = tempFile();
  const broken = '{ "activeThemeId": "aurora", oops this is not JSON';
  fs.writeFileSync(file, broken);

  const store = createStore(() => file);
  assert.equal(store.get().activeThemeId, DEFAULTS.activeThemeId);
  const backup = store.getRecoveredBackup();
  assert.ok(backup, 'a backup path is reported');
  assert.equal(fs.readFileSync(backup, 'utf8'), broken, 'the backup holds the original text');

  store.update({ activeThemeId: 'ember' });
  assert.equal(fs.readFileSync(backup, 'utf8'), broken, 'saving later leaves the backup alone');
});

test('store: update can never save an invalid value', () => {
  const file = tempFile();
  const store = createStore(() => file);
  store.update({ dock: { style: 'not-a-style' }, temperatureUnit: 123 });
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.dock.style, 'dock');
  assert.equal(saved.temperatureUnit, 'celsius');
});

test('the launcher shortcut must be one of the known choices', () => {
  assert.equal(normalizeSettings({ launcherShortcut: 'Alt+Shift+D' }).launcherShortcut, 'Alt+Shift+D');
  assert.equal(normalizeSettings({ launcherShortcut: '' }).launcherShortcut, '', 'off is allowed');
  assert.equal(normalizeSettings({ launcherShortcut: 'Ctrl+Alt+Delete' }).launcherShortcut, 'CommandOrControl+Alt+Space');
});

test('the welcome tour only shows for brand-new settings', () => {
  assert.equal(normalizeSettings({}).onboarded, false, 'first run');
  assert.equal(normalizeSettings({ schemaVersion: 2, activeThemeId: 'aurora' }).onboarded, true, 'upgrading users skip it');
  assert.equal(normalizeSettings({ onboarded: false, activeThemeId: 'aurora' }).onboarded, false, 'an explicit value wins');
});

test('Windows accent and cursor options start off and are checked', () => {
  assert.deepEqual(normalizeSettings({}).windowsLook, { accent: false, cursor: 'off' });
  assert.deepEqual(normalizeSettings({ windowsLook: { accent: true, cursor: 'accent' } }).windowsLook, {
    accent: true,
    cursor: 'accent',
  });
  assert.deepEqual(normalizeSettings({ windowsLook: { accent: 'yes', cursor: 'rainbow' } }).windowsLook, {
    accent: false,
    cursor: 'off',
  });
});

test('minimised widgets and dock are remembered, anything else counts as open', () => {
  const settings = normalizeSettings({
    widgets: { options: { clock: { minimised: true }, weather: { minimised: 'yes' } } },
    dock: { minimised: true },
  });
  assert.equal(settings.widgets.options.clock.minimised, true);
  assert.equal(settings.widgets.options.weather.minimised, false);
  assert.equal(settings.dock.minimised, true);
  assert.equal(normalizeSettings({}).dock.minimised, false);
});
