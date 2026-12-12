// palette.js
// ----------
// Picks nice accent colours out of a wallpaper, so a custom theme can match
// its picture with one click.
//
// How it works, in short:
//   1. Shrink the image to a few thousand pixels (done by the caller).
//   2. Put every pixel into a "bucket" of similar colours.
//   3. Score each bucket: colourful, not too dark or too light, and common.
//   4. Return the best few, skipping colours too close to one already picked.
// It also guesses whether the picture suits dark mode or light mode.
//
// This file is pure JavaScript (no Electron), so the tests can feed it
// made-up pixels.

// RGB (0-255) -> HSL (h 0-360, s and l 0-1).
function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function hslToHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

// How far apart two hues are on the colour wheel (0-180).
const hueDistance = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

// `pixels` is a flat array/Buffer of colour bytes. `order` says where red,
// green and blue are inside each 4-byte pixel: 'rgba' (canvas) or 'bgra'
// (Electron's nativeImage.toBitmap()).
function extractPalette(pixels, { order = 'rgba', count = 5 } = {}) {
  const [ri, gi, bi] = order === 'bgra' ? [2, 1, 0] : [0, 1, 2];
  const buckets = new Map();
  let lightnessTotal = 0;
  let pixelCount = 0;

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i + ri];
    const g = pixels[i + gi];
    const b = pixels[i + bi];
    const { h, s, l } = rgbToHsl(r, g, b);
    lightnessTotal += l;
    pixelCount++;

    // Group by hue (24 steps), saturation and lightness (4 steps each).
    const key = `${Math.round(h / 15) % 24}-${Math.min(3, Math.floor(s * 4))}-${Math.min(3, Math.floor(l * 4))}`;
    const bucket = buckets.get(key) || { n: 0, h: 0, s: 0, l: 0, hx: 0, hy: 0 };
    bucket.n++;
    bucket.s += s;
    bucket.l += l;
    // Average hues as angles, so 350° and 10° average to 0°, not 180°.
    bucket.hx += Math.cos((h * Math.PI) / 180);
    bucket.hy += Math.sin((h * Math.PI) / 180);
    buckets.set(key, bucket);
  }

  if (!pixelCount) return { colours: [], mode: 'dark' };

  const candidates = [...buckets.values()]
    .map((b) => {
      const s = b.s / b.n;
      const l = b.l / b.n;
      const h = ((Math.atan2(b.hy, b.hx) * 180) / Math.PI + 360) % 360;
      // Colourful and mid-bright scores best; a big share of the picture helps too.
      const vividness = s * (1 - Math.abs(l - 0.55) * 1.6);
      const score = vividness * Math.sqrt(b.n / pixelCount);
      return { h, s, l, score };
    })
    .filter((c) => c.s > 0.18 && c.l > 0.15 && c.l < 0.9 && c.score > 0)
    .sort((a, b) => b.score - a.score);

  const picked = [];
  for (const c of candidates) {
    if (picked.every((p) => hueDistance(p.h, c.h) > 25)) picked.push(c);
    if (picked.length === count) break;
  }

  // Make the accent readable as a button colour: lively but not neon or murky.
  const colours = picked.map((c) =>
    hslToHex(c.h, Math.min(0.9, Math.max(0.5, c.s)), Math.min(0.62, Math.max(0.45, c.l)))
  );

  const averageLightness = lightnessTotal / pixelCount;
  return { colours, mode: averageLightness < 0.5 ? 'dark' : 'light' };
}

module.exports = { extractPalette, rgbToHsl, hslToHex };
