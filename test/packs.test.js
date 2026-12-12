// Tests for theme packs: checking pack files, pictures inside them, and undo snapshots.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { normalizePack, decodeWallpaper, packFromDesktop, captureLook, normalizeSavedPack, toSaved } = require('../src/main/packs');
const { normalizeSettings } = require('../src/main/settings-schema');

test('every built-in pack is valid and uses real scenes, widgets and wallpapers', () => {
  const dir = path.join(__dirname, '..', 'packs');
  const widgets = fs.readdirSync(path.join(__dirname, '..', 'widgets'));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 8);
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const pack = normalizePack(raw, { source: 'built-in' });
    assert.deepStrictEqual(pack.live.scene, raw.look.live.scene, file);
    assert.strictEqual(pack.taskbar, raw.look.taskbar, file);
    assert.strictEqual(pack.accent, raw.look.accent, file);
    for (const id of pack.widgets) assert.ok(widgets.includes(id), `${file}: no widget ${id}`);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'themes', pack.wallpaper)), `${file}: wallpaper`);
  }
});

test('pack files are checked: bad values are replaced, paths are never trusted', () => {
  assert.throws(() => normalizePack({ name: 'x' }), /isn't a DeskForge theme pack/);
  assert.throws(() => normalizePack({ app: 'DeskForge', packVersion: 99, look: {} }), /newer DeskForge/);
  const pack = normalizePack({
    app: 'DeskForge',
    name: '  Neon  ',
    look: {
      mode: 'purple',
      accent: 'red',
      wallpaper: 'C:\\Windows\\win.ini',
      live: { scene: 'lava', speed: 3 },
      taskbar: 'rainbow',
      cursor: 'huge',
      widgets: ['clock', '../evil', 'clock'],
      dock: { style: 'wobble' },
    },
  });
  assert.strictEqual(pack.name, 'Neon');
  assert.strictEqual(pack.mode, 'dark');
  assert.strictEqual(pack.accent, '#4f8cff');
  assert.strictEqual(pack.wallpaper, null);
  assert.deepStrictEqual(pack.live, { enabled: true, scene: 'aurora', speed: 1 });
  assert.strictEqual(pack.taskbar, 'off');
  assert.strictEqual(pack.cursor, 'off');
  assert.deepStrictEqual(pack.widgets, ['clock']);
  assert.strictEqual(pack.dock.style, 'dock');
  // Built-in packs may only use pictures from /themes/wallpapers.
  assert.strictEqual(normalizePack({ app: 'DeskForge', look: { wallpaper: '../../secret.jpg' } }, { source: 'built-in' }).wallpaper, null);
});

test('pictures inside packs must really be pictures', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  assert.strictEqual(decodeWallpaper(`data:image/png;base64,${png.toString('base64')}`).ext, 'png');
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  assert.strictEqual(decodeWallpaper(`data:image/jpeg;base64,${jpg.toString('base64')}`).ext, 'jpg');
  // A program renamed to look like a picture is refused.
  const exe = Buffer.from('MZ this is not a picture');
  assert.throws(() => decodeWallpaper(`data:image/png;base64,${exe.toString('base64')}`), /isn't a JPG, PNG/);
  assert.throws(() => decodeWallpaper('https://example.com/a.png'), /isn't a picture/);
});

test('your desktop becomes a pack, and back again', () => {
  const settings = normalizeSettings({
    liveWallpaper: { enabled: true, scene: 'tide', speed: 0.5 },
    taskbar: { style: 'blur' },
    widgets: { enabled: ['clock', 'weather'] },
  });
  const picture = { bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0]), ext: 'jpg' };
  const file = packFromDesktop({ name: 'Mine', author: 'Me' }, settings, { mode: 'light', accent: '#112233' }, picture);
  const again = normalizePack(JSON.parse(JSON.stringify(file)));
  assert.strictEqual(again.name, 'Mine');
  assert.strictEqual(again.mode, 'light');
  assert.strictEqual(again.live.scene, 'tide');
  assert.strictEqual(again.live.speed, 0.5);
  assert.strictEqual(again.taskbar, 'blur');
  assert.deepStrictEqual(again.widgets, ['clock', 'weather']);
  assert.ok(again.wallpaper.startsWith('data:image/jpeg;base64,'));
  // Saved on this PC with the picture as a file path, and read back.
  const saved = normalizeSavedPack(toSaved('pack-1', { ...again, wallpaper: 'C:\\packs\\pack-1\\wallpaper.jpg' }));
  assert.strictEqual(saved.id, 'pack-1');
  assert.strictEqual(saved.wallpaper, 'C:\\packs\\pack-1\\wallpaper.jpg');
  assert.strictEqual(saved.live.scene, 'tide');
});

test('undo snapshots and pack settings survive a save', () => {
  const settings = normalizeSettings({});
  const look = captureLook(settings);
  const reloaded = normalizeSettings(JSON.parse(JSON.stringify({ ...settings, previousLook: look, activePackId: 'builtin-cosy' })));
  assert.deepStrictEqual(reloaded.previousLook, look);
  assert.strictEqual(reloaded.activePackId, 'builtin-cosy');
  assert.deepStrictEqual(normalizeSettings({ customPacks: [{ id: 'nope' }, 'x'] }).customPacks, []);
});
