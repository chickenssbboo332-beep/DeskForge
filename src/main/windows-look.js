// windows-look.js
// ---------------
// The "maths" behind DeskForge's Windows accent colour and cursor themes.
//
// This file only works out WHAT to write: registry values, cursor pictures
// and .cur files. It never touches Windows itself (that is system-look.js),
// so the tests in /test can check all of it on any computer.

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHex({ r, g, b }) {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

// Mix a colour towards white (amount > 0) or black (amount < 0).
function shade(rgb, amount) {
  const target = amount > 0 ? 255 : 0;
  const t = Math.abs(amount);
  const mix = (v) => Math.round(v + (target - v) * t);
  return { r: mix(rgb.r), g: mix(rgb.g), b: mix(rgb.b) };
}

// How bright a colour looks, from 0 (black) to 1 (white).
function luminance({ r, g, b }) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// Windows stores some colours as 0xAABBGGRR ("ABGR") and some as 0xAARRGGBB
// ("ARGB"). reg.exe wants DWORDs written as hex, like 0xff3d7aff.
const hex32 = (n) => '0x' + (n >>> 0).toString(16).padStart(8, '0');
const abgr = ({ r, g, b }, a = 0xff) => hex32(((a << 24) | (b << 16) | (g << 8) | r) >>> 0);
const argb = ({ r, g, b }, a = 0xff) => hex32(((a << 24) | (r << 16) | (g << 8) | b) >>> 0);

// Windows keeps 8 shades of the accent (light to dark) in "AccentPalette".
// Shade number 3 is the accent itself.
const PALETTE_STEPS = [0.6, 0.4, 0.2, 0, -0.2, -0.4, -0.6, -0.8];

function accentShades(hex) {
  const base = hexToRgb(hex);
  return PALETTE_STEPS.map((step) => (step === 0 ? base : shade(base, step)));
}

// ---------------------------------------------------------------------------
// Registry values
// ---------------------------------------------------------------------------

const KEYS = {
  dwm: 'HKCU\\Software\\Microsoft\\Windows\\DWM',
  accent: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent',
  desktop: 'HKCU\\Control Panel\\Desktop',
  cursors: 'HKCU\\Control Panel\\Cursors',
  explorer: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced',
};

// Every registry value DeskForge may change. They are saved before the first
// change so "Restore my Windows look" can put them all back exactly.
const ACCENT_VALUES = [
  { key: KEYS.dwm, name: 'AccentColor' },
  { key: KEYS.dwm, name: 'ColorizationColor' },
  { key: KEYS.dwm, name: 'ColorizationAfterglow' },
  { key: KEYS.accent, name: 'AccentColorMenu' },
  { key: KEYS.accent, name: 'StartColorMenu' },
  { key: KEYS.accent, name: 'AccentPalette' },
  { key: KEYS.desktop, name: 'AutoColorization' },
];

// The cursors DeskForge draws. Windows' other cursors (busy, resize, ...)
// are left as they are.
const CURSOR_ROLES = ['Arrow', 'Hand', 'IBeam'];
const CURSOR_VALUES = [
  { key: KEYS.cursors, name: '' }, // the scheme name, shown in Mouse settings
  ...CURSOR_ROLES.map((name) => ({ key: KEYS.cursors, name })),
];

// Windows 11 taskbar icons: 0 = left, 1 = centre. (Windows 10 ignores it.)
const TASKBAR_VALUES = [{ key: KEYS.explorer, name: 'TaskbarAl' }];

// The registry write for taskbar icon alignment: 'centre' or 'left'.
function taskbarAlignPlan(align) {
  return [{ key: KEYS.explorer, name: 'TaskbarAl', type: 'REG_DWORD', data: align === 'left' ? 0 : 1 }];
}

// The registry writes that make `hex` the Windows accent colour.
function accentRegistryPlan(hex) {
  const shades = accentShades(hex);
  const base = shades[3];
  const palette = shades
    .map(({ r, g, b }) => [r, g, b, 0].map((v) => v.toString(16).padStart(2, '0')).join(''))
    .join('');
  return [
    { key: KEYS.dwm, name: 'AccentColor', type: 'REG_DWORD', data: abgr(base) },
    { key: KEYS.dwm, name: 'ColorizationColor', type: 'REG_DWORD', data: argb(base, 0xc4) },
    { key: KEYS.dwm, name: 'ColorizationAfterglow', type: 'REG_DWORD', data: argb(base, 0xc4) },
    { key: KEYS.accent, name: 'AccentColorMenu', type: 'REG_DWORD', data: abgr(base) },
    { key: KEYS.accent, name: 'StartColorMenu', type: 'REG_DWORD', data: abgr(shades[5]) },
    { key: KEYS.accent, name: 'AccentPalette', type: 'REG_BINARY', data: palette },
    // Otherwise Windows picks its own accent from the wallpaper and
    // overwrites ours as soon as the theme's wallpaper changes.
    { key: KEYS.desktop, name: 'AutoColorization', type: 'REG_DWORD', data: '0x00000000' },
  ];
}

// The registry writes that switch Windows to DeskForge's cursor files.
// `files` is { Arrow: 'C:\\...\\arrow.cur', Hand: ..., IBeam: ... }.
function cursorRegistryPlan(files) {
  return [
    { key: KEYS.cursors, name: '', type: 'REG_SZ', data: 'DeskForge' },
    ...CURSOR_ROLES.map((name) => ({ key: KEYS.cursors, name, type: 'REG_EXPAND_SZ', data: files[name] })),
  ];
}

// Read the text that `reg query <key>` prints into { name: { type, data } }.
// The unnamed "(Default)" value is stored under ''.
function parseRegQuery(text) {
  const values = {};
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^ {4}(.*?) {4}(REG_[A-Z_]+)(?: {4}(.*))?$/.exec(line);
    if (!match) continue;
    let name = match[1];
    if (name === '(Default)' || name === '(Standard)') name = '';
    values[name] = { type: match[2], data: match[3] ?? '' };
  }
  return values;
}

// ---------------------------------------------------------------------------
// Cursor styles
// ---------------------------------------------------------------------------

const CURSOR_STYLES = ['off', 'accent', 'dark', 'light'];

// Fill and outline colours for a cursor style (null for 'off').
function cursorColours(style, accentHex) {
  if (style === 'dark') return { fill: '#15171c', outline: '#ffffff' };
  if (style === 'light') return { fill: '#ffffff', outline: '#000000' };
  if (style === 'accent') {
    const accent = /^#[0-9a-f]{6}$/i.test(accentHex) ? accentHex : '#4f8cff';
    // A pale accent gets a dark outline so the cursor still shows on white.
    const outline = luminance(hexToRgb(accent)) > 0.6 ? '#15171c' : '#ffffff';
    return { fill: accent, outline };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Drawing cursors
// ---------------------------------------------------------------------------
//
// Each cursor is drawn on a 32 x 32 grid with "signed distance functions":
// for any point they tell how far it is from the shape's edge (negative =
// inside). That gives smooth edges and an outline at any size for free.

function sdPolygon(px, py, points) {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[j];
    const [bx, by] = points[i];
    // Distance to this edge.
    const ex = bx - ax;
    const ey = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey)));
    d = Math.min(d, Math.hypot(px - ax - ex * t, py - ay - ey * t));
    // Even-odd rule: count edges crossed by a ray going right.
    if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -d : d;
}

function sdRoundRect(px, py, x1, y1, x2, y2, radius) {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const qx = Math.abs(px - cx) - (x2 - x1) / 2 + radius;
  const qy = Math.abs(py - cy) - (y2 - y1) / 2 + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function sdCapsule(px, py, ax, ay, bx, by, radius) {
  const ex = bx - ax;
  const ey = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(px - ax - ex * t, py - ay - ey * t) - radius;
}

const ARROW = [[2, 1.5], [2, 24], [7.6, 18.8], [11.2, 27], [14.6, 25.5], [11.1, 17.6], [18.5, 17.6]];

const SHAPES = {
  Arrow: { hotspot: [2, 1.5], stroke: 1.5, sd: (x, y) => sdPolygon(x, y, ARROW) },
  Hand: {
    hotspot: [12.4, 2],
    stroke: 1.4,
    sd: (x, y) =>
      Math.min(
        sdRoundRect(x, y, 10, 2, 14.8, 19, 2.4), // pointing finger
        sdRoundRect(x, y, 14.6, 11, 18.8, 19, 2), // folded fingers
        sdRoundRect(x, y, 18.6, 12.2, 22.8, 19.5, 2),
        sdRoundRect(x, y, 22.6, 13.6, 26.4, 20.5, 1.9),
        sdRoundRect(x, y, 8.4, 16.5, 26.4, 29.5, 4.5), // palm
        sdCapsule(x, y, 4.6, 15.4, 9.6, 22, 2.3) // thumb
      ),
  },
  IBeam: {
    hotspot: [16, 16],
    stroke: 1.1,
    sd: (x, y) =>
      Math.min(
        sdRoundRect(x, y, 15, 4, 17, 28, 0.6),
        sdRoundRect(x, y, 11.5, 3, 20.5, 5, 1),
        sdRoundRect(x, y, 11.5, 27, 20.5, 29, 1)
      ),
  },
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Draw one cursor. Returns { size, rgba (top row first), hotX, hotY }.
function drawCursor(role, size, colours) {
  const shape = SHAPES[role];
  if (!shape) throw new Error(`Unknown cursor "${role}"`);
  const fill = hexToRgb(colours.fill);
  const outline = hexToRgb(colours.outline);
  const unit = size / 32; // pixels per grid square
  const stroke = shape.stroke * unit;
  const rgba = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = (x + 0.5) / unit;
      const gy = (y + 0.5) / unit;
      const d = shape.sd(gx, gy) * unit; // distance in pixels
      const inner = clamp01(0.5 - (d + stroke * 0.5)); // the fill
      const outer = clamp01(0.5 - (d - stroke * 0.5)); // fill + outline
      // A soft shadow, a little below and to the right.
      const sd = shape.sd(gx - 0.8, gy - 1.2) * unit;
      const shadow = clamp01((1.6 * unit - sd) / (3.2 * unit)) * 0.35;

      // Paint the outline over the shadow, then the fill over the outline.
      let a = shadow;
      let r = 0;
      let g = 0;
      let b = 0;
      const paint = (colour, alpha) => {
        const na = alpha + a * (1 - alpha);
        if (na <= 0) return;
        r = (colour.r * alpha + r * a * (1 - alpha)) / na;
        g = (colour.g * alpha + g * a * (1 - alpha)) / na;
        b = (colour.b * alpha + b * a * (1 - alpha)) / na;
        a = na;
      };
      paint(outline, outer);
      paint(fill, inner);

      const i = (y * size + x) * 4;
      rgba[i] = Math.round(r);
      rgba[i + 1] = Math.round(g);
      rgba[i + 2] = Math.round(b);
      rgba[i + 3] = Math.round(a * 255);
    }
  }
  return {
    size,
    rgba,
    hotX: Math.min(size - 1, Math.round(shape.hotspot[0] * unit)),
    hotY: Math.min(size - 1, Math.round(shape.hotspot[1] * unit)),
  };
}

// ---------------------------------------------------------------------------
// The .cur file format
// ---------------------------------------------------------------------------
//
// A .cur file is a little header, one directory entry per size, then each
// picture as an upside-down 32-bit bitmap followed by an (unused) mask.
// Windows picks the size that suits the screen's scaling.

function encodeCur(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(2, 2); // 2 = cursor (1 would be an icon)
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  const bodies = [];
  let offset = 6 + 16 * images.length;

  for (const { size, rgba, hotX, hotY } of images) {
    const maskRow = Math.ceil(size / 32) * 4;
    const body = Buffer.alloc(40 + size * size * 4 + maskRow * size);
    body.writeUInt32LE(40, 0); // BITMAPINFOHEADER size
    body.writeInt32LE(size, 4);
    body.writeInt32LE(size * 2, 8); // height counts the picture AND the mask
    body.writeUInt16LE(1, 12); // planes
    body.writeUInt16LE(32, 14); // bits per pixel
    // compression 0 and the remaining fields stay zero
    for (let y = 0; y < size; y++) {
      const row = size - 1 - y; // bitmaps are stored bottom row first
      for (let x = 0; x < size; x++) {
        const from = (y * size + x) * 4;
        const to = 40 + (row * size + x) * 4;
        body[to] = rgba[from + 2]; // blue
        body[to + 1] = rgba[from + 1]; // green
        body[to + 2] = rgba[from]; // red
        body[to + 3] = rgba[from + 3]; // alpha
      }
    }
    // The AND mask stays all zeros: the alpha channel does that job.

    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(hotX, 4);
    entry.writeUInt16LE(hotY, 6);
    entry.writeUInt32LE(body.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += body.length;
    entries.push(entry);
    bodies.push(body);
  }
  return Buffer.concat([header, ...entries, ...bodies]);
}

// Sizes inside each .cur file: normal, 150% and 200% screen scaling.
const CURSOR_SIZES = [32, 48, 64];

// Build every cursor file for a style: { Arrow: Buffer, Hand: ..., IBeam: ... }.
function buildCursorFiles(style, accentHex) {
  const colours = cursorColours(style, accentHex);
  if (!colours) return null;
  const files = {};
  for (const role of CURSOR_ROLES) {
    files[role] = encodeCur(CURSOR_SIZES.map((size) => drawCursor(role, size, colours)));
  }
  return files;
}

module.exports = {
  KEYS,
  ACCENT_VALUES,
  CURSOR_VALUES,
  TASKBAR_VALUES,
  taskbarAlignPlan,
  CURSOR_ROLES,
  CURSOR_STYLES,
  hexToRgb,
  rgbToHex,
  accentShades,
  accentRegistryPlan,
  cursorRegistryPlan,
  parseRegQuery,
  cursorColours,
  drawCursor,
  encodeCur,
  buildCursorFiles,
};
