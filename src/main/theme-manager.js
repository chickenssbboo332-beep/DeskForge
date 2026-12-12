// theme-manager.js
// ----------------
// A DeskForge "theme" changes three things together:
//   1. the Windows wallpaper
//   2. light or dark mode (for Windows and for DeskForge itself)
//   3. the accent colour used by the dock and widgets
// and, if the user switched them on, the Windows accent colour and cursors
// (see system-look.js).
//
// A theme is just a small object like this:
//   { id: 'ember', name: 'Ember', mode: 'dark', accent: '#ff7a3d', wallpaper: 'C:\\...\\ember.jpg' }
//
// Built-in themes are JSON files in the /themes folder. Themes the user
// creates in Settings are saved in settings.json under `customThemes`.
//
// This file also runs the automatic sunset switch: once a minute it checks
// whether the sun has risen or set and swaps between the day and night theme.

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { app } = require('electron');

const store = require('./settings-store');
const desktop = require('./windows-desktop');
const systemLook = require('./system-look');
const { getWeather } = require('./data-services');
const { validateThemeFile, sunPeriod } = require('./validation');

const BUILT_IN_THEMES_DIR = path.join(__dirname, '..', '..', 'themes');

// Other parts of the app listen for 'theme-applied' to restyle themselves.
const events = new EventEmitter();

// ---------------------------------------------------------------------------
// Listing themes
// ---------------------------------------------------------------------------

function loadBuiltInThemes() {
  const themes = [];
  for (const file of fs.readdirSync(BUILT_IN_THEMES_DIR)) {
    if (!file.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(BUILT_IN_THEMES_DIR, file), 'utf8'));
      const { theme, error } = validateThemeFile(data);
      if (error) throw new Error(error);
      theme.id = path.basename(file, '.json');
      theme.builtIn = true;
      // Wallpaper paths in theme files are relative to the /themes folder.
      if (theme.wallpaper) theme.wallpaper = path.join(BUILT_IN_THEMES_DIR, theme.wallpaper);
      themes.push(theme);
    } catch (err) {
      console.warn(`[DeskForge] Skipping broken theme file ${file}: ${err.message}`);
    }
  }
  return themes;
}

function listThemes() {
  return [...loadBuiltInThemes(), ...store.get().customThemes];
}

function findTheme(id) {
  return listThemes().find((theme) => theme.id === id);
}

function getActiveTheme() {
  return findTheme(store.get().activeThemeId) || listThemes()[0];
}

// ---------------------------------------------------------------------------
// Creating and deleting custom themes
// ---------------------------------------------------------------------------

function saveCustomTheme({ name, mode, accent, wallpaper } = {}) {
  if (wallpaper && !/\.(jpe?g|png|bmp)$/i.test(wallpaper)) {
    throw new Error('The wallpaper must be a .jpg, .png or .bmp image');
  }
  const theme = {
    id: `custom-${Date.now()}`,
    name: typeof name === 'string' && name.trim() ? name.trim() : 'My theme',
    mode: mode === 'light' ? 'light' : 'dark',
    accent: /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#4f8cff',
    wallpaper: wallpaper || null,
    builtIn: false,
  };
  store.update({ customThemes: [...store.get().customThemes, theme] });
  // The store checks and tidies values, so return the saved copy.
  return store.get().customThemes.find((t) => t.id === theme.id);
}

function deleteCustomTheme(id) {
  store.update({ customThemes: store.get().customThemes.filter((t) => t.id !== id) });
}

// ---------------------------------------------------------------------------
// Applying a theme
// ---------------------------------------------------------------------------

// Windows can't read files from inside a packaged app (an .asar archive),
// so we copy the wallpaper to DeskForge's own folder first.
function copyWallpaperToUserData(source) {
  const folder = path.join(app.getPath('userData'), 'wallpapers');
  fs.mkdirSync(folder, { recursive: true });
  const target = path.join(folder, path.basename(source));
  // Copy again if the file changed (for example a newer DeskForge version
  // ships an improved wallpaper with the same name).
  const needsCopy = !fs.existsSync(target) || fs.statSync(target).size !== fs.statSync(source).size;
  if (needsCopy) fs.copyFileSync(source, target);
  return target;
}

async function applyTheme(id) {
  const theme = findTheme(id);
  if (!theme) throw new Error(`No theme with id "${id}"`);

  store.update({ activeThemeId: theme.id });

  // Restyle DeskForge's own windows straight away, before Windows catches up.
  events.emit('theme-applied', theme);

  // Then change Windows itself. If one part fails we still try the other.
  const problems = [];
  if (theme.wallpaper && !fs.existsSync(theme.wallpaper)) {
    // The image was moved or deleted. Keep the current wallpaper rather than
    // giving Windows a path that doesn't exist (which turns the desktop black).
    problems.push('wallpaper: the image file was not found, so the wallpaper was left as it was');
  } else if (theme.wallpaper) {
    try {
      const image = theme.builtIn ? copyWallpaperToUserData(theme.wallpaper) : theme.wallpaper;
      await desktop.setWallpaper(image);
    } catch (err) {
      problems.push(`wallpaper: ${err.message}`);
    }
  }
  try {
    await desktop.setDarkMode(theme.mode === 'dark');
  } catch (err) {
    problems.push(`dark mode: ${err.message}`);
  }
  problems.push(...(await systemLook.applyForTheme(theme, store.get().windowsLook)));
  if (problems.length) console.warn('[DeskForge] Theme partly applied.', problems);

  return { theme, problems };
}

// ---------------------------------------------------------------------------
// Automatic sunset switch
// ---------------------------------------------------------------------------

// If we can't get real times (no internet), fall back to 7am and 7pm.
function fallbackSunTimes() {
  const sunrise = new Date();
  sunrise.setHours(7, 0, 0, 0);
  const sunset = new Date();
  sunset.setHours(19, 0, 0, 0);
  return { sunrise, sunset, isEstimate: true };
}

async function getSunTimes() {
  const settings = store.get();
  try {
    const weather = await getWeather(settings.location, settings.temperatureUnit);
    const sunrise = new Date(weather.sunrise);
    const sunset = new Date(weather.sunset);
    // No sunrise/sunset (polar day or night) counts as "unknown".
    if (!sunPeriod(new Date(), sunrise, sunset)) return fallbackSunTimes();
    return { sunrise, sunset, isEstimate: false };
  } catch {
    return fallbackSunTimes();
  }
}

let lastPeriod = null; // 'day' or 'night'
let timer = null;

async function checkSun() {
  const { autoSwitch } = store.get();
  if (!autoSwitch.enabled) {
    lastPeriod = null;
    return;
  }

  const { sunrise, sunset } = await getSunTimes();
  const period = sunPeriod(new Date(), sunrise, sunset);

  // Only switch when day turns to night (or back). That way, if you pick a
  // different theme by hand, DeskForge won't undo it a minute later.
  if (period !== lastPeriod) {
    lastPeriod = period;
    const id = period === 'day' ? autoSwitch.dayThemeId : autoSwitch.nightThemeId;
    if (id !== store.get().activeThemeId) await applyTheme(id).catch(console.error);
  }
}

function startAutoSwitch() {
  clearInterval(timer);
  lastPeriod = null; // forces a fresh check, e.g. after settings change
  checkSun();
  timer = setInterval(checkSun, 60 * 1000);
}

module.exports = {
  events,
  listThemes,
  getActiveTheme,
  applyTheme,
  saveCustomTheme,
  deleteCustomTheme,
  getSunTimes,
  startAutoSwitch,
};
