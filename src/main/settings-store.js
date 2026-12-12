// settings-store.js
// ------------------
// Saves and loads DeskForge's settings as a plain JSON file.
//
// The file lives in Electron's "userData" folder, which on Windows is:
//   C:\Users\<you>\AppData\Roaming\DeskForge\settings.json
//
// The whole settings object is kept in memory, and every change writes the
// whole file again. Settings are tiny, so that is fast and easy to follow.
//
// Two safety rules protect the user's settings:
//   1. Saving writes to a temporary file first and then renames it over the
//      real one. If the computer crashes mid-save, the old file is still whole.
//   2. If the file can't be read (for example it was edited by hand and has a
//      typo), we don't overwrite it. We copy it to settings.broken-<time>.json
//      first, so nothing the user made is lost.

const fs = require('fs');
const path = require('path');

const { normalizeSettings, isObject } = require('./settings-schema');

// createStore(getFilePath) makes a store for any file. The app uses one store
// (made at the bottom of this file); the tests make their own in a temp folder.
function createStore(getFilePath) {
  let settings = null;
  // Set when the settings file was unreadable and got backed up.
  let recoveredFrom = null;

  function load() {
    const file = getFilePath();
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      settings = normalizeSettings({}); // first run: no file yet
      return settings;
    }
    try {
      settings = normalizeSettings(JSON.parse(text));
    } catch (err) {
      // Keep a copy of the broken file before we ever write over it.
      const backup = file.replace(/\.json$/, `.broken-${Date.now()}.json`);
      try {
        fs.copyFileSync(file, backup);
        recoveredFrom = backup;
      } catch {
        // If even the copy fails, carry on with defaults; we tried.
      }
      console.warn(`[DeskForge] settings.json was unreadable (${err.message}). A copy was kept.`);
      settings = normalizeSettings({});
    }
    return settings;
  }

  function save() {
    const file = getFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(settings, null, 2));
    fs.renameSync(temp, file); // replacing a file by rename is all-or-nothing
  }

  // Read the current settings (loads them from disk the first time).
  function get() {
    return settings || load();
  }

  // Change some settings and save. `changes` is merged into the settings,
  // one level deep, e.g. update({ dock: { iconSize: 56 } }). The result is
  // checked again, so a bad value can never be saved.
  function update(changes) {
    const merged = { ...get() };
    for (const [key, value] of Object.entries(changes || {})) {
      merged[key] = isObject(value) && isObject(merged[key]) ? { ...merged[key], ...value } : value;
    }
    settings = normalizeSettings(merged);
    save();
    return settings;
  }

  // Replace every setting at once (used by "Restore from backup").
  function replaceAll(newSettings) {
    settings = normalizeSettings(newSettings);
    save();
    return settings;
  }

  return {
    get,
    update,
    replaceAll,
    settingsFile: getFilePath,
    getRecoveredBackup: () => recoveredFrom,
  };
}

// The app's own store, saved in Electron's userData folder. We only ask
// Electron for that folder when the store is first used, so this file can
// also be loaded by the tests, which don't run inside Electron.
const appStore = createStore(() => {
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'settings.json');
});

module.exports = { ...appStore, createStore };
