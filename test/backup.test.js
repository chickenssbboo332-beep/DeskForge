// Tests for backup.js: saving and restoring settings files.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const backup = require('../src/main/backup');
const { normalizeSettings } = require('../src/main/settings-schema');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'deskforge-backup-'));

test('a backup can be saved and restored with the same settings', () => {
  const settings = normalizeSettings({ activeThemeId: 'aurora', dock: { style: 'bar' } });
  const file = path.join(tempDir(), 'backup.json');
  backup.exportTo(file, settings, '0.2.0');
  assert.deepEqual(backup.readBackup(file), settings);
});

test('restoring cleans up bad values inside a backup', () => {
  const restored = backup.settingsFromBackup({ app: 'DeskForge', backupVersion: 1, settings: { dock: { style: 'rocket' } } });
  assert.equal(restored.dock.style, 'dock');
});

test('files that are not DeskForge backups are refused', () => {
  assert.throws(() => backup.settingsFromBackup({ hello: 'world' }), /isn't a DeskForge backup/);
  assert.throws(() => backup.settingsFromBackup(null), /isn't a DeskForge backup/);
  const file = path.join(tempDir(), 'notjson.json');
  fs.writeFileSync(file, 'not json at all');
  assert.throws(() => backup.readBackup(file), /isn't valid JSON/);
});

test('backups from a newer DeskForge are refused rather than half-read', () => {
  assert.throws(
    () => backup.settingsFromBackup({ app: 'DeskForge', backupVersion: 99, settings: {} }),
    /newer version/
  );
});

test('very large files are refused', () => {
  const file = path.join(tempDir(), 'huge.json');
  fs.writeFileSync(file, ' '.repeat(3 * 1024 * 1024));
  assert.throws(() => backup.readBackup(file), /too big/);
});

test('a safety copy of the current settings is kept before restoring', () => {
  const dir = tempDir();
  const settings = normalizeSettings({ activeThemeId: 'sakura' });
  const copy = backup.saveSafetyCopy(dir, settings);
  assert.ok(copy.startsWith(path.join(dir, 'backups')));
  assert.deepEqual(backup.readBackup(copy), settings);
});
