// snap-manager.js
// ---------------
// Snap zones: hold Shift while you drag any window and DeskForge shows the
// zones of your layout on that screen. Let go over a zone and the window
// fills it exactly. Let go of Shift first to cancel.
//
// Off until the user switches it on (Settings > Desktop). It only moves the
// window you dropped, so there is nothing in Windows to undo.
//
// The zone maths is in snap-layouts.js, the drawing in overlay-manager.js
// and the talking to Windows in window-helper.js.

const { screen } = require('electron');

const store = require('./settings-store');
const helper = require('./window-helper');
const watcher = require('./desktop-watcher');
const overlay = require('./overlay-manager');
const { zonesFor, zoneAt } = require('./snap-layouts');

let getAccent = () => '#4f8cff';
let drag = null; // { windowId, display, zones, zone } while a Shift-drag is going on
let listening = false;

function init({ accent }) {
  if (accent) getAccent = accent;
  refresh();
}

// Start or stop watching, to match the settings.
function refresh() {
  const on = store.get().snapZones.enabled && helper.isWindows;
  if (on && !listening) watcher.subscribe(onState);
  if (!on && listening) {
    watcher.unsubscribe(onState);
    cancel();
  }
  listening = on;
}

function zonesOn(display) {
  const { layout, gap } = store.get().snapZones;
  return zonesFor(layout, display.workArea, gap);
}

function onState(state) {
  const win = state.active;
  // DeskForge's own windows (dock, widgets, Settings) are left alone.
  const isOurs = win && win.pid === process.pid;
  const dragging = state.moving && state.mouseDown && state.shift && win && !isOurs;

  if (dragging) {
    const point = helper.pointToDip(state.cursor);
    const display = screen.getDisplayNearestPoint(point);
    if (drag && drag.display.id !== display.id) overlay.clear(drag.display);
    const zones = drag && drag.display.id === display.id ? drag.zones : zonesOn(display);
    const zone = zoneAt(point, zones);
    const changed = !drag || drag.display.id !== display.id || drag.zone?.index !== zone?.index;
    drag = { windowId: win.id, display, zones, zone };
    if (changed) {
      overlay.show(display, {
        accent: getAccent(),
        zones: zones.map((z) => ({ ...z, active: z.index === zone?.index })),
      });
    }
    return;
  }

  if (!drag) return;
  const finished = drag;
  drag = null;
  overlay.clear();
  // Only snap when the mouse button was let go (the drag really ended).
  // Letting go of Shift while still dragging cancels.
  if (!state.mouseDown && finished.zone) {
    helper.moveWindow(finished.windowId, helper.toScreen(finished.zone)).catch((err) =>
      console.warn('[DeskForge] Could not snap the window:', err.message)
    );
  }
}

function cancel() {
  if (drag) overlay.clear();
  drag = null;
}

// "Try it": show the zones on the screen with `win` and move `win` into the
// next zone. Settings uses this on its own window so people can see it work.
// Returns { zone (in DIPs), moved }.
async function tryOnWindow(win, step = 0) {
  const display = screen.getDisplayMatching(win.getBounds());
  const zones = zonesOn(display);
  const zone = zones[((step % zones.length) + zones.length) % zones.length];
  overlay.show(display, {
    accent: getAccent(),
    zones: zones.map((z) => ({ ...z, active: z.index === zone.index })),
  });
  setTimeout(() => overlay.clear(display), 1100);
  if (helper.isWindows) {
    // Go through the same path as a real snap, to prove it works.
    const handle = win.getNativeWindowHandle();
    const id = handle.length >= 8 ? handle.readBigUInt64LE(0) : BigInt(handle.readUInt32LE(0));
    const moved = await helper.moveWindow(id.toString(), helper.toScreen(zone));
    return { zone, moved: moved === true };
  }
  win.setBounds(zone);
  return { zone, moved: true };
}

module.exports = { init, refresh, tryOnWindow };
