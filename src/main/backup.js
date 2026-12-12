// backup.js
// ---------
// Save all of DeskForge's settings to a file, and restore them again.
// Handy before trying something new, or when moving to a new PC.
//
// A backup file looks like:
//   { "app": "DeskForge", "backupVersion": 1, "appVersion": "0.1.0",
//     "createdAt": "2026-12-12T04:00:00.000Z", "settings": { ... } }
//
// Custom theme wallpapers are saved as file paths, not copied, so on a new
// PC those images need to be in the same place (or the theme picks a new one).

const fs = require('fs');
const path = require('path');

const { normalizeSettings, isObject } = require('./settings-schema');

const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 2 * 1024 * 1024; // a settings backup is tiny; refuse huge files

function makeBackup(settings, appVersion) {
  return {
    app: 'DeskForge',
    backupVersion: BACKUP_VERSION,
    appVersion,
    createdAt: new Date().toISOString(),
    settings,
  };
}

function exportTo(filePath, settings, appVersion) {
  fs.writeFileSync(filePath, JSON.stringify(makeBackup(settings, appVersion), null, 2));
}

// Check a backup (already parsed from JSON) and return clean settings.
// Throws an Error with a friendly message if it isn't a DeskForge backup.
function settingsFromBackup(data) {
  if (!isObject(data) || data.app !== 'DeskForge' || !isObject(data.settings)) {
    throw new Error("That file isn't a DeskForge backup");
  }
  if (!Number.isInteger(data.backupVersion) || data.backupVersion > BACKUP_VERSION) {
    throw new Error('That backup was made by a newer version of DeskForge. Please update DeskForge first.');
  }
  return normalizeSettings(data.settings);
}

function readBackup(filePath) {
  const { size } = fs.statSync(filePath);
  if (size > MAX_BACKUP_BYTES) throw new Error('That file is too big to be a DeskForge backup');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    throw new Error("That file isn't a DeskForge backup (it isn't valid JSON)");
  }
  return settingsFromBackup(data);
}

// Before restoring, keep the current settings in userData/backups so the
// restore can be undone by restoring that file.
function saveSafetyCopy(userDataDir, settings) {
  const folder = path.join(userDataDir, 'backups');
  fs.mkdirSync(folder, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(folder, `before-restore-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(makeBackup(settings), null, 2));
  return file;
}

module.exports = { makeBackup, exportTo, settingsFromBackup, readBackup, saveSafetyCopy, BACKUP_VERSION };
