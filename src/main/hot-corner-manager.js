// hot-corner-manager.js
// ---------------------
// Hot corners: push the mouse into a corner of the screen and rest it there
// for a moment to do something, such as show the desktop or open Task View.
//
// Off until switched on in Settings > Desktop. While on, DeskForge looks at
// the mouse position 20 times a second (a very cheap question for Electron).
// A corner never fires while a mouse button is held, so dragging a window
// or selecting text into a corner doesn't set it off.

const { screen } = require('electron');

const store = require('./settings-store');
const helper = require('./window-helper');
const watcher = require('./desktop-watcher');
const overlay = require('./overlay-manager');
const { ACTIONS, createCornerTracker } = require('./hot-corners');

const LOOK_EVERY_MS = 50;

let timer = null;
let tracker = createCornerTracker();
let deps = {};
let busy = false;

// deps: { openLauncher(), toggleFocusMode(), toggleFocusDim(), toggleWidgetsMinimised(),
//         openSettings(), accent() }
function init(dependencies) {
  deps = dependencies;
  refresh();
}

function activeCorners() {
  const { enabled, delay, ...corners } = store.get().hotCorners;
  return { enabled, delay, corners };
}

function refresh() {
  const { enabled, corners } = activeCorners();
  const anything = Object.values(corners).some((action) => action !== 'none');
  clearInterval(timer);
  timer = null;
  tracker.reset();
  if (enabled && anything) timer = setInterval(look, LOOK_EVERY_MS);
}

function look() {
  if (busy) return;
  const point = screen.getCursorScreenPoint();
  const displays = screen.getAllDisplays();
  const { delay, corners } = activeCorners();
  const hit = tracker.update(point, Date.now(), displays, delay);
  if (!hit || corners[hit.corner] === 'none') return;
  busy = true;
  fire(hit, corners[hit.corner])
    .catch((err) => console.warn(`[DeskForge] Hot corner (${corners[hit.corner]}):`, err.message))
    .finally(() => (busy = false));
}

async function fire(hit, action) {
  // Skip it if a mouse button is down (dragging something into the corner).
  if (helper.isWindows) {
    const state = watcher.getLastState() || (await helper.getState().catch(() => null));
    if (state?.mouseDown) return;
  }
  const display = screen.getAllDisplays().find((d) => d.id === hit.displayId);
  if (display) pulse(display, hit.point);
  await run(action);
}

// A soft ripple in the corner, so you can tell it worked.
function pulse(display, point) {
  overlay.show(display, { accent: deps.accent?.(), pulse: point });
  setTimeout(() => overlay.clear(display), 650);
}

async function run(action) {
  if (!ACTIONS[action] || action === 'none') return;
  if (ACTIONS[action].windows) return helper.pressShortcut(action);
  if (action === 'launcher') return deps.openLauncher();
  if (action === 'focus-mode') return deps.toggleFocusMode();
  if (action === 'focus-dim') return deps.toggleFocusDim();
  if (action === 'minimise-widgets') return deps.toggleWidgetsMinimised();
  if (action === 'settings') return deps.openSettings();
}

module.exports = { init, refresh, run };
