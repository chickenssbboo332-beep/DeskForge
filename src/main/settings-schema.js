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

const { LAYOUT_IDS } = require('./snap-layouts');
const { normalizeScenes } = require('./scenes');
const { ACTION_IDS: CORNER_ACTION_IDS, DELAYS: CORNER_DELAYS } = require('./hot-corners');
const { DEFAULTS: LIVE_DEFAULTS, normalizeLiveWallpaper } = require('./live-wallpaper');
const { normalizeSavedPack, normalizeCapturedLook } = require('./packs');
const { STYLE_IDS: TASKBAR_STYLE_IDS, ALIGNMENTS: TASKBAR_ALIGNMENTS } = require('./taskbar-style');

// Bump this when the shape of the settings changes, and add a step to
// `migrate` below that upgrades older files.
const SCHEMA_VERSION = 2;

// Starter desktop profiles. A profile remembers a theme, which widgets are
// on, and how the dock looks, so one click can change the whole desktop.
const STARTER_PROFILES = [
  {
    id: 'focus',
    name: 'Focus',
    icon: '🎯',
    themeId: 'midnight',
    widgetsEnabled: ['clock', 'focus-timer'],
    dock: { enabled: true, style: 'bar', autoHide: true },
  },
  {
    id: 'study',
    name: 'Study',
    icon: '📚',
    themeId: 'daybreak',
    widgetsEnabled: ['clock', 'calendar', 'sticky-notes', 'focus-timer'],
    dock: { enabled: true, style: 'dock', autoHide: false },
  },
  {
    id: 'gaming',
    name: 'Gaming',
    icon: '🎮',
    themeId: 'aurora',
    widgetsEnabled: ['system-stats', 'now-playing'],
    dock: { enabled: false, style: 'bar', autoHide: true },
  },
];

// Everything DeskForge remembers, with sensible starting values.
// If you add a new setting, give it a default here AND a check in
// normalizeSettings below.
// Shortcuts the quick launcher can use (kept to a fixed list so we never
// try to register something Electron doesn't understand).
const LAUNCHER_SHORTCUTS = [
  'CommandOrControl+Alt+Space',
  'CommandOrControl+Shift+Space',
  'Alt+Shift+D',
  'CommandOrControl+Alt+K',
  '',
];

const DEFAULTS = Object.freeze({
  schemaVersion: SCHEMA_VERSION,

  // Has the user finished (or skipped) the welcome tour?
  onboarded: false,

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

  // Keyboard shortcut that opens the quick launcher ('' = off).
  launcherShortcut: 'CommandOrControl+Alt+Space',

  // Give Windows itself the theme's look too. Both are off until the user
  // switches them on, because they change Windows settings (DeskForge saves
  // the originals first so they can be restored, see system-look.js).
  windowsLook: {
    // Use the theme's accent colour for the Windows taskbar, Start and title bars.
    accent: false,
    // DeskForge cursors: 'off', 'accent' (theme colour), 'dark' or 'light'.
    cursor: 'off',
  },

  // Snap zones: hold Shift while dragging a window to drop it into a zone.
  snapZones: {
    enabled: false,
    // One of the layouts in snap-layouts.js.
    layout: 'halves',
    // Space between snapped windows, in pixels.
    gap: 8,
  },

  // The real Windows taskbar. Off until the user picks a style.
  taskbar: {
    // One of the styles in taskbar-style.js ('off' = Windows' own).
    style: 'off',
    // Windows 11 icon position: 'unchanged', 'centre' or 'left'.
    align: 'unchanged',
  },

  // Hot corners: rest the mouse in a screen corner to do something.
  hotCorners: {
    enabled: false,
    // How long the mouse must rest in the corner, in milliseconds.
    delay: 300,
    // What each corner does (see hot-corners.js for the list).
    topLeft: 'task-view',
    topRight: 'launcher',
    bottomLeft: 'none',
    bottomRight: 'show-desktop',
  },

  // Focus dimming: everything except the active window fades back.
  focusDim: {
    enabled: false,
    // How dark the rest gets, 0.2 (a little) to 0.7 (a lot).
    strength: 0.45,
  },

  // Startup scenes: [{ id, name, layout, apps: [{ name, target, zone }] }]
  scenes: [],

  // Live wallpaper: an animated scene behind the desktop icons
  // (see live-wallpaper.js for the scenes and options).
  liveWallpaper: LIVE_DEFAULTS,

  // Theme packs imported from .deskforge-pack files (built-in ones live in /packs).
  customPacks: [],
  // The pack that is on now, and the desktop from before it, for Undo.
  activePackId: null,
  previousLook: null,

  // Turn off DeskForge's animations. DeskForge also follows the Windows
  // "Animation effects" setting automatically.
  reduceMotion: false,

  widgets: {
    // Widget folder names that are switched on.
    enabled: ['clock', 'weather', 'system-stats', 'now-playing'],
    // Remembered window positions, keyed by widget id: { x, y }.
    positions: {},
    // Per-widget look, keyed by widget id: { scale, opacity, minimised }.
    options: {},
    // Keep widgets above other windows? Off by default, like real desktop widgets.
    alwaysOnTop: false,
    // Stop widgets from being dragged by accident.
    locked: false,
  },

  // Desktop profiles (see STARTER_PROFILES above) and which one is on.
  profiles: STARTER_PROFILES,
  activeProfileId: null,
  // The desktop as it was before the last profile was applied, so it can be
  // undone. null when there is nothing to undo.
  previousDesktop: null,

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
    // Folded away into a small handle at the screen edge (click it to open).
    minimised: false,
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

// Keep the first item for each id (two profiles with one id would be confusing).
function uniqueById(items) {
  const seen = new Set();
  return items.filter((item) => !seen.has(item.id) && seen.add(item.id));
}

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
      minimised: opt.minimised === true,
    };
  }
  return clean;
}

// A snapshot of the desktop: the parts a profile controls.
function normalizeDesktop(desktop) {
  if (!isObject(desktop) || !isString(desktop.themeId)) return null;
  const dock = isObject(desktop.dock) ? desktop.dock : {};
  return {
    themeId: desktop.themeId,
    widgetsEnabled: Array.isArray(desktop.widgetsEnabled)
      ? [...new Set(desktop.widgetsEnabled.filter(isString))]
      : [],
    dock: {
      enabled: pick(dock.enabled, isBoolean, true),
      style: pick(dock.style, oneOf('dock', 'bar'), 'dock'),
      autoHide: pick(dock.autoHide, isBoolean, false),
    },
  };
}

function normalizeProfile(profile) {
  const desktop = normalizeDesktop(profile);
  if (!desktop || !isString(profile.id)) return null;
  return {
    id: profile.id.slice(0, 64),
    name: pick(profile.name, isString, 'My profile').slice(0, 30),
    icon: isString(profile.icon) && profile.icon.length <= 8 ? profile.icon : '✨',
    ...desktop,
  };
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

  // Version 1 -> 2: desktop profiles were added. Older files get the
  // starter profiles (normalizeSettings fills them in when missing).
  if (version < 2) settings.schemaVersion = 2;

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
  const windowsLook = isObject(raw.windowsLook) ? raw.windowsLook : {};
  const snapZones = isObject(raw.snapZones) ? raw.snapZones : {};
  const taskbar = isObject(raw.taskbar) ? raw.taskbar : {};
  const hotCorners = isObject(raw.hotCorners) ? raw.hotCorners : {};
  const focusDim = isObject(raw.focusDim) ? raw.focusDim : {};
  const cornerAction = (corner) => pick(hotCorners[corner], oneOf(...CORNER_ACTION_IDS), d.hotCorners[corner]);

  const locationOk =
    numberBetween(-90, 90)(location.latitude) && numberBetween(-180, 180)(location.longitude);

  return {
    schemaVersion: SCHEMA_VERSION,
    // People upgrading from a version without the tour have clearly set
    // DeskForge up already, so only brand-new settings show the tour.
    onboarded: isBoolean(raw.onboarded) ? raw.onboarded : Object.keys(raw).length > 1,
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
    windowsLook: {
      accent: pick(windowsLook.accent, isBoolean, d.windowsLook.accent),
      cursor: pick(windowsLook.cursor, oneOf('off', 'accent', 'dark', 'light'), d.windowsLook.cursor),
    },
    snapZones: {
      enabled: pick(snapZones.enabled, isBoolean, d.snapZones.enabled),
      layout: pick(snapZones.layout, oneOf(...LAYOUT_IDS), d.snapZones.layout),
      gap: pick(snapZones.gap, oneOf(0, 8, 16), d.snapZones.gap),
    },
    taskbar: {
      style: pick(taskbar.style, oneOf(...TASKBAR_STYLE_IDS), d.taskbar.style),
      align: pick(taskbar.align, oneOf(...TASKBAR_ALIGNMENTS), d.taskbar.align),
    },
    hotCorners: {
      enabled: pick(hotCorners.enabled, isBoolean, d.hotCorners.enabled),
      delay: pick(hotCorners.delay, oneOf(...CORNER_DELAYS), d.hotCorners.delay),
      topLeft: cornerAction('topLeft'),
      topRight: cornerAction('topRight'),
      bottomLeft: cornerAction('bottomLeft'),
      bottomRight: cornerAction('bottomRight'),
    },
    focusDim: {
      enabled: pick(focusDim.enabled, isBoolean, d.focusDim.enabled),
      strength: numberBetween(0.2, 0.7)(focusDim.strength)
        ? Math.round(focusDim.strength * 100) / 100
        : d.focusDim.strength,
    },
    scenes: normalizeScenes(raw.scenes, LAYOUT_IDS),
    liveWallpaper: normalizeLiveWallpaper(raw.liveWallpaper),
    customPacks: Array.isArray(raw.customPacks)
      ? uniqueById(raw.customPacks.map(normalizeSavedPack).filter(Boolean)).slice(0, 50)
      : [],
    activePackId: pick(raw.activePackId, isString, null),
    previousLook: normalizeCapturedLook(raw.previousLook),
    reduceMotion: pick(raw.reduceMotion, isBoolean, d.reduceMotion),
    launcherShortcut: pick(raw.launcherShortcut, oneOf(...LAUNCHER_SHORTCUTS), d.launcherShortcut),
    widgets: {
      enabled: Array.isArray(widgets.enabled)
        ? [...new Set(widgets.enabled.filter(isString))]
        : [...d.widgets.enabled],
      positions: normalizePositions(widgets.positions),
      options: normalizeWidgetOptions(widgets.options),
      alwaysOnTop: pick(widgets.alwaysOnTop, isBoolean, d.widgets.alwaysOnTop),
      locked: pick(widgets.locked, isBoolean, d.widgets.locked),
    },
    profiles: Array.isArray(raw.profiles)
      ? uniqueById(raw.profiles.map(normalizeProfile).filter(Boolean)).slice(0, 30)
      : structuredClone(STARTER_PROFILES),
    activeProfileId: pick(raw.activeProfileId, isString, null),
    previousDesktop: normalizeDesktop(raw.previousDesktop),
    dock: {
      enabled: pick(dock.enabled, isBoolean, d.dock.enabled),
      style: pick(dock.style, oneOf('dock', 'bar'), d.dock.style),
      position: pick(dock.position, oneOf('bottom', 'top'), d.dock.position),
      iconSize: Number.isFinite(dock.iconSize) ? clamp(Math.round(dock.iconSize), 24, 96) : d.dock.iconSize,
      autoHide: pick(dock.autoHide, isBoolean, d.dock.autoHide),
      minimised: pick(dock.minimised, isBoolean, d.dock.minimised),
      items: Array.isArray(dock.items) ? dock.items.map(normalizeDockItem).filter(Boolean) : null,
    },
  };
}

module.exports = { SCHEMA_VERSION, DEFAULTS, LAUNCHER_SHORTCUTS, STARTER_PROFILES, normalizeSettings, normalizeDesktop, isHexColour, isObject };
