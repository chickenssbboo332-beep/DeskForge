// Tests for palette.js: picking accent colours from wallpaper pixels.

const test = require('node:test');
const assert = require('node:assert/strict');

const { extractPalette, rgbToHsl, hslToHex } = require('../src/main/palette');

// Make RGBA pixels: [[r, g, b, howMany], ...]
function pixels(groups, order = 'rgba') {
  const out = [];
  for (const [r, g, b, n] of groups) {
    for (let i = 0; i < n; i++) out.push(...(order === 'bgra' ? [b, g, r, 255] : [r, g, b, 255]));
  }
  return Uint8Array.from(out);
}

test('colour conversions round-trip', () => {
  const { h, s, l } = rgbToHsl(255, 122, 61); // Ember's accent
  assert.equal(hslToHex(h, s, l), '#ff7a3d');
  assert.deepEqual(rgbToHsl(128, 128, 128).s, 0);
});

test('the most colourful part of a picture becomes the first accent', () => {
  // Mostly dark navy sky with an orange sun.
  const { colours, mode } = extractPalette(pixels([[10, 12, 30, 800], [255, 140, 40, 200]]));
  assert.ok(colours.length >= 1);
  const { h } = rgbToHsl(...[1, 3, 5].map((i) => parseInt(colours[0].slice(i, i + 2), 16)));
  assert.ok(h > 15 && h < 45, `expected orange, got ${colours[0]}`);
  assert.equal(mode, 'dark');
});

test('greys, black and white never become accents', () => {
  const { colours } = extractPalette(pixels([[0, 0, 0, 300], [255, 255, 255, 300], [128, 128, 128, 300]]));
  assert.deepEqual(colours, []);
});

test('several suggestions have clearly different hues', () => {
  const { colours } = extractPalette(
    pixels([[220, 40, 40, 100], [230, 50, 45, 100], [40, 180, 80, 100], [50, 90, 220, 100]])
  );
  assert.equal(colours.length, 3, colours.join(','));
});

test('bright pictures suggest light mode', () => {
  assert.equal(extractPalette(pixels([[240, 220, 230, 500], [230, 100, 150, 50]])).mode, 'light');
});

test("Electron's BGRA pixel order is understood", () => {
  const rgba = extractPalette(pixels([[255, 140, 40, 200], [10, 10, 30, 200]]));
  const bgra = extractPalette(pixels([[255, 140, 40, 200], [10, 10, 30, 200]], 'bgra'), { order: 'bgra' });
  assert.deepEqual(bgra, rgba);
});

test('an empty picture gives no colours and does not crash', () => {
  assert.deepEqual(extractPalette(new Uint8Array(0)), { colours: [], mode: 'dark' });
});

test('every suggested accent is a valid hex colour', () => {
  const { colours } = extractPalette(pixels([[255, 0, 128, 50], [0, 255, 200, 50], [255, 255, 0, 50]]));
  for (const c of colours) assert.match(c, /^#[0-9a-f]{6}$/);
});
