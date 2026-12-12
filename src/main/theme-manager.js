// theme-manager.js
// ----------------
// A DeskForge "theme" changes three things together:
//   1. the Windows wallpaper
//   2. light or dark mode (for Windows and for DeskForge itself)
//   3. the accent colour used by the dock and widgets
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
const { getWeather } = require('./data-services');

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
      const theme = JSON.parse(fs.readFileSync(path.join(BUILT_IN_THEMES_DIR, file), 'utf8'));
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

function saveCustomTheme({ name, mode, accent, wallpaper }) {
  const theme = {
    id: `custom-${Date.now()}`,
    name: name || 'My theme',
    mode: mode === 'light' ? 'light' : 'dark',
    accent: /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#4f8cff',
    wallpaper: wallpaper || null,
    builtIn: false,
  };
  store.update({ customThemes: [...store.get().customThemes, theme] });
  return theme;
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
  if (!fs.existsSync(target)) fs.copyFileSync(source, target);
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
  if (theme.wallpaper) {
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
    // "2026-12-12T07:58" has no time zone, so JavaScript reads it as local
    // time, which is what we want when the city is where you live.
    return { sunrise: new Date(weather.sunrise), sunset: new Date(weather.sunset), isEstimate: false };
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
  const now = new Date();
  const period = now >= sunrise && now < sunset ? 'day' : 'night';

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
