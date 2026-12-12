// focus-dim-manager.js
// --------------------
// Focus dimming: everything except the window you're using fades into the
// background, like a spotlight. Click another window and the spotlight
// glides over to it.
//
// It's drawn on DeskForge's see-through overlay (overlay-manager.js), which
// lets every click through, so the dimmed windows still work normally.
// Off until switched on in Settings > Desktop. The taskbar is never dimmed,
// and nothing is dimmed while the desktop, Start or Alt+Tab is in front, or
// while a full-screen app (like a game) fills the screen.

const { screen } = require('electron');

const store = require('./settings-store');
const helper = require('./window-helper');
const watcher = require('./desktop-watcher');
const overlay = require('./overlay-manager');
const { decide, planForDisplay } = require('./focus-dim');

let listening = false;
let lastKey = '';

function refresh() {
  const on = store.get().focusDim.enabled && helper.isWindows;
  if (on && !listening) watcher.subscribe(onState);
  if (!on && listening) {
    watcher.unsubscribe(onState);
    clearAll();
  }
  listening = on;
  lastKey = ''; // redraw with the new strength next time
}

function clearAll() {
  lastKey = '';
  overlay.clearDim();
}

function onState(state) {
  const choice = decide(state.active, process.pid);
  if (choice === 'keep') return;
  if (choice === 'off') {
    if (lastKey !== 'off') {
      clearAll();
      lastKey = 'off';
    }
    return;
  }
  const rect = helper.toDip(state.active.bounds);
  const { strength } = store.get().focusDim;
  // Only send something new when the window moved or changed.
  const key = `${state.active.id}:${rect.x},${rect.y},${rect.width},${rect.height}:${strength}:${state.moving}`;
  if (key === lastKey) return;
  lastKey = key;
  for (const display of screen.getAllDisplays()) {
    const plan = planForDisplay(display, rect);
    // Rectangles go to the overlay in screen coordinates; it makes them local.
    overlay.show(display, {
      dim: plan && {
        area: plan.area,
        hole: plan.hole,
        strength,
        // While a window is being dragged, follow it exactly instead of gliding.
        live: Boolean(state.moving),
      },
    });
  }
}

// For the tray and hot corners: switch it on or off.
function toggle() {
  store.update({ focusDim: { enabled: !store.get().focusDim.enabled } });
  refresh();
  return store.get().focusDim.enabled;
}

module.exports = { refresh, toggle };
