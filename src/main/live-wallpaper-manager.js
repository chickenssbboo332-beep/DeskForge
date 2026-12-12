// live-wallpaper-manager.js
// -------------------------
// Live wallpapers: an animated scene where your wallpaper normally is,
// behind the desktop icons, on every screen.
//
// For each screen we open a plain window that fills it and shows
// src/renderer/live-wallpaper/index.html. On Windows the window helper then
// tucks that window behind the desktop icons (see "wallpaper" in
// native/window-helper.cs), so icons, right-click menus and everything else
// on the desktop keep working. On Linux the window is a "desktop" type
// window, which window managers put at the very back by themselves.
//
// To save power the animation rests while a maximised or full-screen app
// covers the screen (you can't see it anyway), and on battery if you like.
// When live wallpapers are switched off, the normal wallpaper comes back.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { BrowserWindow, screen, session, desktopCapturer, powerMonitor } = require('electron');

const store = require('./settings-store');
const helper = require('./window-helper');
const watcher = require('./desktop-watcher');
const desktop = require('./windows-desktop');
const { getWeather } = require('./data-services');
const { shouldPause } = require('./live-wallpaper');

const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
const PAGE = path.join(__dirname, '..', 'renderer', 'live-wallpaper', 'index.html');
// Live wallpapers get their own browser "session", so the one permission
// they need (hearing the PC's sound) never applies to any other window.
const PARTITION = 'deskforge-live';

// display id -> { window, displayId, host, paused, reason }
const screens = new Map();
let deps = { theme: () => null };
let weather = null;
let weatherTimer = null;
let watching = false;
let sessionReady = false;
// What the windows last told us about the music, for Settings.
let musicStatus = { music: 'off', detail: '' };

// ---------------------------------------------------------------------------
// Permissions for the live wallpaper session
// ---------------------------------------------------------------------------

function isLiveContents(contents) {
  return [...screens.values()].some((entry) => !entry.window.isDestroyed() && entry.window.webContents === contents);
}

function setUpSession() {
  if (sessionReady) return;
  sessionReady = true;
  const live = session.fromPartition(PARTITION);
  const musicAllowed = (contents) => store.get().liveWallpaper.music && isLiveContents(contents);
  live.setPermissionRequestHandler((contents, permission, callback) =>
    callback(['media', 'display-capture'].includes(permission) && musicAllowed(contents))
  );
  live.setPermissionCheckHandler((contents, permission) =>
    ['media', 'display-capture'].includes(permission) && Boolean(contents) && musicAllowed(contents)
  );
  // getDisplayMedia() in a live wallpaper: answer with the PC's sound
  // ("loopback", Windows only). A screen has to be offered too, but the
  // page stops that part straight away and never looks at it.
  // Only live wallpaper windows use this session, so checking the setting
  // is enough here.
  live.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      if (process.platform !== 'win32' || !musicAllowedFromAny()) {
        callback({});
        return;
      }
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
      if (!sources.length) callback({});
      else callback({ video: sources[0], audio: 'loopback' });
    } catch {
      callback({});
    }
  });
}

function musicAllowedFromAny() {
  return store.get().liveWallpaper.music && screens.size > 0;
}

// ---------------------------------------------------------------------------
// What each window is told
// ---------------------------------------------------------------------------

function configFor(entry) {
  const settings = store.get();
  const theme = deps.theme() || {};
  const live = settings.liveWallpaper;
  // Your own picture or video: the page shows it from its file.
  let scene = live.scene;
  let custom = null;
  if (scene === 'custom') {
    const item = live.custom.find((c) => c.id === live.customId);
    if (item && fs.existsSync(item.file)) {
      custom = { url: pathToFileURL(item.file).href, kind: item.kind, motion: item.motion, gif: /\.gif$/i.test(item.file) };
    } else {
      // The file was moved or deleted: show a built-in scene instead (Settings says why).
      scene = 'aurora';
    }
  }
  return {
    scene,
    custom,
    speed: live.speed,
    fps: live.fps,
    music: live.music,
    accent: theme.accent || '#4f8cff',
    mode: theme.mode === 'light' ? 'light' : 'dark',
    reduceMotion: settings.reduceMotion,
    weather: weather && { sky: weather.sky, isDay: weather.isDay },
    sun: { sunrise: weather?.sunrise ?? null, sunset: weather?.sunset ?? null },
    paused: Boolean(entry?.paused),
  };
}

function sendConfig(entry) {
  if (!entry.window.isDestroyed()) entry.window.webContents.send('live:config', configFor(entry));
}

function broadcast() {
  for (const entry of screens.values()) sendConfig(entry);
}

// Weather and sunrise/sunset, for Living sky and Tide. Refreshed every 15
// minutes (the weather service keeps its own cache too).
async function refreshWeather() {
  const { location, temperatureUnit } = store.get();
  try {
    weather = await getWeather(location, temperatureUnit);
    broadcast();
  } catch {
    // Offline: scenes fall back to a 7am-7pm day and a clear sky.
  }
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

function createFor(display) {
  setUpSession();
  const win = new BrowserWindow({
    ...display.bounds,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    backgroundColor: '#000000',
    title: 'DeskForge live wallpaper',
    // Linux: window managers keep "desktop" windows at the very back.
    ...(process.platform === 'linux' && { type: 'desktop' }),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      partition: PARTITION,
      // Keep animating even though the window is never "focused".
      backgroundThrottling: false,
    },
  });
  const entry = { window: win, displayId: display.id, host: 'pending', paused: false, reason: '' };
  screens.set(display.id, entry);
  win.on('closed', () => {
    if (screens.get(display.id) === entry) screens.delete(display.id);
  });
  win.webContents.once('did-finish-load', async () => {
    if (win.isDestroyed()) return;
    sendConfig(entry);
    if (helper.isWindows) {
      try {
        const answer = String((await helper.attachToDesktop(win)) || 'none');
        entry.host = answer.startsWith('none') ? 'none' : answer;
        entry.why = answer.startsWith('none:') ? answer.slice(5).trim() : '';
        if (entry.host === 'none') console.warn('[DeskForge] Live wallpaper: could not go behind the icons:', answer);
      } catch (err) {
        entry.host = 'none';
        entry.why = err.message;
        console.warn('[DeskForge] Live wallpaper: could not go behind the icons:', err.message);
      }
      // Never cover the desktop icons: if we couldn't get behind them,
      // don't show the window at all (Settings explains).
      if (entry.host === 'none') return;
    } else {
      entry.host = process.platform === 'linux' ? 'desktop-window' : 'window';
    }
    if (!win.isDestroyed()) win.showInactive();
    if (store.get().liveWallpaper.music) startMusic(entry);
  });
  win.loadFile(PAGE);
  return entry;
}

// Ask the page to start listening. executeJavaScript(…, true) counts as a
// user action, which Chromium needs before it shares sound.
function startMusic(entry) {
  if (entry.window.isDestroyed()) return;
  entry.window.webContents
    .executeJavaScript('window.startMusic && window.startMusic()', true)
    .catch((err) => (musicStatus = { music: 'unavailable', detail: err.message }));
}

function destroyAll() {
  for (const entry of screens.values()) if (!entry.window.isDestroyed()) entry.window.destroy();
  screens.clear();
}

// ---------------------------------------------------------------------------
// Resting when nobody can see it
// ---------------------------------------------------------------------------

function onDesktopState(state) {
  const settings = store.get().liveWallpaper;
  const active = state?.active ? { ...state.active, rect: helper.toDip(state.active.bounds) } : null;
  // DeskForge's own windows (Settings, widgets) never pause it.
  const mine = active && active.pid === process.pid;
  updatePauses(mine ? null : active, settings);
}

function updatePauses(active, settings = store.get().liveWallpaper) {
  const onBattery = powerMonitor.isOnBatteryPower?.() || false;
  for (const display of screen.getAllDisplays()) {
    const entry = screens.get(display.id);
    if (!entry) continue;
    const { paused, reason } = shouldPause({ active, display, settings, onBattery });
    if (paused !== entry.paused) {
      entry.paused = paused;
      entry.reason = reason;
      sendConfig(entry);
    }
  }
}

function watchDesktop(on) {
  if (on && !watching) watcher.subscribe(onDesktopState);
  if (!on && watching) watcher.unsubscribe(onDesktopState);
  watching = on;
}

// ---------------------------------------------------------------------------
// Switching on, off and changing
// ---------------------------------------------------------------------------

let wasOn = false;

// Make the windows match the settings: open, close, or just update them.
function refresh() {
  const settings = store.get().liveWallpaper;
  if (!settings.enabled) {
    watchDesktop(false);
    clearInterval(weatherTimer);
    weatherTimer = null;
    if (screens.size) destroyAll();
    if (wasOn) desktop.repaintWallpaper().catch(() => {});
    wasOn = false;
    musicStatus = { music: 'off', detail: '' };
    return;
  }
  wasOn = true;
  const displays = screen.getAllDisplays();
  const ids = new Set(displays.map((d) => d.id));
  // Close windows for screens that are gone, or that moved or changed size
  // (a window behind the icons can't simply be moved, so it is reopened).
  for (const [id, entry] of screens) {
    const display = displays.find((d) => d.id === id);
    const b = display?.bounds;
    const old = entry.bounds;
    if (!ids.has(id) || !old || old.x !== b.x || old.y !== b.y || old.width !== b.width || old.height !== b.height) {
      if (!entry.window.isDestroyed()) entry.window.destroy();
      screens.delete(id);
    }
  }
  for (const display of displays) {
    if (!screens.has(display.id)) createFor(display).bounds = { ...display.bounds };
  }
  if (!weatherTimer) {
    refreshWeather();
    weatherTimer = setInterval(refreshWeather, 15 * 60 * 1000);
  }
  watchDesktop(helper.isWindows && settings.pauseWhenCovered);
  if (!settings.pauseWhenCovered) updatePauses(null, settings);
  if (!settings.music) musicStatus = { music: 'off', detail: '' };
  else for (const entry of screens.values()) if (entry.host !== 'pending' && entry.host !== 'none') startMusic(entry);
  broadcast();
}

function init(options) {
  deps = { ...deps, ...options };
  // Plugging in or unplugging the charger can pause or resume.
  powerMonitor.on('on-battery', () => updatePauses(null));
  powerMonitor.on('on-ac', () => updatePauses(null));
  refresh();
}

// Called when DeskForge quits: close the windows and bring back the normal
// wallpaper, so the desktop isn't left showing the last frame.
async function beforeQuit() {
  if (!screens.size) return;
  destroyAll();
  await desktop.repaintWallpaper().catch(() => {});
}

// For Settings: is it running, where did it go, is it resting, is it listening?
function getStatus() {
  const entries = [...screens.values()];
  return {
    on: store.get().liveWallpaper.enabled,
    screens: entries.map(({ host, paused, reason, why }) => ({ host, paused, reason, why: why || '' })),
    behindIcons: entries.length > 0 && entries.every((e) => e.host === 'workerw' || e.host === 'progman'),
    failed: entries.some((e) => e.host === 'none'),
    customMissing: (() => {
      const live = store.get().liveWallpaper;
      if (live.scene !== 'custom') return false;
      const item = live.custom.find((c) => c.id === live.customId);
      return !item || !fs.existsSync(item.file);
    })(),
    music: musicStatus,
  };
}

// The page tells us how listening went.
function report(contents, info) {
  if (!isLiveContents(contents) || !info) return;
  const music = ['listening', 'unavailable', 'off'].includes(info.music) ? info.music : 'off';
  musicStatus = { music, detail: String(info.detail || '').slice(0, 200) };
}

function getConfigFor(contents) {
  const entry = [...screens.values()].find((e) => !e.window.isDestroyed() && e.window.webContents === contents);
  return configFor(entry);
}

function getWindows() {
  return [...screens.values()].map((e) => e.window).filter((w) => !w.isDestroyed());
}

module.exports = { init, refresh, refreshWeather, broadcast, beforeQuit, getStatus, report, getConfigFor, getWindows };
