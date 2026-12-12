// taskbar-style.js
// ----------------
// What to ask Windows for, for each taskbar style. No Electron here, so the
// tests can check it.
//
// Windows draws the taskbar with an "accent policy": a mode plus a colour.
//   0 = normal (Windows decides)
//   2 = coloured glass: the colour, with its own see-through amount
//   3 = blur: the desktop behind is blurred
//   4 = acrylic: blur plus a coloured tint and a little noise (Windows 10 1803+)
// The colour is one 32-bit number written AABBGGRR (alpha, blue, green, red).

const STYLES = {
  off: { name: "Windows' own taskbar" },
  clear: { name: 'Clear: see straight through' },
  tinted: { name: 'Tinted with the theme colour' },
  blur: { name: 'Frosted (blurred)' },
  acrylic: { name: 'Acrylic (blurred and tinted)' },
};
const STYLE_IDS = Object.keys(STYLES);
const ALIGNMENTS = ['unchanged', 'centre', 'left'];

function hexToRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return Number.isFinite(n) ? { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 } : { r: 0, g: 0, b: 0 };
}

// Pack alpha + colour as AABBGGRR, as an unsigned 32-bit number.
function abgr({ r, g, b }, alpha) {
  return ((alpha << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

// Mix a colour towards black (or white) so text on the taskbar stays readable.
function mix({ r, g, b }, toward, amount) {
  const t = toward === 'white' ? 255 : 0;
  const m = (v) => Math.round(v + (t - v) * amount);
  return { r: m(r), g: m(g), b: m(b) };
}

// { mode, colour } for a style, using the theme's accent and light/dark mode.
function accentFor(style, accentHex, themeMode = 'dark') {
  const base = themeMode === 'light' ? { r: 243, g: 243, b: 243 } : { r: 20, g: 20, b: 24 };
  const toward = themeMode === 'light' ? 'white' : 'black';
  switch (style) {
    case 'clear':
      return { mode: 2, colour: 0 };
    case 'tinted':
      return { mode: 2, colour: abgr(mix(hexToRgb(accentHex), toward, 0.55), 0xc0) };
    case 'blur':
      // Blur takes a very light tint so it isn't pure white or black.
      return { mode: 3, colour: abgr(base, 0x30) };
    case 'acrylic':
      // Acrylic needs some alpha, or Windows draws it solid.
      return { mode: 4, colour: abgr(mix(hexToRgb(accentHex), toward, 0.75), 0x99) };
    default:
      return { mode: 0, colour: 0 };
  }
}

module.exports = { STYLES, STYLE_IDS, ALIGNMENTS, accentFor, abgr, hexToRgb };
