// desktop-watcher.js
// ------------------
// Keeps an eye on the Windows desktop for the features that need it (snap
// zones now, more later): where the mouse is, which window is active and
// whether it is being dragged.
//
// It only runs while at least one feature is listening, asks the window
// helper a few times a second, and speeds up while a window is being dragged
// so the snap zones follow the mouse smoothly.

const helper = require('./window-helper');

const listeners = new Set();
let timer = null;
let running = false;
let failures = 0;
let lastState = null;

const CALM_MS = 150; // normal pace
const BUSY_MS = 40; // while a window is being dragged
const RESTING_MS = 5000; // after the helper failed several times in a row

function schedule(delay) {
  clearTimeout(timer);
  if (!listeners.size || !helper.isWindows) return;
  timer = setTimeout(tick, delay);
}

async function tick() {
  if (running) return;
  running = true;
  try {
    lastState = await helper.getState();
    failures = 0;
    for (const listener of listeners) {
      try {
        listener(lastState);
      } catch (err) {
        console.error('[DeskForge] Desktop watcher listener failed:', err);
      }
    }
  } catch (err) {
    failures++;
    if (failures === 3) console.warn('[DeskForge] Window helper is not answering:', err.message);
  } finally {
    running = false;
  }
  const busy = lastState && (lastState.moving || lastState.mouseDown);
  schedule(failures >= 3 ? RESTING_MS : busy ? BUSY_MS : CALM_MS);
}

// Call `listener(state)` a few times a second until unsubscribed.
function subscribe(listener) {
  listeners.add(listener);
  if (listeners.size === 1) schedule(0);
}

function unsubscribe(listener) {
  listeners.delete(listener);
  if (!listeners.size) clearTimeout(timer);
}

const getLastState = () => lastState;

module.exports = { subscribe, unsubscribe, getLastState };
