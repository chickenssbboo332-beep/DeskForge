// overlay-manager.js
// ------------------
// A see-through window over each screen that DeskForge can draw on, for
// example the snap zones you see while dragging a window with Shift held,
// or the little ripple when a hot corner fires.
//
// The overlay never takes the mouse or the keyboard: clicks go straight
// through to whatever is underneath, and it never shows on the taskbar.
// Windows are only created while there is something to draw, and hidden
// again (not destroyed) afterwards so the next time is instant.

const path = require('path');
const { BrowserWindow, screen } = require('electron');

const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
const PAGE = path.join(__dirname, '..', 'renderer', 'overlay', 'index.html');

// display id -> { window, ready, scene }
const overlays = new Map();

function createOverlay(display) {
  const win = new BrowserWindow({
    ...display.bounds,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true);
  win.setVisibleOnAllWorkspaces?.(true);
  const entry = { window: win, ready: false, scene: null, displayId: display.id };
  win.webContents.once('did-finish-load', () => {
    entry.ready = true;
    if (entry.scene) send(entry);
  });
  win.on('closed', () => overlays.delete(display.id));
  win.loadFile(PAGE);
  return entry;
}

function send(entry) {
  if (!entry.ready || entry.window.isDestroyed()) return;
  entry.window.webContents.send('overlay:update', entry.scene);
  const hasSomething = showsSomething(entry.scene);
  if (hasSomething && !entry.window.isVisible()) entry.window.showInactive();
  // Let the fade-out finish before hiding the window.
  if (!hasSomething && entry.window.isVisible()) {
    clearTimeout(entry.hideTimer);
    entry.hideTimer = setTimeout(() => {
      if (!entry.window.isDestroyed() && !showsSomething(entry.scene)) entry.window.hide();
    }, 400);
  }
}

const showsSomething = (scene) => Boolean(scene?.zones?.length || scene?.pulse || scene?.dim);

// Draw `scene` on one screen. Rectangles in the scene are in screen
// coordinates (DIPs); they are made relative to that screen here.
// scene: { accent, zones: [{ x, y, width, height, index, active }], pulse: { x, y },
//          dim: { area, hole, strength, live } }
// Each part is kept until a new value for it arrives, so snap zones, the
// hot corner ripple and focus dimming can share one screen.
function show(display, scene) {
  let entry = overlays.get(display.id);
  if (!entry || entry.window.isDestroyed()) {
    entry = createOverlay(display);
    overlays.set(display.id, entry);
  }
  // The screen may have moved or changed size since last time.
  const b = display.bounds;
  const current = entry.window.getBounds();
  if (current.x !== b.x || current.y !== b.y || current.width !== b.width || current.height !== b.height) {
    entry.window.setBounds(b);
  }
  const local = (r) => ({ ...r, x: r.x - b.x, y: r.y - b.y });
  const previous = entry.scene || {};
  entry.scene = {
    accent: scene.accent ?? previous.accent,
    zones: 'zones' in scene ? (scene.zones || []).map(local) : previous.zones || [],
    // A ripple plays once, so it is never kept.
    pulse: scene.pulse ? local(scene.pulse) : null,
    // The hole is already relative to the dim area, so only the area moves.
    dim: 'dim' in scene ? scene.dim && { ...scene.dim, area: local(scene.dim.area) } : previous.dim || null,
  };
  send(entry);
}

// Clear one screen, or every screen when no display is given.
function clear(display) {
  for (const entry of overlays.values()) {
    if (display && entry.displayId !== display.id) continue;
    if (!entry.scene?.zones?.length && !entry.scene?.pulse) continue;
    // Clears snap zones and ripples; focus dimming has its own switch.
    entry.scene = { ...entry.scene, zones: [], pulse: null };
    send(entry);
  }
}

// Switch focus dimming off on every screen (only touches overlays that exist).
function clearDim() {
  for (const entry of overlays.values()) {
    if (!entry.scene?.dim) continue;
    entry.scene = { ...entry.scene, dim: null, pulse: null };
    send(entry);
  }
}

function getWindows() {
  return [...overlays.values()].map((e) => e.window).filter((w) => !w.isDestroyed());
}

// Screens come and go; drop overlays for screens that are gone.
function pruneDisplays() {
  const ids = new Set(screen.getAllDisplays().map((d) => d.id));
  for (const [id, entry] of overlays) {
    if (!ids.has(id)) entry.window.destroy();
  }
}

function destroyAll() {
  for (const entry of overlays.values()) if (!entry.window.isDestroyed()) entry.window.destroy();
  overlays.clear();
}

module.exports = { show, clear, clearDim, getWindows, pruneDisplays, destroyAll };
