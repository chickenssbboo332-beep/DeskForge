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
//   --df-fill          a soft see-through fill for buttons, chips and bar tracks
//   --df-fill-hover    the same, a little stronger (for :hover)
//   --df-strong        the strongest colour: white in dark mode, near-black in light
//   --df-on-strong     text colour to put on top of --df-strong
//   --df-radius        the corner radius DeskForge uses for cards (18px)
//   --df-blur          the frosted-glass blur, ready for backdrop-filter
//   --df-shadow        a soft shadow for floating cards
//   --df-ease          a smooth "ease out" curve for animations
// and <html data-mode="dark"> or <html data-mode="light">.
//
// Design tip: keep widgets mostly black, white and grey, and use the
// accent for just one thing (a progress ring, today's date, ...). That is
// what makes a desktop feel calm instead of busy.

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
    '--df-accent-soft': `rgba(${r}, ${g}, ${b}, 0.2)`,
    // Glass: dark and quite see-through, so the wallpaper glows through.
    '--df-surface': dark ? 'rgba(14, 14, 16, 0.46)' : 'rgba(255, 255, 255, 0.58)',
    '--df-border': dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.07)',
    '--df-text': dark ? '#f5f5f7' : '#111114',
    '--df-text-muted': dark ? 'rgba(245, 245, 247, 0.56)' : 'rgba(17, 17, 20, 0.55)',
    '--df-fill': dark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(0, 0, 0, 0.06)',
    '--df-fill-hover': dark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.1)',
    '--df-strong': dark ? '#f5f5f7' : '#111114',
    '--df-on-strong': dark ? '#111114' : '#f5f5f7',
    '--df-radius': '18px',
    '--df-blur': 'blur(28px) saturate(150%)',
    '--df-shadow': dark ? '0 12px 32px rgba(0, 0, 0, 0.28)' : '0 12px 32px rgba(0, 0, 0, 0.12)',
    '--df-ease': 'cubic-bezier(0.22, 1, 0.36, 1)',
    '--df-font': '"Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", "Inter", system-ui, sans-serif',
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
// Minimising widgets
// ---------------------------------------------------------------------------
//
// Every widget gets a small "–" button in its top-right corner (it appears
// when the mouse is over the widget). Clicking it shrinks the widget to a
// little tab with its name; clicking the tab brings it back. The widget's
// page keeps running underneath, so a focus timer doesn't stop.
//
// DeskForge draws the button and tab itself, inside a "shadow root" so the
// widget's own CSS can't break them (and they can't break the widget).

const FRAME_CSS = `
  :host { all: initial; }
  .min {
    position: fixed; top: 6px; right: 6px; z-index: 2147483647;
    width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--df-border, rgba(255,255,255,.15));
    background: var(--df-surface, rgba(20,22,28,.7)); color: var(--df-text, #fff);
    font: 600 15px/1 var(--df-font, system-ui); cursor: pointer; padding: 0;
    display: grid; place-items: center;
    opacity: 0; transform: scale(.85); transition: opacity .15s, transform .15s;
    -webkit-app-region: no-drag;
  }
  .hover .min, .min:focus-visible { opacity: 1; transform: none; }
  .min:hover { background: var(--df-accent, #4f8cff); color: #fff; }
  .tab {
    position: fixed; inset: 4px; z-index: 2147483647; box-sizing: border-box;
    display: flex; align-items: center; gap: 8px; padding: 0 6px 0 4px;
    border-radius: 12px; border: 1px solid var(--df-border, rgba(255,255,255,.15));
    background: var(--df-surface, rgba(20,22,28,.75)); color: var(--df-text, #fff);
    backdrop-filter: blur(14px); font: 600 13px/1 var(--df-font, system-ui);
    box-shadow: 0 6px 18px rgba(0,0,0,.25);
    animation: pop .18s ease-out;
  }
  .grip {
    align-self: stretch; width: 14px; display: grid; place-items: center;
    color: var(--df-text-muted, rgba(255,255,255,.6)); font-size: 11px; letter-spacing: -2px;
    -webkit-app-region: drag; cursor: grab;
  }
  .open {
    flex: 1; min-width: 0; height: 30px; display: flex; align-items: center; gap: 8px;
    border: 0; background: none; color: inherit; font: inherit; cursor: pointer; padding: 0 4px;
    border-radius: 8px; -webkit-app-region: no-drag;
  }
  .open:hover { background: var(--df-accent-soft, rgba(79,140,255,.22)); }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--df-accent, #4f8cff); flex: none; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; text-align: left; }
  .up { color: var(--df-text-muted, rgba(255,255,255,.6)); font-size: 12px; }
  @keyframes pop { from { opacity: 0; transform: scale(.92); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;

function setUpWidgetFrame() {
  const host = document.createElement('deskforge-frame');
  // Put it on <html>, outside <body>, so hiding the body leaves it visible.
  document.documentElement.append(host);
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = FRAME_CSS;
  const wrap = document.createElement('div');
  root.append(style, wrap);

  // While minimised, hide the widget's own page (it keeps running).
  const hidePage = document.createElement('style');
  hidePage.textContent =
    'html, body { background: transparent !important; } body { visibility: hidden !important; }';

  const minimise = (value) => ipcRenderer.invoke('widget:set-minimised', value);

  function draw({ name, minimised }) {
    wrap.replaceChildren();
    if (minimised) {
      document.head.append(hidePage);
      const tab = document.createElement('div');
      tab.className = 'tab';
      const grip = document.createElement('span');
      grip.className = 'grip';
      grip.textContent = '⋮⋮';
      grip.title = 'Drag to move';
      const open = document.createElement('button');
      open.className = 'open';
      open.title = `Show ${name}`;
      open.setAttribute('aria-label', `Show the ${name} widget`);
      const dot = document.createElement('span');
      dot.className = 'dot';
      const label = document.createElement('span');
      label.className = 'name';
      label.textContent = name; // textContent, so a widget name can't inject HTML
      const up = document.createElement('span');
      up.className = 'up';
      up.textContent = '⤢';
      open.append(dot, label, up);
      open.addEventListener('click', () => minimise(false));
      tab.append(grip, open);
      wrap.append(tab);
    } else {
      hidePage.remove();
      const button = document.createElement('button');
      button.className = 'min';
      button.textContent = '–';
      button.title = 'Minimise';
      button.setAttribute('aria-label', `Minimise the ${name} widget`);
      button.addEventListener('click', () => minimise(true));
      wrap.append(button);
    }
  }

  // Show the "–" button only while the mouse is over the widget.
  document.documentElement.addEventListener('mouseenter', () => wrap.classList.add('hover'));
  document.documentElement.addEventListener('mouseleave', () => wrap.classList.remove('hover'));

  ipcRenderer.on('widget:state', (_event, state) => draw(state));
  ipcRenderer.invoke('widget:get-state').then((state) => state && draw(state));
}

if (isWidget) window.addEventListener('DOMContentLoaded', setUpWidgetFrame);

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
  openMusic: call('music:open'), // optional: 'youtube-music', 'youtube' or 'spotify'
  // Your own pictures, for photo widgets. Each widget has its own set.
  photos: {
    list: call('photos:list'), // [{ id, url, name, takenAt, addedAt }]
    add: call('photos:add'), // opens a file picker; DeskForge copies the pictures
    remove: call('photos:remove'), // (id)
    removeAll: call('photos:remove-all'),
  },
  platform: process.platform,

  // --- For the dock ---
  dock: {
    getItems: call('dock:get-items'),
    getSettings: call('dock:get-settings'),
    launch: call('dock:launch'),
    setMouseThrough: call('dock:set-mouse-through'),
    addFiles: call('dock:add-files'),
    openSettings: call('app:open-settings'),
    setMinimised: call('dock:set-minimised'),
    onRefresh: (listener) => ipcRenderer.on('dock:refresh', () => listener()),
    // Turn a dropped File into its path on disk.
    pathForFile: (file) => webUtils.getPathForFile(file),
  },

  // --- For the Music player window only (src/renderer/music) ---
  music: {
    getState: call('music:get-state'),
    showSource: call('music:show-source'),
    navigate: call('music:navigate'), // 'back', 'forward', 'reload' or 'home'
    youtubeControl: call('music:youtube-control'), // 'toggle', 'next' or 'previous'
    setPrefs: call('music:set-prefs'),
    onState: (listener) => ipcRenderer.on('music:state', (_event, state) => listener(state)),
    onPlaying: (listener) => ipcRenderer.on('music:playing', (_event, playing) => listener(playing)),
    onLoadFailed: (listener) => ipcRenderer.on('music:load-failed', (_event, info) => listener(info)),
    spotify: {
      status: call('music:spotify-status'),
      connect: call('music:spotify-connect'),
      cancel: call('music:spotify-cancel'),
      disconnect: call('music:spotify-disconnect'),
      profile: call('music:spotify-profile'),
      search: call('music:spotify-search'),
      playlists: call('music:spotify-playlists'),
      devices: call('music:spotify-devices'),
      player: call('music:spotify-player'),
      play: call('music:spotify-play'),
      control: call('music:spotify-control'),
      openApp: call('music:open-spotify-app'),
      openInApp: call('music:open-in-spotify-app'),
      openDashboard: call('music:open-spotify-dashboard'),
    },
  },

  // --- For the quick launcher ---
  launcher: {
    search: call('launcher:search'),
    run: call('launcher:run'),
    hide: call('launcher:hide'),
    onOpened: (listener) => ipcRenderer.on('launcher:opened', () => listener()),
  },

  // --- For DeskForge's see-through screen overlay (snap zones, hot corners, focus dimming) ---
  overlay: {
    onUpdate: (listener) => ipcRenderer.on('overlay:update', (_event, scene) => listener(scene)),
  },

  // --- For live wallpaper windows (src/renderer/live-wallpaper) ---
  live: {
    getConfig: call('live:get-config'),
    onConfig: (listener) => ipcRenderer.on('live:config', (_event, config) => listener(config)),
    report: call('live:report'),
  },

  // --- For the Settings window only (the main process checks this) ---
  settings: {
    get: call('settings:get'),
    getUpdateState: call('updates:get'),
    checkForUpdates: call('updates:check'),
    downloadUpdate: call('updates:download'),
    installUpdate: call('updates:install'),
    onUpdateState: (listener) => ipcRenderer.on('updates:state', (_event, state) => listener(state)),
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
    listSnapLayouts: call('snap:layouts'),
    updateSnapZones: call('snap:update'),
    trySnapZones: call('snap:try'),
    getDesktopStatus: call('desktop:status'),
    listTaskbarStyles: call('taskbar:styles'),
    updateTaskbar: call('taskbar:update'),
    listCornerActions: call('corners:actions'),
    updateHotCorners: call('corners:update'),
    tryCornerAction: call('corners:try'),
    updateFocusDim: call('dim:update'),
    listLiveScenes: call('live:scenes'),
    updateLiveWallpaper: call('live:update'),
    getLiveStatus: call('live:status'),
    addCustomWallpaper: call('live:add-custom'),
    listPacks: call('packs:list'),
    applyPack: call('packs:apply'),
    undoPack: call('packs:undo'),
    exportPack: call('packs:export'),
    importPack: call('packs:import'),
    deletePack: call('packs:delete'),
    updateCustomWallpaper: call('live:update-custom'),
    removeCustomWallpaper: call('live:remove-custom'),
    saveScene: call('scenes:save'),
    deleteScene: call('scenes:delete'),
    runScene: call('scenes:run'),
    chooseSceneApps: call('scenes:choose-apps'),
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
    startersChanged: call('profiles:starters-changed'),
    restoreStarters: call('profiles:restore-starters'),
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
