// settings-store.js
// ------------------
// Saves and loads DeskForge's settings as a plain JSON file.
//
// The file lives in Electron's "userData" folder, which on Windows is:
//   C:\Users\<you>\AppData\Roaming\DeskForge\settings.json
//
// We keep this deliberately simple: the whole settings object is kept in
// memory, and every change writes the whole file again. Settings are tiny,
// so that is fast enough and much easier to understand than a database.

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

// Everything DeskForge remembers, with sensible starting values.
// If you add a new setting, give it a default here.
const DEFAULTS = {
  // Which theme is active right now (the id of a theme file or custom theme).
  activeThemeId: 'ember',

  // Themes the user made themselves in the Settings window.
  customThemes: [],

  // Automatic day/night switching at sunrise and sunset.
  autoSwitch: {
    enabled: false,
    dayThemeId: 'daybreak',
    nightThemeId: 'ember',
  },

  // Where the user lives. Used by the weather widget and for sunset times.
  location: {
    city: 'London',
    latitude: 51.5074,
    longitude: -0.1278,
  },

  // Temperature unit for the weather widget: 'celsius' or 'fahrenheit'.
  temperatureUnit: 'celsius',

  widgets: {
    // Widget folder names that are switched on.
    enabled: ['clock', 'weather', 'system-stats', 'now-playing'],
    // Remembered window positions, keyed by widget id: { x, y }.
    positions: {},
    // Keep widgets above other windows? Off by default, like real desktop widgets.
    alwaysOnTop: false,
  },

  dock: {
    enabled: true,
    // 'dock' = macOS style with magnifying icons, 'bar' = slim floating bar.
    style: 'dock',
    // 'bottom' or 'top' of the screen.
    position: 'bottom',
    // Icon size in pixels.
    iconSize: 48,
    // Apps and links in the dock. `target` is a file path or a URL.
    items: null, // null means "use the default items for this computer"
  },
};

let settings = null;

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

// Merge saved values on top of the defaults, one level deep, so that new
// settings added in a later version still get their default values.
function mergeWithDefaults(saved) {
  const result = structuredClone(DEFAULTS);
  for (const key of Object.keys(saved || {})) {
    const isObject =
      result[key] && typeof result[key] === 'object' && !Array.isArray(result[key]);
    result[key] = isObject ? { ...result[key], ...saved[key] } : saved[key];
  }
  return result;
}

function load() {
  try {
    const text = fs.readFileSync(settingsFile(), 'utf8');
    settings = mergeWithDefaults(JSON.parse(text));
  } catch {
    // No file yet (first run) or the file is broken: start from defaults.
    settings = structuredClone(DEFAULTS);
  }
  return settings;
}

function save() {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

// Read the current settings (loads them from disk the first time).
function get() {
  return settings || load();
}

// Change some settings and save. `changes` is merged into the settings,
// one level deep, e.g. update({ dock: { iconSize: 56 } }).
function update(changes) {
  const current = get();
  for (const key of Object.keys(changes)) {
    const value = changes[key];
    const isObject = value && typeof value === 'object' && !Array.isArray(value);
    current[key] = isObject ? { ...current[key], ...value } : value;
  }
  save();
  return current;
}

module.exports = { get, update, settingsFile };
