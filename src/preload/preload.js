// preload.js
// ----------
// This script runs inside every DeskForge window (widgets, the dock and
// Settings) just before the page loads. It does two jobs:
//
// 1. It gives the page a small, safe API called `window.deskforge`.
//    Pages can't use Node.js directly (that would let any widget do anything
//    to your computer), so instead they call these functions, which send a
//    message to the main process. The main process decides what is allowed.
//
// 2. It applies the current theme as CSS variables, so any page (and any
//    widget you write) can simply use `var(--df-accent)` and friends.
//
// CSS variables you can use in a widget:
//   --df-accent        the theme's accent colour
//   --df-accent-soft   the accent colour, see-through (for backgrounds)
//   --df-surface       a frosted-glass card background
//   --df-border        a subtle border colour
//   --df-text          the main text colour
//   --df-text-muted    a softer text colour for labels
//   --df-font          the font DeskForge uses
// and <html data-mode="dark"> or <html data-mode="light">.

const { contextBridge, ipcRenderer, webUtils } = require('electron');

// ---------------------------------------------------------------------------
// Theme -> CSS variables
// ---------------------------------------------------------------------------

function hexToRgb(hex) {
  const value = parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function themeToCssVariables(theme) {
  const [r, g, b] = hexToRgb(theme.accent || '#4f8cff');
  const dark = theme.mode !== 'light';
  return {
    '--df-accent': theme.accent,
    '--df-accent-soft': `rgba(${r}, ${g}, ${b}, 0.22)`,
    '--df-surface': dark ? 'rgba(20, 22, 28, 0.62)' : 'rgba(255, 255, 255, 0.68)',
    '--df-border': dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.10)',
    '--df-text': dark ? '#f4f5f7' : '#16181d',
    '--df-text-muted': dark ? 'rgba(244, 245, 247, 0.62)' : 'rgba(22, 24, 29, 0.6)',
    '--df-font': '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif',
  };
}

function applyTheme(theme) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(themeToCssVariables(theme))) {
    root.style.setProperty(name, value);
  }
  root.dataset.mode = theme.mode === 'light' ? 'light' : 'dark';
}

// Theme callbacks registered by the page with deskforge.onThemeChange().
const themeListeners = [];

ipcRenderer.on('theme:changed', (_event, theme) => {
  applyTheme(theme);
  themeListeners.forEach((listener) => listener(theme));
});

// ---------------------------------------------------------------------------
// Preferences: clock style, reduced motion, locked widgets
// ---------------------------------------------------------------------------

let preferences = { timeFormat: 'auto', reduceMotion: false, temperatureUnit: 'celsius', widgetsLocked: false };
const preferenceListeners = [];

// Is this page a widget (as opposed to the dock or Settings)?
const isWidget = location.protocol === 'deskforge-widget:';

// Some preferences are easiest to apply with a little CSS added to every page.
function applyPreferenceStyles() {
  let style = document.getElementById('deskforge-preferences');
  if (!style) {
    style = document.createElement('style');
    style.id = 'deskforge-preferences';
    document.head.append(style);
  }
  const noMotion = '*, *::before, *::after { animation: none !important; transition: none !important; }';
  style.textContent = [
    // Follow the Windows "Animation effects" setting...
    `@media (prefers-reduced-motion: reduce) { ${noMotion} }`,
    // ...and DeskForge's own "Reduce motion" switch.
    preferences.reduceMotion ? noMotion : '',
    // Locked widgets can't be dragged, so clicks reach the widget instead.
    isWidget && preferences.widgetsLocked ? '* { -webkit-app-region: no-drag !important; }' : '',
  ].join('\n');
  document.documentElement.dataset.reduceMotion = String(preferences.reduceMotion);
}

ipcRenderer.on('preferences:changed', (_event, newPreferences) => {
  preferences = newPreferences;
  applyPreferenceStyles();
  preferenceListeners.forEach((listener) => listener(preferences));
});

// Format a time using the user's 12h/24h choice.
function formatTime(date, { seconds = false } = {}) {
  const options = { hour: '2-digit', minute: '2-digit' };
  if (seconds) options.second = '2-digit';
  if (preferences.timeFormat === '12h') options.hour12 = true;
  if (preferences.timeFormat === '24h') options.hourCycle = 'h23';
  return new Date(date).toLocaleTimeString([], options);
}

// Apply the current theme and preferences as soon as the page exists.
window.addEventListener('DOMContentLoaded', async () => {
  const [theme, prefs] = await Promise.all([
    ipcRenderer.invoke('theme:get-active'),
    ipcRenderer.invoke('preferences:get'),
  ]);
  applyTheme(theme);
  preferences = prefs;
  applyPreferenceStyles();
  preferenceListeners.forEach((listener) => listener(preferences));
});

// Right-clicking a widget opens DeskForge's widget menu (size, opacity, ...).
if (isWidget) {
  window.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    ipcRenderer.invoke('widget:context-menu');
  });
}

// ---------------------------------------------------------------------------
// The window.deskforge API
// ---------------------------------------------------------------------------

// A shortcut: call(channel) makes a function that asks the main process
// something and returns a Promise with the answer.
const call =
  (channel) =>
  (...args) =>
    ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('deskforge', {
  // --- For widgets (and every other window) ---
  getTheme: call('theme:get-active'),
  onThemeChange: (listener) => themeListeners.push(listener),
  getPreferences: call('preferences:get'),
  onPreferencesChange: (listener) => preferenceListeners.push(listener),
  formatTime,
  getWeather: call('data:weather'),
  getSystemStats: call('data:system-stats'),
  getNowPlaying: call('data:now-playing'),
  mediaControl: call('data:media-control'), // 'toggle', 'next' or 'previous'
  platform: process.platform,

  // --- For the dock ---
  dock: {
    getItems: call('dock:get-items'),
    getSettings: call('dock:get-settings'),
    launch: call('dock:launch'),
    setMouseThrough: call('dock:set-mouse-through'),
    addFiles: call('dock:add-files'),
    openSettings: call('app:open-settings'),
    onRefresh: (listener) => ipcRenderer.on('dock:refresh', () => listener()),
    // Turn a dropped File into its path on disk.
    pathForFile: (file) => webUtils.getPathForFile(file),
  },

  // --- For the quick launcher ---
  launcher: {
    search: call('launcher:search'),
    run: call('launcher:run'),
    hide: call('launcher:hide'),
    onOpened: (listener) => ipcRenderer.on('launcher:opened', () => listener()),
  },

  // --- For the Settings window only (the main process checks this) ---
  settings: {
    get: call('settings:get'),
    listThemes: call('themes:list'),
    applyTheme: call('themes:apply'),
    saveTheme: call('themes:save'),
    deleteTheme: call('themes:delete'),
    chooseWallpaper: call('themes:choose-wallpaper'),
    getSunTimes: call('themes:sun-times'),
    suggestColours: call('themes:suggest-colours'),
    setAutoSwitch: call('themes:set-auto-switch'),
    updateWindowsLook: call('look:update'),
    restoreWindowsLook: call('look:restore'),
    previewCursors: call('look:preview-cursors'),
    setLocation: call('settings:set-location'),
    finishTour: call('settings:finish-tour'),
    setTemperatureUnit: call('settings:set-temperature-unit'),
    listWidgets: call('widgets:list'),
    setWidgetEnabled: call('widgets:set-enabled'),
    setWidgetsOnTop: call('widgets:set-on-top'),
    resetWidgetPositions: call('widgets:reset-positions'),
    openWidgetsFolder: call('widgets:open-folder'),
    updateDock: call('dock:update-settings'),
    chooseDockApps: call('dock:choose-apps'),
    addDockLink: call('dock:add-link'),
    removeDockItem: call('dock:remove-item'),
    moveDockItem: call('dock:move-item'),
    setStartAtLogin: call('app:set-start-at-login'),
    setPreferences: call('settings:set-preferences'),
    setWidgetOptions: call('widgets:set-options'),
    setWidgetsLocked: call('widgets:set-locked'),
    applyProfile: call('profiles:apply'),
    undoProfile: call('profiles:undo'),
    saveProfile: call('profiles:save-current'),
    updateProfile: call('profiles:update-from-current'),
    deleteProfile: call('profiles:delete'),
    onChanged: (listener) => ipcRenderer.on('settings:changed', () => listener()),
    setLauncherShortcut: call('launcher:set-shortcut'),
    openLauncher: call('launcher:open'),
    onOpenPage: (listener) => ipcRenderer.on('settings:open-page', (_event, page) => listener(page)),
    buildDiagnostics: call('diagnostics:build'),
    copyText: call('diagnostics:copy'),
    exportBackup: call('backup:export'),
    importBackup: call('backup:import'),
    openExternal: call('app:open-external'),
  },
});
