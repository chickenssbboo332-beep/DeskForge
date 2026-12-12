// Tests for windows-look.js: the registry values and cursor files DeskForge
// would give Windows. Nothing here touches Windows, so it runs anywhere.

const test = require('node:test');
const assert = require('node:assert');

const look = require('../src/main/windows-look');

test('the accent palette has 8 shades with the accent in the middle', () => {
  const shades = look.accentShades('#ff7a3d');
  assert.strictEqual(shades.length, 8);
  assert.strictEqual(look.rgbToHex(shades[3]), '#ff7a3d');
  // Lighter at the start, darker at the end.
  const brightness = shades.map(({ r, g, b }) => r + g + b);
  assert.deepStrictEqual([...brightness].sort((a, b) => b - a), brightness);
});

test('accent colours are written in the byte order Windows expects', () => {
  const plan = look.accentRegistryPlan('#ff7a3d');
  const value = (name) => plan.find((entry) => entry.name === name);
  // ABGR: alpha ff, blue 3d, green 7a, red ff
  assert.strictEqual(value('AccentColor').data, '0xff3d7aff');
  assert.strictEqual(value('AccentColorMenu').data, '0xff3d7aff');
  // ARGB with Windows' usual 0xc4 transparency
  assert.strictEqual(value('ColorizationColor').data, '0xc4ff7a3d');
  // 8 colours x 4 bytes = 64 hex digits, accent is the 4th colour
  const palette = value('AccentPalette').data;
  assert.strictEqual(value('AccentPalette').type, 'REG_BINARY');
  assert.strictEqual(palette.length, 64);
  assert.strictEqual(palette.slice(24, 32), 'ff7a3d00');
  // Windows must stop picking its own accent from the wallpaper.
  assert.strictEqual(value('AutoColorization').data, '0x00000000');
});

test('every value DeskForge writes is also backed up first', () => {
  const backedUp = new Set([...look.ACCENT_VALUES, ...look.CURSOR_VALUES].map((v) => `${v.key}|${v.name}`));
  const files = { Arrow: 'a.cur', Hand: 'h.cur', IBeam: 'i.cur' };
  for (const entry of [...look.accentRegistryPlan('#123456'), ...look.cursorRegistryPlan(files)]) {
    assert.ok(backedUp.has(`${entry.key}|${entry.name}`), `${entry.name} is not backed up`);
  }
});

test('reg query output is read correctly', () => {
  const text = [
    '',
    'HKEY_CURRENT_USER\\Control Panel\\Cursors',
    '    (Default)    REG_SZ    Windows Default',
    '    Arrow    REG_EXPAND_SZ    %SystemRoot%\\cursors\\aero_arrow.cur',
    '    Scheme Source    REG_DWORD    0x2',
    '    Hand    REG_EXPAND_SZ    ',
    '    AccentPalette    REG_BINARY    A6D8FF00',
    '',
  ].join('\r\n');
  const values = look.parseRegQuery(text);
  assert.deepStrictEqual(values[''], { type: 'REG_SZ', data: 'Windows Default' });
  assert.strictEqual(values.Arrow.data, '%SystemRoot%\\cursors\\aero_arrow.cur');
  assert.deepStrictEqual(values['Scheme Source'], { type: 'REG_DWORD', data: '0x2' });
  assert.strictEqual(values.Hand.data, '');
  assert.strictEqual(values.AccentPalette.type, 'REG_BINARY');
});

test('cursor styles pick readable colours', () => {
  assert.strictEqual(look.cursorColours('off', '#ff0000'), null);
  assert.deepStrictEqual(look.cursorColours('accent', '#ff7a3d'), { fill: '#ff7a3d', outline: '#ffffff' });
  // A very pale accent gets a dark outline so it shows on white pages.
  assert.strictEqual(look.cursorColours('accent', '#fff4fa').outline, '#15171c');
  // A broken colour falls back instead of crashing.
  assert.strictEqual(look.cursorColours('accent', 'red').fill, '#4f8cff');
});

test('cursors are drawn with a solid shape and see-through corners', () => {
  const colours = look.cursorColours('dark');
  for (const role of look.CURSOR_ROLES) {
    const { size, rgba, hotX, hotY } = look.drawCursor(role, 32, colours);
    assert.strictEqual(rgba.length, size * size * 4);
    assert.ok(hotX >= 0 && hotX < size && hotY >= 0 && hotY < size);
    assert.strictEqual(rgba[(size * size - 1) * 4 + 3], 0, `${role}: bottom-right corner should be clear`);
    const solid = [...Array(size * size).keys()].filter((i) => rgba[i * 4 + 3] === 255).length;
    assert.ok(solid > 20, `${role}: too few solid pixels (${solid})`);
  }
  // The arrow's point is the hotspot, so it must be solid there.
  const arrow = look.drawCursor('Arrow', 32, colours);
  assert.ok(arrow.rgba[(4 * 32 + 3) * 4 + 3] > 200);
});

test('.cur files have a valid header and one picture per size', () => {
  const files = look.buildCursorFiles('accent', '#ff7a3d');
  assert.deepStrictEqual(Object.keys(files), look.CURSOR_ROLES);
  const cur = files.Arrow;
  assert.strictEqual(cur.readUInt16LE(0), 0);
  assert.strictEqual(cur.readUInt16LE(2), 2); // cursor, not icon
  assert.strictEqual(cur.readUInt16LE(4), 3); // 32, 48 and 64 px
  let end = 6 + 16 * 3;
  for (let i = 0; i < 3; i++) {
    const entry = 6 + 16 * i;
    const size = cur.readUInt8(entry);
    assert.strictEqual(size, [32, 48, 64][i]);
    const length = cur.readUInt32LE(entry + 8);
    const offset = cur.readUInt32LE(entry + 12);
    assert.strictEqual(offset, end);
    assert.strictEqual(cur.readUInt32LE(offset), 40); // BITMAPINFOHEADER
    assert.strictEqual(cur.readInt32LE(offset + 8), size * 2);
    assert.strictEqual(cur.readUInt16LE(offset + 14), 32);
    end += length;
  }
  assert.strictEqual(end, cur.length);
  assert.strictEqual(look.buildCursorFiles('off', '#ff7a3d'), null);
});
