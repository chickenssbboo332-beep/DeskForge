// packs.js
// --------
// Theme packs: a whole desktop look in one file. One click on a pack
// changes, all together:
//   - the colours (accent, dark or light mode) and the normal wallpaper
//   - the live wallpaper (a scene, or the pack's own picture)
//   - the Windows taskbar style and the cursors
//   - which widgets are on, and how the dock looks
//
// Built-in packs are JSON files in the /packs folder. You can also turn your
// own desktop into a pack (Settings > Packs > Share), which saves a
// ".deskforge-pack" file with the wallpaper picture inside it, and someone
// else can import that file. Pack files are only data (no code), and every
// value is checked here before it is used.
//
// No Electron in this file, so the tests can load it.

const { SCENE_IDS, SPEEDS } = require('./live-wallpaper');
const { STYLE_IDS: TASKBAR_STYLE_IDS } = require('./taskbar-style');

const PACK_VERSION = 1;
// Big enough for a 4K photo, small enough that a broken file can't fill memory.
const MAX_PACK_BYTES = 25 * 1024 * 1024;
const MAX_WALLPAPER_BYTES = 18 * 1024 * 1024;
const CURSORS = ['off', 'accent', 'dark', 'light'];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, fallback, max) =>
  (typeof value === 'string' && value.trim() ? value.trim() : fallback).slice(0, max);
const oneOf = (value, options, fallback) => (options.includes(value) ? value : fallback);

// Turn anything into a clean pack (or throw a friendly error).
//   raw.look.wallpaper may be:
//     - a path inside /themes ("wallpapers/aurora.jpg") for built-in packs
//     - a "data:image/...;base64,..." picture for shared packs
//     - an absolute path, for packs already imported on this PC
function normalizePack(raw, { source = 'file' } = {}) {
  if (!isObject(raw) || raw.app !== 'DeskForge' || !isObject(raw.look)) {
    throw new Error("That file isn't a DeskForge theme pack");
  }
  if (Number.isInteger(raw.packVersion) && raw.packVersion > PACK_VERSION) {
    throw new Error('That pack was made by a newer DeskForge. Update DeskForge to use it');
  }
  const look = raw.look;
  const live = isObject(look.live) ? look.live : {};
  const dock = isObject(look.dock) ? look.dock : {};
  let wallpaper = typeof look.wallpaper === 'string' && look.wallpaper ? look.wallpaper : null;
  if (wallpaper && source === 'built-in' && !/^wallpapers\/[\w-]+\.(jpe?g|png|bmp)$/i.test(wallpaper)) wallpaper = null;
  if (wallpaper && source === 'file' && !wallpaper.startsWith('data:image/')) wallpaper = null; // never a path from someone else
  return {
    name: text(raw.name, 'Theme pack', 40),
    description: text(raw.description, '', 200),
    author: text(raw.author, 'Someone', 40),
    mode: oneOf(look.mode, ['dark', 'light'], 'dark'),
    accent: typeof look.accent === 'string' && /^#[0-9a-f]{6}$/i.test(look.accent) ? look.accent.toLowerCase() : '#4f8cff',
    wallpaper,
    live: {
      enabled: live.enabled !== false,
      // 'picture' = show the pack's own wallpaper picture, slowly drifting.
      scene: oneOf(live.scene, [...SCENE_IDS, 'picture'], 'aurora'),
      speed: oneOf(live.speed, SPEEDS, 1),
    },
    taskbar: oneOf(look.taskbar, TASKBAR_STYLE_IDS, 'off'),
    cursor: oneOf(look.cursor, CURSORS, 'off'),
    widgets: Array.isArray(look.widgets)
      ? [...new Set(look.widgets.filter((id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id)))].slice(0, 20)
      : ['clock'],
    dock: {
      enabled: dock.enabled !== false,
      style: oneOf(dock.style, ['dock', 'bar'], 'dock'),
      autoHide: dock.autoHide === true,
    },
  };
}

// Check a "data:image/..." picture: is it really a JPEG, PNG, BMP or WebP?
// (We look at the first bytes, not just the name.) Returns { ext, bytes }.
function decodeWallpaper(dataUrl) {
  const match = /^data:image\/[\w.+-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!match) throw new Error("The pack's wallpaper isn't a picture");
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length > MAX_WALLPAPER_BYTES) throw new Error("The pack's wallpaper is too big");
  const starts = (...b) => b.every((value, i) => bytes[i] === value);
  let ext = null;
  if (starts(0xff, 0xd8, 0xff)) ext = 'jpg';
  else if (starts(0x89, 0x50, 0x4e, 0x47)) ext = 'png';
  else if (starts(0x42, 0x4d)) ext = 'bmp';
  else if (starts(0x52, 0x49, 0x46, 0x46) && bytes.slice(8, 12).toString() === 'WEBP') ext = 'webp';
  if (!ext) throw new Error("The pack's wallpaper isn't a JPG, PNG, BMP or WebP picture");
  return { ext, bytes };
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', bmp: 'image/bmp', webp: 'image/webp' };

// Make a pack from the desktop as it is now, ready to save as a file.
//   settings: the current settings
//   theme:    the active theme ({ mode, accent })
//   picture:  { bytes, ext } of the wallpaper to put inside, or null
function packFromDesktop({ name, author, description }, settings, theme, picture) {
  const live = settings.liveWallpaper;
  // Your own video can't go inside a pack; a picture can (as 'picture').
  let scene = live.scene;
  if (scene === 'custom') scene = picture ? 'picture' : 'aurora';
  return {
    app: 'DeskForge',
    packVersion: PACK_VERSION,
    name: text(name, 'My desktop', 40),
    description: text(description, '', 200),
    author: text(author, 'Someone', 40),
    look: {
      mode: theme?.mode === 'light' ? 'light' : 'dark',
      accent: theme?.accent || '#4f8cff',
      wallpaper: picture ? `data:${MIME[picture.ext] || 'image/jpeg'};base64,${picture.bytes.toString('base64')}` : null,
      live: { enabled: live.enabled, scene, speed: live.speed },
      taskbar: settings.taskbar.style,
      cursor: settings.windowsLook.cursor,
      widgets: settings.widgets.enabled,
      dock: { enabled: settings.dock.enabled, style: settings.dock.style, autoHide: settings.dock.autoHide },
    },
  };
}

// The parts of the desktop a pack changes, so "Undo" can put them back.
function captureLook(settings) {
  const live = settings.liveWallpaper;
  return {
    themeId: settings.activeThemeId,
    live: { enabled: live.enabled, scene: live.scene, customId: live.customId, speed: live.speed },
    taskbar: settings.taskbar.style,
    cursor: settings.windowsLook.cursor,
    widgets: [...settings.widgets.enabled],
    dock: { enabled: settings.dock.enabled, style: settings.dock.style, autoHide: settings.dock.autoHide },
  };
}

// Check a saved "before" snapshot from settings.json.
function normalizeCapturedLook(raw) {
  if (!isObject(raw) || typeof raw.themeId !== 'string') return null;
  const live = isObject(raw.live) ? raw.live : {};
  const dock = isObject(raw.dock) ? raw.dock : {};
  return {
    themeId: raw.themeId,
    live: {
      enabled: live.enabled === true,
      scene: oneOf(live.scene, [...SCENE_IDS, 'custom'], 'aurora'),
      customId: typeof live.customId === 'string' ? live.customId : null,
      speed: oneOf(live.speed, SPEEDS, 1),
    },
    taskbar: oneOf(raw.taskbar, TASKBAR_STYLE_IDS, 'off'),
    cursor: oneOf(raw.cursor, CURSORS, 'off'),
    widgets: Array.isArray(raw.widgets) ? raw.widgets.filter((id) => typeof id === 'string') : [],
    dock: { enabled: dock.enabled !== false, style: oneOf(dock.style, ['dock', 'bar'], 'dock'), autoHide: dock.autoHide === true },
  };
}

// A pack imported on this PC, as kept in settings.json (wallpaper is a path).
function normalizeSavedPack(raw) {
  if (!isObject(raw) || typeof raw.id !== 'string' || !/^pack-[\w-]{1,60}$/.test(raw.id)) return null;
  try {
    const pack = normalizePack({ ...raw, app: 'DeskForge' }, { source: 'saved' });
    const wallpaper = typeof raw.look?.wallpaper === 'string' && !raw.look.wallpaper.startsWith('data:') ? raw.look.wallpaper : null;
    return { id: raw.id, ...pack, wallpaper };
  } catch {
    return null;
  }
}

// Turn a clean pack back into the shape saved in settings.json.
function toSaved(id, pack) {
  const { name, description, author, wallpaper, ...look } = pack;
  return { id, name, description, author, look: { ...look, wallpaper } };
}

module.exports = {
  PACK_VERSION,
  MAX_PACK_BYTES,
  normalizePack,
  decodeWallpaper,
  packFromDesktop,
  captureLook,
  normalizeCapturedLook,
  normalizeSavedPack,
  toSaved,
};
