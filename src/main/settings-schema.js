// settings-schema.js
// ------------------
// What DeskForge's settings look like, and how to repair them.
//
// settings.json is a file on the user's computer, so it can be edited by
// hand, half-written during a crash, or saved by an older version. Before we
// use it, `normalizeSettings` checks every value and replaces anything that
// is missing or the wrong type with its default. That way one bad value can't
// crash the app, and good values are never thrown away.
//
// This file has no Electron code in it, so the tests in /test can load it.

// Bump this when the shape of the settings changes, and add a step to
// `migrate` below that upgrades older files.
const SCHEMA_VERSION = 1;

// Everything DeskForge remembers, with sensible starting values.
// If you add a new setting, give it a default here AND a check in
// normalizeSettings below.
const DEFAULTS = Object.freeze({
  schemaVersion: SCHEMA_VERSION,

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
    city: 'London, United Kingdom',
    latitude: 51.5074,
    longitude: -0.1278,
  },

  // Temperature unit for the weather widget: 'celsius' or 'fahrenheit'.
  temperatureUnit: 'celsius',

  // Clock style for widgets: 'auto' (follow Windows), '12h' or '24h'.
  timeFormat: 'auto',

  // Turn off DeskForge's animations. DeskForge also follows the Windows
  // "Animation effects" setting automatically.
  reduceMotion: false,

  widgets: {
    // Widget folder names that are switched on.
    enabled: ['clock', 'weather', 'system-stats', 'now-playing'],
    // Remembered window positions, keyed by widget id: { x, y }.
    positions: {},
    // Per-widget look, keyed by widget id: { scale, opacity }.
    options: {},
    // Keep widgets above other windows? Off by default, like real desktop widgets.
    alwaysOnTop: false,
    // Stop widgets from being dragged by accident.
    locked: false,
  },

  dock: {
    enabled: true,
    // 'dock' = macOS style with magnifying icons, 'bar' = slim floating bar.
    style: 'dock',
    // 'bottom' or 'top' of the screen.
    position: 'bottom',
    // Icon size in pixels.
    iconSize: 48,
    // Slide the dock out of the way until the mouse touches the screen edge.
    autoHide: false,
    // Apps and links in the dock. `target` is a file path or a URL.
    items: null, // null means "use the default items for this computer"
  },
});

// ---------------------------------------------------------------------------
// Small checking helpers
// ---------------------------------------------------------------------------

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isHexColour = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

// Return `value` if `check(value)` is true, otherwise the fallback.
const pick = (value, check, fallback) => (check(value) ? value : fallback);

const isString = (value) => typeof value === 'string' && value.length > 0 && value.length < 2000;
const isBoolean = (value) => typeof value === 'boolean';
const oneOf = (...options) => (value) => options.includes(value);
const numberBetween = (min, max) => (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// A custom theme saved by the user.
function normalizeCustomTheme(theme) {
  if (!isObject(theme) || !isString(theme.id)) return null;
  return {
    id: theme.id,
    name: pick(theme.name, isString, 'My theme').slice(0, 40),
    mode: pick(theme.mode, oneOf('dark', 'light'), 'dark'),
    accent: pick(theme.accent, isHexColour, '#4f8cff'),
    wallpaper: pick(theme.wallpaper, isString, null),
    builtIn: false,
  };
}

function normalizeDockItem(item) {
  if (!isObject(item) || !isString(item.target)) return null;
  const clean = { name: pick(item.name, isString, item.target).slice(0, 60), target: item.target };
  if (isString(item.icon) && item.icon.length <= 8) clean.icon = item.icon; // an emoji
  return clean;
}

function normalizePositions(positions) {
  const clean = {};
  if (!isObject(positions)) return clean;
  for (const [id, pos] of Object.entries(positions)) {
    if (isObject(pos) && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
      clean[id] = { x: Math.round(pos.x), y: Math.round(pos.y) };
    }
  }
  return clean;
}

function normalizeWidgetOptions(options) {
  const clean = {};
  if (!isObject(options)) return clean;
  for (const [id, opt] of Object.entries(options)) {
    if (!isObject(opt)) continue;
    clean[id] = {
      scale: Number.isFinite(opt.scale) ? clamp(opt.scale, 0.5, 2) : 1,
      opacity: Number.isFinite(opt.opacity) ? clamp(opt.opacity, 0.2, 1) : 1,
    };
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Upgrading old settings files
// ---------------------------------------------------------------------------

function migrate(raw) {
  const settings = { ...raw };
  const version = Number.isInteger(settings.schemaVersion) ? settings.schemaVersion : 0;

  // Version 0 -> 1: the first release had no schemaVersion and no new
  // options. Nothing needs renaming; normalizeSettings fills in the new
  // defaults (timeFormat, reduceMotion, widgets.options, ...).
  if (version < 1) settings.schemaVersion = 1;

  return settings;
}

// ---------------------------------------------------------------------------
// The main function: turn anything into valid settings
// ---------------------------------------------------------------------------

function normalizeSettings(input) {
  const d = DEFAULTS;
  const raw = migrate(isObject(input) ? input : {});
  const autoSwitch = isObject(raw.autoSwitch) ? raw.autoSwitch : {};
  const location = isObject(raw.location) ? raw.location : {};
  const widgets = isObject(raw.widgets) ? raw.widgets : {};
  const dock = isObject(raw.dock) ? raw.dock : {};

  const locationOk =
    numberBetween(-90, 90)(location.latitude) && numberBetween(-180, 180)(location.longitude);

  return {
    schemaVersion: SCHEMA_VERSION,
    activeThemeId: pick(raw.activeThemeId, isString, d.activeThemeId),
    customThemes: Array.isArray(raw.customThemes)
      ? raw.customThemes.map(normalizeCustomTheme).filter(Boolean)
      : [],
    autoSwitch: {
      enabled: pick(autoSwitch.enabled, isBoolean, d.autoSwitch.enabled),
      dayThemeId: pick(autoSwitch.dayThemeId, isString, d.autoSwitch.dayThemeId),
      nightThemeId: pick(autoSwitch.nightThemeId, isString, d.autoSwitch.nightThemeId),
    },
    // Latitude and longitude only make sense together, so keep or replace both.
    location: locationOk
      ? {
          city: pick(location.city, isString, 'My location'),
          latitude: location.latitude,
          longitude: location.longitude,
        }
      : { ...d.location },
    temperatureUnit: pick(raw.temperatureUnit, oneOf('celsius', 'fahrenheit'), d.temperatureUnit),
    timeFormat: pick(raw.timeFormat, oneOf('auto', '12h', '24h'), d.timeFormat),
    reduceMotion: pick(raw.reduceMotion, isBoolean, d.reduceMotion),
    widgets: {
      enabled: Array.isArray(widgets.enabled)
        ? [...new Set(widgets.enabled.filter(isString))]
        : [...d.widgets.enabled],
      positions: normalizePositions(widgets.positions),
      options: normalizeWidgetOptions(widgets.options),
      alwaysOnTop: pick(widgets.alwaysOnTop, isBoolean, d.widgets.alwaysOnTop),
      locked: pick(widgets.locked, isBoolean, d.widgets.locked),
    },
    dock: {
      enabled: pick(dock.enabled, isBoolean, d.dock.enabled),
      style: pick(dock.style, oneOf('dock', 'bar'), d.dock.style),
      position: pick(dock.position, oneOf('bottom', 'top'), d.dock.position),
      iconSize: Number.isFinite(dock.iconSize) ? clamp(Math.round(dock.iconSize), 24, 96) : d.dock.iconSize,
      autoHide: pick(dock.autoHide, isBoolean, d.dock.autoHide),
      items: Array.isArray(dock.items) ? dock.items.map(normalizeDockItem).filter(Boolean) : null,
    },
  };
}

module.exports = { SCHEMA_VERSION, DEFAULTS, normalizeSettings, isHexColour, isObject };
