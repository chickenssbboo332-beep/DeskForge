// validation.js
// -------------
// Small, pure helper functions that check things DeskForge gets from
// outside: theme files, widget manifests, dock targets, window positions and
// sunrise/sunset times. "Pure" means they only look at their arguments
// (no files, no Electron), which makes them easy to test (see /test).

const path = require('path');

const { isHexColour, isObject } = require('./settings-schema');

// ---------------------------------------------------------------------------
// Themes
// ---------------------------------------------------------------------------

// Check a theme file from the /themes folder. Returns { theme } when it is
// usable, or { error } explaining what is wrong.
function validateThemeFile(data) {
  if (!isObject(data)) return { error: 'theme file must contain a JSON object' };
  if (typeof data.name !== 'string' || !data.name.trim()) return { error: '"name" is missing' };
  if (data.mode !== 'dark' && data.mode !== 'light') return { error: '"mode" must be "dark" or "light"' };
  if (!isHexColour(data.accent)) return { error: '"accent" must be a colour like "#ff7a3d"' };
  if (data.wallpaper !== undefined && data.wallpaper !== null) {
    if (typeof data.wallpaper !== 'string') return { error: '"wallpaper" must be a file name' };
    // Built-in theme wallpapers must stay inside the /themes folder.
    if (/(^|[\\/])\.\.([\\/]|$)/.test(data.wallpaper) || /^([a-z]:|[\\/])/i.test(data.wallpaper)) {
      return { error: '"wallpaper" must be a path inside the themes folder' };
    }
    if (!/\.(jpe?g|png|bmp)$/i.test(data.wallpaper)) {
      return { error: '"wallpaper" must be a .jpg, .png or .bmp image' };
    }
  }
  return {
    theme: {
      name: data.name.trim().slice(0, 40),
      mode: data.mode,
      accent: data.accent,
      wallpaper: data.wallpaper || null,
    },
  };
}

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

const WIDGET_SIZE = { min: 80, max: 1200 };
const WIDGET_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

// Check a widget.json file. Returns { manifest, warnings } or { error }.
function validateWidgetManifest(folderName, data) {
  if (!WIDGET_ID.test(folderName)) {
    return { error: 'folder name may only use letters, numbers, ".", "_" and "-"' };
  }
  if (!isObject(data)) return { error: 'widget.json must contain a JSON object' };

  const warnings = [];
  const size = (value, name, fallback) => {
    if (value === undefined) return fallback;
    if (!Number.isFinite(value)) {
      warnings.push(`"${name}" is not a number, using ${fallback}`);
      return fallback;
    }
    const clamped = Math.round(Math.min(WIDGET_SIZE.max, Math.max(WIDGET_SIZE.min, value)));
    if (clamped !== value) warnings.push(`"${name}" was limited to ${clamped}`);
    return clamped;
  };
  const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

  return {
    manifest: {
      name: text(data.name, 40) || folderName,
      description: text(data.description, 200),
      author: text(data.author, 60),
      version: text(data.version, 20),
      width: size(data.width, 'width', 260),
      height: size(data.height, 'height', 160),
    },
    warnings,
  };
}

// Work out which file a deskforge-widget:// address points to, or null if
// it tries to leave the widget's folder (for example with "../").
function resolveWidgetFile(requestUrl, widgetsById) {
  const url = new URL(requestUrl);
  const widget = widgetsById.get(url.hostname);
  if (!widget) return null;
  let relative;
  try {
    relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  } catch {
    return null; // badly encoded address
  }
  const file = path.resolve(widget.folder, relative);
  const inside = file.startsWith(path.resolve(widget.folder) + path.sep);
  return inside ? file : null;
}

// ---------------------------------------------------------------------------
// Dock
// ---------------------------------------------------------------------------

// Links look like "https://..." or "ms-settings:". A Windows drive such as
// "C:\" is not a link, which is why we ask for at least two letters.
function isLink(target) {
  return typeof target === 'string' && /^[a-z][a-z0-9+.-]+:/i.test(target);
}

// Links the dock may open. App links such as "spotify:" or "ms-settings:"
// are fine, but a few kinds can run code or open local files in surprising
// ways, so we refuse those.
const UNSAFE_LINK = /^(javascript|vbscript|data|file|blob|about|jar):/i;
function isSafeLink(target) {
  return isLink(target) && !UNSAFE_LINK.test(target.trim());
}

// ---------------------------------------------------------------------------
// Windows on screens
// ---------------------------------------------------------------------------

// Is enough of a window (at x, y with this width/height) on one of the
// screens to be seen and dragged? `areas` are the screens' work areas.
// Used to rescue widgets saved on a monitor that is no longer plugged in.
function isVisibleOnScreens({ x, y, width, height }, areas, minVisible = 40) {
  return areas.some((area) => {
    const overlapX = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
    const overlapY = Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
    return overlapX >= Math.min(minVisible, width) && overlapY >= Math.min(minVisible, height);
  });
}

// ---------------------------------------------------------------------------
// Day and night
// ---------------------------------------------------------------------------

// Is it day or night at `now`, given today's sunrise and sunset (Dates)?
function sunPeriod(now, sunrise, sunset) {
  const valid = (date) => date instanceof Date && !Number.isNaN(date.getTime());
  if (!valid(sunrise) || !valid(sunset)) return null;
  return now >= sunrise && now < sunset ? 'day' : 'night';
}

module.exports = {
  validateThemeFile,
  validateWidgetManifest,
  resolveWidgetFile,
  isLink,
  isSafeLink,
  isVisibleOnScreens,
  sunPeriod,
  WIDGET_SIZE,
};
