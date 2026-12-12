// Tests for the snap zone maths (snap-layouts.js).

const test = require('node:test');
const assert = require('node:assert/strict');

const { LAYOUTS, LAYOUT_IDS, zonesFor, zoneAt } = require('../src/main/snap-layouts');
const { normalizeSettings } = require('../src/main/settings-schema');

const area = { x: 0, y: 0, width: 1920, height: 1040 }; // a 1080p screen minus the taskbar

test('snap: halves fill the screen with even gaps', () => {
  const [left, right] = zonesFor('halves', area, 8);
  assert.deepEqual(left, { index: 0, x: 8, y: 8, width: 948, height: 1024 });
  assert.deepEqual(right, { index: 1, x: 964, y: 8, width: 948, height: 1024 });
  // 8 px at both screen edges and 8 px between the two windows.
  assert.equal(right.x - (left.x + left.width), 8);
  assert.equal(area.width - (right.x + right.width), 8);
});

test('snap: every layout stays inside the screen and zones never overlap', () => {
  const screens = [area, { x: -1280, y: 200, width: 1280, height: 984 }, { x: 0, y: 0, width: 3440, height: 1400 }];
  for (const id of LAYOUT_IDS) {
    for (const screenArea of screens) {
      for (const gap of [0, 8, 16]) {
        const zones = zonesFor(id, screenArea, gap);
        assert.equal(zones.length, LAYOUTS[id].zones.length);
        for (const z of zones) {
          assert.ok(z.width > 0 && z.height > 0, `${id} has an empty zone`);
          assert.ok(z.x >= screenArea.x && z.y >= screenArea.y, `${id} starts off screen`);
          assert.ok(z.x + z.width <= screenArea.x + screenArea.width, `${id} runs off the right`);
          assert.ok(z.y + z.height <= screenArea.y + screenArea.height, `${id} runs off the bottom`);
        }
        for (const a of zones) {
          for (const b of zones) {
            if (a === b) continue;
            const overlap =
              a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
            assert.ok(!overlap, `${id}: zones ${a.index} and ${b.index} overlap`);
          }
        }
      }
    }
  }
});

test('snap: no gap means zones touch exactly', () => {
  const zones = zonesFor('thirds', area, 0);
  assert.equal(zones[0].x, 0);
  assert.equal(zones[0].x + zones[0].width, zones[1].x);
  assert.equal(zones[1].x + zones[1].width, zones[2].x);
  assert.equal(zones[2].x + zones[2].width, 1920);
});

test('snap: finds the zone under the mouse, and the nearest one in a gap', () => {
  const zones = zonesFor('grid', area, 16);
  assert.equal(zoneAt({ x: 100, y: 100 }, zones).index, 0);
  assert.equal(zoneAt({ x: 1800, y: 1000 }, zones).index, 3);
  // Right in the gap between the two top zones.
  assert.ok([0, 1].includes(zoneAt({ x: 960, y: 100 }, zones).index));
  // Far away from every zone: nothing.
  assert.equal(zoneAt({ x: 5000, y: 5000 }, zones), null);
});

test('snap: an unknown layout falls back to halves', () => {
  assert.equal(zonesFor('nope', area).length, 2);
});

test('settings: snap zones are off by default and bad values are repaired', () => {
  assert.deepEqual(normalizeSettings({}).snapZones, { enabled: false, layout: 'halves', gap: 8 });
  const repaired = normalizeSettings({ snapZones: { enabled: 'yes', layout: 'spiral', gap: 999 } }).snapZones;
  assert.deepEqual(repaired, { enabled: false, layout: 'halves', gap: 8 });
  assert.deepEqual(normalizeSettings({ snapZones: { enabled: true, layout: 'focus', gap: 16 } }).snapZones, {
    enabled: true,
    layout: 'focus',
    gap: 16,
  });
});
