// hot-corners.js
// --------------
// The logic behind hot corners, kept free of Electron so it can be tested:
// which corner the mouse is in, and when to fire.
//
// A corner fires when the mouse has rested in it for a moment (the "delay"),
// so just passing through a corner does nothing. After firing, the mouse has
// to leave the corner before that corner can fire again.

const CORNERS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];

// What a corner can do. `windows: true` ones press a Windows shortcut.
const ACTIONS = {
  none: { name: 'Nothing' },
  'show-desktop': { name: 'Show the desktop', windows: true },
  'task-view': { name: 'Task View (all windows)', windows: true },
  start: { name: 'Open Start', windows: true },
  search: { name: 'Windows search', windows: true },
  'quick-settings': { name: 'Quick settings', windows: true },
  notifications: { name: 'Notifications', windows: true },
  lock: { name: 'Lock the PC', windows: true },
  launcher: { name: 'DeskForge quick launcher' },
  'focus-mode': { name: 'Focus mode on/off' },
  'focus-dim': { name: 'Focus dimming on/off' },
  'minimise-widgets': { name: 'Minimise or restore widgets' },
  settings: { name: 'DeskForge Settings' },
};
const ACTION_IDS = Object.keys(ACTIONS);
const DELAYS = [150, 300, 600];

// How close to the very corner counts, in pixels (DIPs).
const CORNER_SIZE = 6;
// How far the mouse must move away before a corner can fire again.
const REARM_DISTANCE = 60;

// Which corner of which screen `point` is in, or null.
// displays: [{ id, bounds: { x, y, width, height } }]
function cornerAt(point, displays, size = CORNER_SIZE) {
  for (const display of displays) {
    const b = display.bounds;
    const inside = point.x >= b.x && point.x < b.x + b.width && point.y >= b.y && point.y < b.y + b.height;
    if (!inside) continue;
    const left = point.x < b.x + size;
    const right = point.x >= b.x + b.width - size;
    const top = point.y < b.y + size;
    const bottom = point.y >= b.y + b.height - size;
    let corner = null;
    if (top && left) corner = 'topLeft';
    else if (top && right) corner = 'topRight';
    else if (bottom && left) corner = 'bottomLeft';
    else if (bottom && right) corner = 'bottomRight';
    if (!corner) return null;
    const x = left ? b.x : b.x + b.width - 1;
    const y = top ? b.y : b.y + b.height - 1;
    return { corner, displayId: display.id, point: { x, y } };
  }
  return null;
}

// Keeps track of the mouse over time. Call update() each time you look at
// the mouse; it returns the corner to fire (once), or null.
function createCornerTracker() {
  let current = null; // { key, since, fired, point }

  function update(point, now, displays, delayMs) {
    const hit = cornerAt(point, displays);
    if (current?.fired) {
      // Wait until the mouse has really left before allowing another go.
      const away = Math.hypot(point.x - current.point.x, point.y - current.point.y) > REARM_DISTANCE;
      if (!away) return null;
      current = null;
    }
    if (!hit) {
      current = null;
      return null;
    }
    const key = `${hit.displayId}:${hit.corner}`;
    if (!current || current.key !== key) {
      current = { key, since: now, fired: false, point: hit.point };
      return null;
    }
    if (now - current.since >= delayMs) {
      current.fired = true;
      return hit;
    }
    return null;
  }

  return { update, reset: () => (current = null) };
}

module.exports = { CORNERS, ACTIONS, ACTION_IDS, DELAYS, cornerAt, createCornerTracker, REARM_DISTANCE };
