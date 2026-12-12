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
});

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Turn anything into valid live wallpaper settings.
function normalizeLiveWallpaper(raw) {
  const value = isObject(raw) ? raw : {};
  const bool = (key) => (typeof value[key] === 'boolean' ? value[key] : DEFAULTS[key]);
  return {
    enabled: bool('enabled'),
    scene: SCENE_IDS.includes(value.scene) ? value.scene : DEFAULTS.scene,
    speed: SPEEDS.includes(value.speed) ? value.speed : DEFAULTS.speed,
    music: bool('music'),
    fps: FRAME_RATES.includes(value.fps) ? value.fps : DEFAULTS.fps,
    pauseWhenCovered: bool('pauseWhenCovered'),
    pauseOnBattery: bool('pauseOnBattery'),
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

module.exports = { SCENES, SCENE_IDS, SPEEDS, FRAME_RATES, DEFAULTS, normalizeLiveWallpaper, shouldPause };
