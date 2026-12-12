// widget-manager.js
// -----------------
// Finds widgets and opens each one in its own small, see-through window.
//
// A widget is a folder with two files:
//
//   my-widget/
//     widget.json   <- name, size and a short description
//     index.html    <- the widget itself: plain HTML, CSS and JavaScript
//
// DeskForge looks for widgets in two places:
//   1. the /widgets folder that ships with the app
//   2. your own widgets folder (Settings > Widgets > "Open my widgets folder"),
//      which on Windows is %APPDATA%\DeskForge\widgets
// Drop a widget folder into the second one and it shows up in Settings.

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, screen, shell } = require('electron');

const store = require('./settings-store');

const BUILT_IN_DIR = path.join(__dirname, '..', '..', 'widgets');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');

// Open widget windows, keyed by widget id.
const openWindows = new Map();

function userWidgetsDir() {
  const dir = path.join(app.getPath('userData'), 'widgets');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Read every widget folder in `dir`.
function readWidgetsFrom(dir, source) {
  if (!fs.existsSync(dir)) return [];
  const widgets = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(dir, entry.name);
    const manifestPath = path.join(folder, 'widget.json');
    const htmlPath = path.join(folder, 'index.html');
    if (!fs.existsSync(manifestPath) || !fs.existsSync(htmlPath)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      widgets.push({
        id: entry.name,
        name: manifest.name || entry.name,
        description: manifest.description || '',
        author: manifest.author || '',
        width: manifest.width || 260,
        height: manifest.height || 160,
        htmlPath,
        source, // 'built-in' or 'user'
      });
    } catch (err) {
      console.warn(`[DeskForge] Skipping widget "${entry.name}": ${err.message}`);
    }
  }
  return widgets;
}

function listWidgets() {
  const byId = new Map();
  // User widgets come second, so a user widget with the same folder name
  // replaces the built-in one. That makes it easy to customise a widget.
  for (const widget of readWidgetsFrom(BUILT_IN_DIR, 'built-in')) byId.set(widget.id, widget);
  for (const widget of readWidgetsFrom(userWidgetsDir(), 'user')) byId.set(widget.id, widget);
  return [...byId.values()];
}

// Where a widget appears the first time: stacked down the right of the
// screen. `top` is how far down the stack has grown so far.
function defaultPosition(widget, top) {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: area.x + area.width - widget.width - 24,
    y: area.y + 24 + top,
  };
}

function openWidget(widget, top) {
  const settings = store.get();
  const saved = settings.widgets.positions[widget.id];
  const { x, y } = saved || defaultPosition(widget, top);

  const win = new BrowserWindow({
    x,
    y,
    width: widget.width,
    height: widget.height,
    frame: false, // no title bar
    transparent: true, // see-through background, so widgets can have round corners
    resizable: false,
    skipTaskbar: true, // widgets don't get a taskbar button
    hasShadow: false,
    alwaysOnTop: settings.widgets.alwaysOnTop,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true, // widgets can't reach Node.js directly...
      sandbox: true, // ...only the small `window.deskforge` API
    },
  });

  // Links in widgets open in the normal web browser, not inside the widget.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  // Remember where the user dragged the widget to.
  win.on('moved', () => {
    const [newX, newY] = win.getPosition();
    const positions = { ...store.get().widgets.positions, [widget.id]: { x: newX, y: newY } };
    store.update({ widgets: { positions } });
  });

  win.once('ready-to-show', () => win.showInactive());
  win.on('closed', () => openWindows.delete(widget.id));
  win.loadFile(widget.htmlPath);
  openWindows.set(widget.id, win);
}

// Close every widget window and open the enabled ones again.
function reloadWidgets() {
  for (const win of openWindows.values()) win.destroy();
  openWindows.clear();

  const enabled = store.get().widgets.enabled;
  let top = 0;
  for (const widget of listWidgets()) {
    if (!enabled.includes(widget.id)) continue;
    openWidget(widget, top);
    top += widget.height; // the next widget goes underneath this one
  }
}

function setWidgetEnabled(id, enabled) {
  const current = new Set(store.get().widgets.enabled);
  if (enabled) current.add(id);
  else current.delete(id);
  store.update({ widgets: { enabled: [...current] } });
  reloadWidgets();
}

function resetPositions() {
  store.update({ widgets: { positions: {} } });
  reloadWidgets();
}

function openUserWidgetsFolder() {
  shell.openPath(userWidgetsDir());
}

function getWindows() {
  return [...openWindows.values()];
}

module.exports = {
  listWidgets,
  reloadWidgets,
  setWidgetEnabled,
  resetPositions,
  openUserWidgetsFolder,
  getWindows,
};
