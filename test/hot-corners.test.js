// Tests for hot corners (hot-corners.js).

const test = require('node:test');
const assert = require('node:assert/strict');

const { cornerAt, createCornerTracker, ACTION_IDS, REARM_DISTANCE } = require('../src/main/hot-corners');
const { normalizeSettings } = require('../src/main/settings-schema');

// Two screens side by side: a 1920x1080 main one and a 1280x1024 on its left.
const displays = [
  { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
  { id: 2, bounds: { x: -1280, y: 0, width: 1280, height: 1024 } },
];

test('hot corners: finds each corner of each screen', () => {
  assert.equal(cornerAt({ x: 0, y: 0 }, displays).corner, 'topLeft');
  assert.equal(cornerAt({ x: 1919, y: 0 }, displays).corner, 'topRight');
  assert.equal(cornerAt({ x: 2, y: 1079 }, displays).corner, 'bottomLeft');
  assert.equal(cornerAt({ x: 1918, y: 1077 }, displays).corner, 'bottomRight');
  const left = cornerAt({ x: -1280, y: 1023 }, displays);
  assert.deepEqual([left.corner, left.displayId], ['bottomLeft', 2]);
});

test('hot corners: edges and the middle are not corners', () => {
  assert.equal(cornerAt({ x: 960, y: 0 }, displays), null); // top edge
  assert.equal(cornerAt({ x: 0, y: 540 }, displays), null); // left edge
  assert.equal(cornerAt({ x: 960, y: 540 }, displays), null);
  assert.equal(cornerAt({ x: 5000, y: 5000 }, displays), null); // off every screen
});

test('hot corners: fire only after resting for the delay, and only once', () => {
  const tracker = createCornerTracker();
  assert.equal(tracker.update({ x: 0, y: 0 }, 1000, displays, 300), null); // just arrived
  assert.equal(tracker.update({ x: 1, y: 1 }, 1200, displays, 300), null); // not long enough
  assert.equal(tracker.update({ x: 0, y: 0 }, 1300, displays, 300).corner, 'topLeft');
  // Still there: no second go.
  assert.equal(tracker.update({ x: 0, y: 0 }, 2000, displays, 300), null);
  // A small wobble doesn't count as leaving.
  assert.equal(tracker.update({ x: 20, y: 20 }, 2100, displays, 300), null);
  assert.equal(tracker.update({ x: 0, y: 0 }, 2600, displays, 300), null);
  // Really leave, come back, wait: fires again.
  tracker.update({ x: REARM_DISTANCE * 2, y: REARM_DISTANCE * 2 }, 3000, displays, 300);
  tracker.update({ x: 0, y: 0 }, 3100, displays, 300);
  assert.equal(tracker.update({ x: 0, y: 0 }, 3400, displays, 300).corner, 'topLeft');
});

test('hot corners: passing through a corner does nothing', () => {
  const tracker = createCornerTracker();
  tracker.update({ x: 0, y: 0 }, 0, displays, 300);
  tracker.update({ x: 200, y: 200 }, 100, displays, 300); // gone again quickly
  assert.equal(tracker.update({ x: 0, y: 0 }, 350, displays, 300), null); // timer started over
});

test('hot corners: moving to another corner starts its own timer', () => {
  const tracker = createCornerTracker();
  tracker.update({ x: 0, y: 0 }, 0, displays, 300);
  assert.equal(tracker.update({ x: 1919, y: 0 }, 400, displays, 300), null);
  assert.equal(tracker.update({ x: 1919, y: 0 }, 700, displays, 300).corner, 'topRight');
});

test('settings: hot corners are off by default and bad values are repaired', () => {
  const defaults = normalizeSettings({}).hotCorners;
  assert.equal(defaults.enabled, false);
  assert.ok(ACTION_IDS.includes(defaults.topLeft));
  const repaired = normalizeSettings({ hotCorners: { enabled: true, delay: 5, topLeft: 'format-c', bottomLeft: 'lock' } }).hotCorners;
  assert.equal(repaired.enabled, true);
  assert.equal(repaired.delay, 300);
  assert.equal(repaired.topLeft, defaults.topLeft);
  assert.equal(repaired.bottomLeft, 'lock');
});
