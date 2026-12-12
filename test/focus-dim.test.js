// Tests for focus dimming decisions (focus-dim.js).

const test = require('node:test');
const assert = require('node:assert/strict');

const { decide, planForDisplay } = require('../src/main/focus-dim');
const { normalizeSettings } = require('../src/main/settings-schema');

const OUR_PID = 4242;
const win = (extra = {}) => ({
  pid: 100,
  title: 'Notes',
  className: 'Notepad',
  minimized: false,
  bounds: { x: 100, y: 100, width: 800, height: 600 },
  ...extra,
});

test('focus dim: dims around normal app windows', () => {
  assert.equal(decide(win(), OUR_PID), 'dim');
});

test('focus dim: nothing is dimmed for the desktop, taskbar, Start or a minimised window', () => {
  assert.equal(decide(null, OUR_PID), 'off');
  for (const className of ['Progman', 'WorkerW', 'Shell_TrayWnd', 'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow']) {
    assert.equal(decide(win({ className }), OUR_PID), 'off', className);
  }
  assert.equal(decide(win({ minimized: true }), OUR_PID), 'off');
});

test("focus dim: clicking DeskForge's own widgets or dock keeps the spotlight where it was", () => {
  assert.equal(decide(win({ pid: OUR_PID, title: 'Clock' }), OUR_PID), 'keep');
  // ...but Settings is a normal window.
  assert.equal(decide(win({ pid: OUR_PID, title: 'DeskForge' }), OUR_PID), 'dim');
  // Tiny pop-ups don't move it either.
  assert.equal(decide(win({ bounds: { x: 0, y: 0, width: 20, height: 20 } }), OUR_PID), 'keep');
});

const display = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1032 },
};

test('focus dim: the hole sits over the window, relative to the work area', () => {
  const plan = planForDisplay({ ...display, workArea: { x: 0, y: 48, width: 1920, height: 1032 } }, { x: 100, y: 200, width: 800, height: 600 });
  assert.deepEqual(plan.hole, { x: 100, y: 152, width: 800, height: 600 });
  assert.equal(plan.area.y, 48); // the taskbar (at the top here) is not dimmed
});

test('focus dim: a screen without the window is dimmed all over', () => {
  const plan = planForDisplay(display, { x: 3000, y: 100, width: 800, height: 600 });
  assert.equal(plan.hole, null);
});

test('focus dim: a full-screen app (like a game) turns dimming off on its screen', () => {
  assert.equal(planForDisplay(display, { x: 0, y: 0, width: 1920, height: 1080 }), null);
  // A maximised window leaves the taskbar visible, so it still gets a plan (with nothing to dim around it).
  assert.ok(planForDisplay(display, { x: 0, y: 0, width: 1920, height: 1032 }));
});

test('settings: focus dimming is off by default and the strength stays sensible', () => {
  assert.deepEqual(normalizeSettings({}).focusDim, { enabled: false, strength: 0.45 });
  assert.equal(normalizeSettings({ focusDim: { strength: 5 } }).focusDim.strength, 0.45);
  assert.equal(normalizeSettings({ focusDim: { strength: 0.6 } }).focusDim.strength, 0.6);
});
