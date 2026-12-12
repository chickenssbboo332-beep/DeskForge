// live-wallpaper.js
// -----------------
// The choices behind live wallpapers, kept free of Electron so the tests in
// /test can load them: which scenes there are, what the settings may be,
// and when the animation should rest to save power.
//
// The drawing itself is in src/renderer/live-wallpaper/scenes.js, and
// live-wallpaper-manager.js opens the windows.

// Every scene DeskForge can draw. `reacts` lists what the scene follows:
//   'music'   -> moves with the sound your PC is playing
//   'time'    -> follows the real time of day where you live
//   'weather' -> shows the real weather where you live
//   'accent'  -> takes its colours from the theme
const SCENES = {
  aurora: {
    name: 'Aurora',
    description: 'Ribbons of light ripple over snowy peaks under a sky full of stars.',
    reacts: ['music', 'accent'],
  },
  sky: {
    name: 'Living sky',
    description: 'The real sky where you live. The sun crosses it through the day, and rain, snow, fog and storms follow your weather.',
    reacts: ['time', 'weather'],
  },
  pulse: {
    name: 'Pulse',
    description: 'A ring of light that dances to whatever you are listening to.',
    reacts: ['music', 'accent'],
  },
  neon: {
    name: 'Neon drive',
    description: 'An endless glowing road towards a striped sunset. The grid beats with your music.',
    reacts: ['music', 'accent'],
  },
  tide: {
    name: 'Tide',
    description: 'Moonlit waves roll in, one layer behind another. Louder music, bigger waves.',
    reacts: ['music', 'time'],
  },
  fireflies: {
    name: 'Fireflies',
    description: 'Warm lights drift and blink over a dark forest.',
    reacts: ['music', 'accent'],
  },
  silk: {
    name: 'Silk',
    description: 'Soft colours slowly flow into each other. Calm, and very light on your PC.',
    reacts: ['accent'],
  },
};

const SCENE_IDS = Object.keys(SCENES);

// Your own wallpapers: a picture (still, or slowly drifting), an animated
// GIF, or a video. 'custom' is the scene id used while one is showing.
const IMAGE_TYPES = ['jpg', 'jpeg', 'png', 'bmp', 'webp', 'gif'];
const VIDEO_TYPES = ['mp4', 'webm', 'm4v', 'mov'];
const MOTIONS = ['still', 'drift'];
const MAX_CUSTOM = 50;

// 'image', 'video' or null (not a type we can show).
function kindOf(file) {
  const ext = String(file || '').split('.').pop().toLowerCase();
  if (IMAGE_TYPES.includes(ext)) return 'image';
  if (VIDEO_TYPES.includes(ext)) return 'video';
  return null;
}

function normalizeCustom(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const clean = [];
  for (const item of list) {
    if (!isObject(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
    if (typeof item.file !== 'string' || item.file.length > 2000 || !kindOf(item.file)) continue;
    seen.add(item.id);
    clean.push({
      id: item.id.slice(0, 64),
      name: (typeof item.name === 'string' && item.name.trim() ? item.name.trim() : 'My wallpaper').slice(0, 60),
      file: item.file,
      kind: kindOf(item.file),
      // Pictures can stay still or drift slowly (a gentle zoom and pan).
      // Videos and GIFs move by themselves.
      motion: MOTIONS.includes(item.motion) ? item.motion : 'drift',
    });
  }
  return clean.slice(0, MAX_CUSTOM);
}
const SPEEDS = [0.5, 1, 1.5];
const FRAME_RATES = [30, 60];

const DEFAULTS = Object.freeze({
  // Off until the user picks a scene.
  enabled: false,
  scene: 'aurora',
  // 0.5 slow, 1 normal, 1.5 fast.
  speed: 1,
  // Move with the sound your PC is playing (only analysed on your PC).
  music: true,
  // Frames per second. 30 looks smooth and uses half the power of 60.
  fps: 30,
  // Rest while a maximised or full-screen app (like a game) hides the desktop.
  pauseWhenCovered: true,
  // Rest while a laptop runs on battery.
  pauseOnBattery: true,
  // Your own pictures and videos, and which one is showing when scene is 'custom'.
  custom: [],
  customId: null,
});

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Turn anything into valid live wallpaper settings.
function normalizeLiveWallpaper(raw) {
  const value = isObject(raw) ? raw : {};
  const bool = (key) => (typeof value[key] === 'boolean' ? value[key] : DEFAULTS[key]);
  const custom = normalizeCustom(value.custom);
  const customId = custom.some((c) => c.id === value.customId) ? value.customId : null;
  // 'custom' only makes sense while one of your own wallpapers is chosen.
  const sceneOk = SCENE_IDS.includes(value.scene) || (value.scene === 'custom' && customId);
  return {
    enabled: bool('enabled'),
    scene: sceneOk ? value.scene : DEFAULTS.scene,
    speed: SPEEDS.includes(value.speed) ? value.speed : DEFAULTS.speed,
    music: bool('music'),
    fps: FRAME_RATES.includes(value.fps) ? value.fps : DEFAULTS.fps,
    pauseWhenCovered: bool('pauseWhenCovered'),
    pauseOnBattery: bool('pauseOnBattery'),
    custom,
    customId,
  };
}

// Does `rect` (the active window) hide all of `bounds` (a screen)?
function covers(rect, bounds) {
  return (
    rect.x <= bounds.x &&
    rect.y <= bounds.y &&
    rect.x + rect.width >= bounds.x + bounds.width &&
    rect.y + rect.height >= bounds.y + bounds.height
  );
}

const centreIsOn = (rect, bounds) => {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return cx >= bounds.x && cx < bounds.x + bounds.width && cy >= bounds.y && cy < bounds.y + bounds.height;
};

// Should the wallpaper on this screen rest?
//   active:    the active window (rect already in DIPs as `rect`), or null
//   display:   { bounds, workArea }
//   settings:  live wallpaper settings
//   onBattery: is the PC running on battery?
// Answers { paused, reason }.
function shouldPause({ active, display, settings, onBattery }) {
  if (settings.pauseOnBattery && onBattery) return { paused: true, reason: 'battery' };
  if (!settings.pauseWhenCovered || !active || active.minimized || !active.rect) return { paused: false, reason: '' };
  // The desktop itself, the taskbar and so on never hide the wallpaper.
  if (['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd'].includes(active.className)) {
    return { paused: false, reason: '' };
  }
  if (covers(active.rect, display.bounds)) return { paused: true, reason: 'full-screen' };
  if (active.maximized && centreIsOn(active.rect, display.bounds)) return { paused: true, reason: 'maximised' };
  // A window that fills the whole work area is "maximised" in all but name.
  if (covers(active.rect, display.workArea)) return { paused: true, reason: 'maximised' };
  return { paused: false, reason: '' };
}

module.exports = { SCENES, SCENE_IDS, IMAGE_TYPES, VIDEO_TYPES, MOTIONS, MAX_CUSTOM, kindOf, SPEEDS, FRAME_RATES, DEFAULTS, normalizeLiveWallpaper, shouldPause };
