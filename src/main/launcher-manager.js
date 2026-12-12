// launcher-manager.js
// -------------------
// The quick launcher: press a keyboard shortcut (Ctrl+Alt+Space by default)
// anywhere in Windows, type a few letters, press Enter. It finds:
//   - apps and links in your dock
//   - themes and profiles
//   - DeskForge actions (Focus mode, open Settings, reload widgets, ...)
//
// The search itself is in launcher-search.js. This file builds the list of
// things to search, opens the launcher window and runs what you pick.

const path = require('path');
const { BrowserWindow, globalShortcut, screen } = require('electron');

const store = require('./settings-store');
const { search } = require('./launcher-search');

const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');

let launcherWindow = null;
let registeredShortcut = null;

// `deps` gives this module the other parts of the app it needs:
//   { dockItems(), launchDockItem(i), themes(), applyTheme(id), profiles(),
//     applyProfile(id), undoProfile(), setFocusMode(on), openSettings(page),
//     openMusic(), reloadWidgets(), toggleDock(), setWidgetsMinimised(bool), runScene(id) }
let deps = null;

// ---------------------------------------------------------------------------
// What can be searched
// ---------------------------------------------------------------------------

async function buildItems() {
  const settings = store.get();
  const items = [];

  (await deps.dockItems()).forEach((app, index) => {
    items.push({
      id: `app:${index}`,
      title: app.name,
      subtitle: 'Open app',
      icon: app.icon || null,
      iconUrl: app.iconUrl || null,
      keywords: 'app launch open',
    });
  });

  for (const profile of settings.profiles) {
    const on = profile.id === settings.activeProfileId;
    items.push({
      id: `profile:${profile.id}`,
      title: `Profile: ${profile.name}`,
      subtitle: on ? 'On now' : 'Switch theme, widgets and dock',
      icon: profile.icon,
      keywords: 'profile desktop mode',
    });
  }

  for (const theme of deps.themes()) {
    items.push({
      id: `theme:${theme.id}`,
      title: `Theme: ${theme.name}`,
      subtitle: theme.id === settings.activeThemeId ? 'On now' : `${theme.mode} theme`,
      icon: '🎨',
      accent: theme.accent,
      keywords: `theme wallpaper ${theme.mode}`,
    });
  }

  for (const scene of settings.scenes) {
    items.push({
      id: `scene:${scene.id}`,
      title: `Scene: ${scene.name}`,
      subtitle: `Open ${scene.apps.length} app${scene.apps.length === 1 ? '' : 's'} and lay them out`,
      icon: '🪟',
      glyph: 'scene',
      keywords: 'scene startup layout apps open arrange',
    });
  }

  const focusOn = settings.activeProfileId === 'focus';
  const actions = [
    settings.profiles.some((p) => p.id === 'focus') && {
      id: 'action:focus',
      title: focusOn ? 'Turn off Focus mode' : 'Turn on Focus mode',
      icon: '🎯',
      glyph: 'focus',
      keywords: 'focus concentrate distraction',
    },
    settings.previousDesktop && { id: 'action:undo', title: 'Undo profile: my old desktop', icon: '↩️', glyph: 'undo', keywords: 'undo back restore' },
    { id: 'action:music', title: 'Open Music player', icon: '🎵', glyph: 'music', keywords: 'music player youtube spotify songs play' },
    { id: 'action:settings', title: 'Open DeskForge Settings', icon: '🛠️', glyph: 'settings', keywords: 'settings preferences options' },
    { id: 'action:settings-widgets', title: 'Manage widgets', icon: '🧩', glyph: 'widgets', keywords: 'widgets settings' },
    { id: 'action:reload-widgets', title: 'Reload widgets', icon: '🔄', glyph: 'reload', keywords: 'refresh widgets' },
    { id: 'action:minimise-widgets', title: 'Minimise all widgets', icon: '➖', glyph: 'minimise', keywords: 'minimise minimize hide collapse widgets' },
    { id: 'action:restore-widgets', title: 'Restore all widgets', icon: '⤢', glyph: 'restore', keywords: 'restore show expand widgets' },
    { id: 'action:toggle-dock', title: settings.dock.enabled ? 'Hide the dock' : 'Show the dock', icon: '🚀', glyph: 'dock', keywords: 'dock taskbar' },
  ].filter(Boolean);
  for (const action of actions) items.push({ subtitle: 'DeskForge', ...action });

  return items;
}

async function searchItems(query) {
  return search(await buildItems(), String(query || '').slice(0, 100), 8);
}

// Run the item with this id. Ids look like "app:2" or "theme:ember".
async function run(id) {
  hide();
  const [kind, ...rest] = String(id).split(':');
  const value = rest.join(':');
  switch (kind) {
    case 'app':
      return deps.launchDockItem(Number(value));
    case 'theme':
      return deps.applyTheme(value);
    case 'profile':
      return deps.applyProfile(value);
    case 'scene':
      return deps.runScene(value);
    case 'action':
      if (value === 'focus') return deps.setFocusMode(store.get().activeProfileId !== 'focus');
      if (value === 'undo') return deps.undoProfile();
      if (value === 'settings') return deps.openSettings();
      if (value === 'music') return deps.openMusic();
      if (value === 'settings-widgets') return deps.openSettings('widgets');
      if (value === 'reload-widgets') return deps.reloadWidgets();
      if (value === 'toggle-dock') return deps.toggleDock();
      if (value === 'minimise-widgets') return deps.setWidgetsMinimised(true);
      if (value === 'restore-widgets') return deps.setWidgetsMinimised(false);
  }
  return null;
}

// ---------------------------------------------------------------------------
// The launcher window
// ---------------------------------------------------------------------------

function createWindow() {
  launcherWindow = new BrowserWindow({
    width: 620,
    height: 460,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  });
  // Clicking somewhere else closes the launcher, like the Start menu.
  launcherWindow.on('blur', hide);
  launcherWindow.on('closed', () => (launcherWindow = null));
  launcherWindow.loadFile(path.join(__dirname, '..', 'renderer', 'launcher', 'index.html'));
}

function show() {
  if (!launcherWindow) createWindow();
  // Open on the screen where the mouse is, a little above the middle.
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { x, y, width, height } = display.workArea;
  const [w] = launcherWindow.getSize();
  launcherWindow.setPosition(Math.round(x + (width - w) / 2), Math.round(y + height * 0.18));
  launcherWindow.webContents.send('launcher:opened');
  launcherWindow.show();
  launcherWindow.focus();
}

function hide() {
  if (launcherWindow && launcherWindow.isVisible()) launcherWindow.hide();
}

function toggle() {
  if (launcherWindow && launcherWindow.isVisible()) hide();
  else show();
}

// ---------------------------------------------------------------------------
// Keyboard shortcut
// ---------------------------------------------------------------------------

// Register the shortcut from settings. Returns { ok, shortcut, error }.
// Another app may already own the shortcut; then Windows says no, and we
// report that instead of failing silently.
function registerShortcut() {
  if (registeredShortcut) globalShortcut.unregister(registeredShortcut);
  registeredShortcut = null;
  const shortcut = store.get().launcherShortcut;
  if (!shortcut) return { ok: true, shortcut: '' };
  let ok = false;
  try {
    ok = globalShortcut.register(shortcut, toggle);
  } catch {
    ok = false;
  }
  if (ok) registeredShortcut = shortcut;
  return ok
    ? { ok: true, shortcut }
    : { ok: false, shortcut, error: 'Another app is already using this shortcut. Pick a different one.' };
}

function init(dependencies) {
  deps = dependencies;
  return registerShortcut();
}

function getWindow() {
  return launcherWindow;
}

module.exports = { init, registerShortcut, searchItems, run, show, hide, toggle, getWindow };
