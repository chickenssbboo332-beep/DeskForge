// Tests for the taskbar styles (taskbar-style.js) and the icon setting.

const test = require('node:test');
const assert = require('node:assert/strict');

const { STYLE_IDS, accentFor, abgr } = require('../src/main/taskbar-style');
const { taskbarAlignPlan, TASKBAR_VALUES } = require('../src/main/windows-look');
const { normalizeSettings } = require('../src/main/settings-schema');

test('taskbar: colours are packed the way Windows wants (AABBGGRR)', () => {
  assert.equal(abgr({ r: 0x11, g: 0x22, b: 0x33 }, 0x44), 0x44332211);
  assert.equal(abgr({ r: 255, g: 255, b: 255 }, 255), 0xffffffff); // stays positive
});

test('taskbar: each style asks for the right Windows mode', () => {
  assert.deepEqual(accentFor('off', '#ff0000'), { mode: 0, colour: 0 });
  assert.deepEqual(accentFor('clear', '#ff0000'), { mode: 2, colour: 0 });
  assert.equal(accentFor('tinted', '#ff0000').mode, 2);
  assert.equal(accentFor('blur', '#ff0000').mode, 3);
  assert.equal(accentFor('acrylic', '#ff0000').mode, 4);
  // Unknown styles fall back to Windows' own.
  assert.equal(accentFor('sparkly', '#ff0000').mode, 0);
});

test('taskbar: tinted uses the theme colour, darkened for dark themes and lightened for light ones', () => {
  const dark = accentFor('tinted', '#ff0000', 'dark').colour;
  const light = accentFor('tinted', '#ff0000', 'light').colour;
  const red = (c) => c & 255;
  const blue = (c) => (c >>> 16) & 255;
  assert.ok(red(dark) > blue(dark), 'still reddish');
  assert.ok(red(dark) < 255, 'darkened');
  assert.ok(blue(light) > blue(dark), 'lightened');
  assert.ok(dark >>> 24 > 0x80, 'mostly solid so text stays readable');
});

test('taskbar: acrylic always has some alpha (Windows draws alpha 0 as solid)', () => {
  for (const mode of ['dark', 'light']) assert.ok(accentFor('acrylic', '#123456', mode).colour >>> 24 > 0);
});

test('taskbar: icon position writes TaskbarAl, and only that', () => {
  assert.deepEqual(TASKBAR_VALUES.map((v) => v.name), ['TaskbarAl']);
  assert.equal(taskbarAlignPlan('centre')[0].data, 1);
  assert.equal(taskbarAlignPlan('left')[0].data, 0);
  assert.equal(taskbarAlignPlan('left')[0].type, 'REG_DWORD');
});

test('settings: the taskbar is left alone by default and bad values are repaired', () => {
  assert.deepEqual(normalizeSettings({}).taskbar, { style: 'off', align: 'unchanged' });
  assert.deepEqual(normalizeSettings({ taskbar: { style: 'rainbow', align: 'top' } }).taskbar, {
    style: 'off',
    align: 'unchanged',
  });
  for (const style of STYLE_IDS) assert.equal(normalizeSettings({ taskbar: { style } }).taskbar.style, style);
});
