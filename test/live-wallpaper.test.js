// Tests for live wallpapers: settings, when to rest, and the sky maths.
const test = require('node:test');
const assert = require('node:assert');

const { SCENE_IDS, normalizeLiveWallpaper, shouldPause } = require('../src/main/live-wallpaper');
const scenes = require('../src/renderer/live-wallpaper/scenes');
const { normalizeSettings } = require('../src/main/settings-schema');

test('every scene in the list can be drawn', () => {
  assert.deepStrictEqual([...SCENE_IDS].sort(), [...scenes.ids].sort());
});

test('live wallpaper settings are repaired', () => {
  const clean = normalizeLiveWallpaper({ enabled: 'yes', scene: 'lava', speed: 9, fps: 144, music: false });
  assert.strictEqual(clean.enabled, false);
  assert.strictEqual(clean.scene, 'aurora');
  assert.strictEqual(clean.speed, 1);
  assert.strictEqual(clean.fps, 30);
  assert.strictEqual(clean.music, false);
  // Old settings files get the defaults: off.
  assert.strictEqual(normalizeSettings({}).liveWallpaper.enabled, false);
  assert.strictEqual(normalizeSettings({ liveWallpaper: { enabled: true, scene: 'sky' } }).liveWallpaper.scene, 'sky');
});

test('the animation rests when an app hides the screen', () => {
  const display = { bounds: { x: 0, y: 0, width: 1280, height: 720 }, workArea: { x: 0, y: 0, width: 1280, height: 672 } };
  const settings = normalizeLiveWallpaper({ enabled: true });
  const app = (rect, extra = {}) => ({ className: 'Chrome_WidgetWin_1', rect, ...extra });

  assert.strictEqual(shouldPause({ active: null, display, settings, onBattery: false }).paused, false);
  // A small window: keep animating.
  assert.strictEqual(shouldPause({ active: app({ x: 100, y: 100, width: 600, height: 400 }), display, settings }).paused, false);
  // A game filling the screen.
  assert.deepStrictEqual(shouldPause({ active: app({ x: 0, y: 0, width: 1280, height: 720 }), display, settings }), { paused: true, reason: 'full-screen' });
  // A maximised window.
  assert.strictEqual(shouldPause({ active: app({ x: 0, y: 0, width: 1280, height: 672 }, { maximized: true }), display, settings }).reason, 'maximised');
  // A maximised window on ANOTHER screen doesn't pause this one.
  assert.strictEqual(shouldPause({ active: app({ x: 1280, y: 0, width: 1920, height: 1040 }, { maximized: true }), display, settings }).paused, false);
  // The desktop itself never pauses it.
  assert.strictEqual(shouldPause({ active: app({ x: 0, y: 0, width: 1280, height: 720 }, { className: 'Progman' }), display, settings }).paused, false);
  // Battery, only if that option is on.
  assert.strictEqual(shouldPause({ active: null, display, settings, onBattery: true }).reason, 'battery');
  assert.strictEqual(shouldPause({ active: null, display, settings: { ...settings, pauseOnBattery: false }, onBattery: true }).paused, false);
  // The user can switch resting off.
  const always = { ...settings, pauseWhenCovered: false };
  assert.strictEqual(shouldPause({ active: app({ x: 0, y: 0, width: 1280, height: 720 }), display, settings: always }).paused, false);
});

test('the sun is high at noon and below the horizon at midnight', () => {
  const day = new Date(2026, 5, 21, 0, 0, 0).getTime();
  const sunrise = day + 6 * 3600e3;
  const sunset = day + 18 * 3600e3;
  const noon = scenes.skyState(day + 12 * 3600e3, sunrise, sunset);
  assert.ok(noon.isDay);
  assert.ok(noon.altitude > 0.99);
  const midnight = scenes.skyState(day + 0.5 * 3600e3, sunrise, sunset);
  assert.ok(!midnight.isDay);
  assert.ok(midnight.altitude < -0.9);
  // Yesterday's or tomorrow's times still work.
  const tomorrow = scenes.skyState(day + 36 * 3600e3, sunrise, sunset);
  assert.ok(tomorrow.isDay && tomorrow.altitude > 0.99);
  // No sun times at all (offline): fall back to a 7am-7pm day.
  const offline = scenes.skyState(new Date(2026, 0, 1, 13, 0).getTime(), null, null);
  assert.ok(offline.isDay);
});

test('sky colours run from night to day, and weather is read correctly', () => {
  const night = scenes.skyPalette(-1).top;
  const noon = scenes.skyPalette(1).top;
  const brightness = (hex) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
  assert.ok(brightness(noon) > brightness(night) * 3);
  assert.match(scenes.skyPalette(0).bottom, /^#[0-9a-f]{6}$/);
  assert.strictEqual(scenes.weatherEffects('rain').rain, 1);
  assert.strictEqual(scenes.weatherEffects('snow').snow, 1);
  assert.strictEqual(scenes.weatherEffects('storm').storm, true);
  assert.strictEqual(scenes.weatherEffects('something-new').rain, 0); // unknown: clear
});

test('colour helpers', () => {
  assert.strictEqual(scenes.mixHex('#000000', '#ffffff', 0.5), '#808080');
  assert.strictEqual(scenes.shiftHue('#ff0000', 120).toLowerCase(), '#00ff00');
});

test('your own wallpapers: pictures, GIFs and videos are kept, other files are not', () => {
  const { kindOf } = require('../src/main/live-wallpaper');
  assert.strictEqual(kindOf('C:\\Pics\\beach.JPG'), 'image');
  assert.strictEqual(kindOf('/home/me/loop.gif'), 'image');
  assert.strictEqual(kindOf('rain.mp4'), 'video');
  assert.strictEqual(kindOf('notes.txt'), null);
  const clean = normalizeLiveWallpaper({
    scene: 'custom',
    customId: 'b',
    custom: [
      { id: 'a', name: 'Beach', file: 'C:\\beach.jpg', motion: 'still' },
      { id: 'b', file: 'D:\\rain.webm', motion: 'spin' },
      { id: 'c', file: 'virus.exe' },
      { id: 'a', file: 'C:\\again.png' },
    ],
  });
  assert.deepStrictEqual(clean.custom.map((c) => c.id), ['a', 'b']);
  assert.strictEqual(clean.custom[0].motion, 'still');
  assert.strictEqual(clean.custom[1].kind, 'video');
  assert.strictEqual(clean.custom[1].motion, 'drift');
  assert.strictEqual(clean.custom[1].name, 'My wallpaper');
  assert.strictEqual(clean.scene, 'custom');
  // 'custom' with nothing chosen falls back to a built-in scene.
  assert.strictEqual(normalizeLiveWallpaper({ scene: 'custom', customId: 'gone', custom: [] }).scene, 'aurora');
});
