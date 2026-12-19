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
//
// Keeping widgets in their own box
// --------------------------------
// Anyone can write a widget, so DeskForge treats widgets as untrusted:
//   - Each widget is served from its own address, deskforge-widget://<id>/,
//     instead of file://. A widget can only load files from its own folder,
//     not from the rest of your computer.
//   - Widgets can't use Node.js, and the main process only answers a few
//     harmless requests from them (see `handle` in main.js).
//   - Each widget gets its own storage (localStorage), separate from others.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, Menu, net, protocol, screen, shell } = require('electron');

const store = require('./settings-store');
const { validateWidgetManifest, isVisibleOnScreens, resolveWidgetFile } = require('./validation');
const { createPhotoStore } = require('./photo-store');

const BUILT_IN_DIR = path.join(__dirname, '..', '..', 'widgets');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
const SCHEME = 'deskforge-widget';

// Open widget windows, keyed by widget id.
const openWindows = new Map();

// Rules for what a widget page may load. Widgets may use inline styles and
// scripts, images and fonts from the web, and fetch web APIs (for example a
// quotes API), but nothing from your disk outside their own folder.
const WIDGET_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: https:",
  "font-src 'self' data: https:",
  "media-src 'self' https:",
  "connect-src 'self' https:",
  "object-src 'none'",
  "frame-src 'none'",
].join('; ');

// Pictures you add to a photo widget live in their own folder per widget
// (see photo-store.js). Made the first time it is needed, because Electron
// only knows where "userData" is once the app has started.
let photoStore = null;
function getPhotoStore() {
  if (!photoStore) photoStore = createPhotoStore(path.join(app.getPath('userData'), 'widget-photos'));
  return photoStore;
}

function userWidgetsDir() {
  const dir = path.join(app.getPath('userData'), 'widgets');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// Finding widgets
// ---------------------------------------------------------------------------

// Read every widget folder in `dir`.
function readWidgetsFrom(dir, source) {
  if (!fs.existsSync(dir)) return [];
  const widgets = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(dir, entry.name);
    const manifestPath = path.join(folder, 'widget.json');
    if (!fs.existsSync(manifestPath) || !fs.existsSync(path.join(folder, 'index.html'))) continue;
    try {
      const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const { manifest, warnings, error } = validateWidgetManifest(entry.name, data);
      if (error) throw new Error(error);
      warnings.forEach((w) => console.warn(`[DeskForge] Widget "${entry.name}": ${w}`));
      widgets.push({ id: entry.name, ...manifest, folder, source }); // source: 'built-in' or 'user'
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

// ---------------------------------------------------------------------------
// The deskforge-widget:// address
// ---------------------------------------------------------------------------

// Must run before the app is ready (Electron's rule for custom schemes).
function registerScheme() {
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

function registerProtocolHandler() {
  protocol.handle(SCHEME, async (request) => {
    // Look widgets up fresh, so newly added widget folders work straight away.
    const widgetsById = new Map(listWidgets().map((w) => [w.id.toLowerCase(), w]));
    const url = new URL(request.url);
    // deskforge-widget://<id>/__photos/<name> is one of the pictures you
    // added to that widget, and only that widget can ask for it.
    const photo = url.pathname.match(/^\/__photos\/([^/]+)$/);
    const file = photo
      ? widgetsById.has(url.hostname) && getPhotoStore().resolve(url.hostname, photo[1])
      : resolveWidgetFile(request.url, widgetsById);
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      return new Response('Not found', { status: 404 });
    }
    const response = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', WIDGET_CSP);
    return new Response(response.body, { status: response.status, headers });
  });
}

// ---------------------------------------------------------------------------
// Widget windows
// ---------------------------------------------------------------------------

function workAreas() {
  return screen.getAllDisplays().map((display) => display.workArea);
}

// Where a widget appears the first time: stacked down the right of the
// screen. `top` is how far down the stack has grown so far.
function defaultPosition(widget, top) {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: area.x + area.width - widget.width - 24,
    y: area.y + 24 + (top % Math.max(1, area.height - widget.height)),
  };
}

function widgetOptions(id) {
  return { scale: 1, opacity: 1, minimised: false, ...store.get().widgets.options[id] };
}

// A minimised widget shrinks to a small tab showing its name (the preload
// draws the tab, see src/preload/preload.js). The widget keeps running.
const MINI_SIZE = { width: 168, height: 44 };

// How big a widget's window should be right now, and its zoom.
function windowSize(widget) {
  const { scale, minimised } = widgetOptions(widget.id);
  if (minimised) return { ...MINI_SIZE, zoom: 1 };
  return { width: Math.round(widget.width * scale), height: Math.round(widget.height * scale), zoom: scale };
}

// What the widget page needs to draw its minimise button and tab.
function widgetState(widget) {
  return { name: widget.name, minimised: widgetOptions(widget.id).minimised };
}

function openWidget(widget, top) {
  const settings = store.get();
  const { opacity } = widgetOptions(widget.id);
  const { width, height, zoom } = windowSize(widget);

  // Use the saved position, unless that spot is no longer on any screen
  // (for example a second monitor was unplugged). Then start fresh.
  const saved = settings.widgets.positions[widget.id];
  const savedIsVisible = saved && isVisibleOnScreens({ ...saved, width, height }, workAreas());
  const { x, y } = savedIsVisible ? saved : defaultPosition({ ...widget, width, height }, top);

  const win = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false, // no title bar
    transparent: true, // see-through background, so widgets can have round corners
    resizable: false,
    movable: !settings.widgets.locked,
    skipTaskbar: true, // widgets don't get a taskbar button
    hasShadow: false,
    alwaysOnTop: settings.widgets.alwaysOnTop,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true, // widgets can't reach Node.js directly...
      sandbox: true, // ...only the small `window.deskforge` API
      zoomFactor: zoom,
    },
  });
  win.setOpacity(opacity);

  // Remember where the user dragged the widget to.
  win.on('moved', () => {
    const [newX, newY] = win.getPosition();
    const positions = { ...store.get().widgets.positions, [widget.id]: { x: newX, y: newY } };
    store.update({ widgets: { positions } });
  });

  // If a widget's page crashes, try once to load it again.
  let restarted = false;
  win.webContents.on('render-process-gone', (_event, details) => {
    console.warn(`[DeskForge] Widget "${widget.id}" stopped (${details.reason}).`);
    if (!restarted && !win.isDestroyed()) {
      restarted = true;
      win.webContents.reload();
    }
  });

  win.once('ready-to-show', () => win.showInactive());
  win.on('closed', () => openWindows.delete(widget.id));
  win.loadURL(`${SCHEME}://${widget.id.toLowerCase()}/index.html`);
  openWindows.set(widget.id, win);
}

// Close every widget window and open the enabled ones again.
// Used at start-up, by "Reload widgets" and after restoring a backup.
function reloadWidgets() {
  for (const win of openWindows.values()) win.destroy();
  openWindows.clear();
  syncWidgets();
}

// Make the open widget windows match the settings, touching as little as
// possible: close widgets that were switched off, open ones that were
// switched on, and update size/opacity/locking on the rest in place. Widgets
// that stay open keep running, so a focus timer doesn't reset just because
// you switched on another widget.
function syncWidgets() {
  const settings = store.get();
  const enabled = new Set(settings.widgets.enabled);
  const available = listWidgets();

  for (const [id, win] of openWindows) {
    if (!enabled.has(id) || !available.some((w) => w.id === id)) {
      win.destroy();
      openWindows.delete(id);
    }
  }

  let top = 0;
  for (const widget of available) {
    if (!enabled.has(widget.id)) continue;
    const win = openWindows.get(widget.id);
    if (win && !win.isDestroyed()) applyLiveOptions(widget, win);
    else openWidget(widget, top);
    top += windowSize(widget).height;
  }
}

// Update an open widget window's size, zoom, opacity and locking.
function applyLiveOptions(widget, win) {
  const settings = store.get();
  const { opacity } = widgetOptions(widget.id);
  const { width, height, zoom } = windowSize(widget);
  const [currentWidth, currentHeight] = win.getSize();
  if (currentWidth !== width || currentHeight !== height) {
    win.setResizable(true); // Windows won't resize a non-resizable window by code otherwise
    win.setSize(width, height);
    win.setResizable(false);
  }
  win.webContents.setZoomFactor(zoom);
  win.webContents.send('widget:state', widgetState(widget));
  win.setOpacity(opacity);
  win.setMovable(!settings.widgets.locked);
  win.setAlwaysOnTop(settings.widgets.alwaysOnTop);
}

function setWidgetEnabled(id, enabled) {
  const current = new Set(store.get().widgets.enabled);
  if (enabled) current.add(id);
  else current.delete(id);
  store.update({ widgets: { enabled: [...current] } });
  syncWidgets();
}

// Change one widget's size or see-through-ness: { scale, opacity }.
function setWidgetOptions(id, changes) {
  const options = { ...store.get().widgets.options, [id]: { ...widgetOptions(id), ...changes } };
  store.update({ widgets: { options } });
  syncWidgets();
}

// Minimise (true) or restore (false) the widget that owns `webContents`.
// The id comes from our own records, never from the widget itself.
function setMinimised(webContents, minimised) {
  const id = widgetIdFor(webContents);
  if (id) setWidgetOptions(id, { minimised: Boolean(minimised) });
}

// Minimise or restore every widget at once (tray menu and quick launcher).
function setAllMinimised(minimised) {
  const options = { ...store.get().widgets.options };
  for (const id of store.get().widgets.enabled) {
    options[id] = { ...widgetOptions(id), minimised: Boolean(minimised) };
  }
  store.update({ widgets: { options } });
  syncWidgets();
}

function getState(webContents) {
  const id = widgetIdFor(webContents);
  const widget = id && listWidgets().find((w) => w.id === id);
  return widget ? widgetState(widget) : null;
}

function setLocked(locked) {
  store.update({ widgets: { locked: Boolean(locked) } });
  syncWidgets();
}

function setAlwaysOnTop(onTop) {
  store.update({ widgets: { alwaysOnTop: Boolean(onTop) } });
  syncWidgets();
}

// Put every widget back in its starting place (without restarting them).
function resetPositions() {
  store.update({ widgets: { positions: {} } });
  let top = 0;
  for (const widget of listWidgets()) {
    const win = openWindows.get(widget.id);
    if (!win || win.isDestroyed()) continue;
    const [width, height] = win.getSize();
    const { x, y } = defaultPosition({ ...widget, width, height }, top);
    win.setPosition(x, y);
    top += height;
  }
}

// After screens change, bring back any widget that is now off every screen.
function rescueOffscreen() {
  const areas = workAreas();
  let top = 0;
  for (const widget of listWidgets()) {
    const win = openWindows.get(widget.id);
    if (!win || win.isDestroyed()) continue;
    const [x, y] = win.getPosition();
    const [width, height] = win.getSize();
    if (!isVisibleOnScreens({ x, y, width, height }, areas)) {
      const spot = defaultPosition({ ...widget, width, height }, top);
      win.setPosition(spot.x, spot.y);
    }
    top += height;
  }
}

function openUserWidgetsFolder() {
  shell.openPath(userWidgetsDir());
}

function getWindows() {
  return [...openWindows.values()];
}

// Which widget does this web page belong to? We trust the main process's own
// records here, never anything a widget says about itself.
function widgetIdFor(webContents) {
  for (const [id, win] of openWindows) {
    if (!win.isDestroyed() && win.webContents === webContents) return id;
  }
  return null;
}

// The menu you get when you right-click a widget.
function showContextMenu(webContents, openSettings) {
  const id = widgetIdFor(webContents);
  if (!id) return;
  const { scale, opacity, minimised } = widgetOptions(id);
  const { locked } = store.get().widgets;

  const sizeItems = [0.75, 1, 1.25, 1.5].map((value) => ({
    label: `${Math.round(value * 100)}%`,
    type: 'radio',
    checked: Math.abs(scale - value) < 0.01,
    click: () => setWidgetOptions(id, { scale: value }),
  }));
  const opacityItems = [1, 0.85, 0.7, 0.5].map((value) => ({
    label: value === 1 ? 'Solid' : `${Math.round(value * 100)}%`,
    type: 'radio',
    checked: Math.abs(opacity - value) < 0.01,
    click: () => setWidgetOptions(id, { opacity: value }),
  }));

  Menu.buildFromTemplate([
    {
      label: minimised ? 'Restore this widget' : 'Minimise this widget',
      click: () => setWidgetOptions(id, { minimised: !minimised }),
    },
    { type: 'separator' },
    { label: 'Size', submenu: sizeItems },
    { label: 'Opacity', submenu: opacityItems },
    { label: 'Lock all widgets in place', type: 'checkbox', checked: locked, click: () => setLocked(!locked) },
    { type: 'separator' },
    { label: 'Reload this widget', click: () => webContents.reload() },
    { label: 'Hide this widget', click: () => setWidgetEnabled(id, false) },
    { type: 'separator' },
    { label: 'DeskForge Settings', click: openSettings },
  ]).popup({ window: BrowserWindow.fromWebContents(webContents) });
}

module.exports = {
  registerScheme,
  registerProtocolHandler,
  listWidgets,
  reloadWidgets,
  syncWidgets,
  rescueOffscreen,
  setAlwaysOnTop,
  setWidgetEnabled,
  setWidgetOptions,
  setMinimised,
  setAllMinimised,
  getState,
  setLocked,
  resetPositions,
  openUserWidgetsFolder,
  getWindows,
  showContextMenu,
  widgetIdFor,
  getPhotoStore,
};
