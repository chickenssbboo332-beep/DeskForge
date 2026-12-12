// taskbar-manager.js
// ------------------
// Restyles the real Windows taskbar: clear, tinted with the theme colour,
// frosted or acrylic. And (Windows 11) puts its icons in the centre or on
// the left.
//
// The style uses a Windows function that isn't officially documented
// (SetWindowCompositionAttribute, the same one apps like TranslucentTB use).
// It changes nothing permanent: Windows forgets it when Explorer restarts or
// you sign out. Explorer also redraws the taskbar now and then (for example
// when the Start menu opens), so DeskForge applies the style again every
// second while it is on. Switching it off, or quitting DeskForge, hands the
// taskbar back to Windows.
//
// The icon position is a normal Windows setting (TaskbarAl). DeskForge saves
// your own value first and puts it back when you choose "Leave as it is".

const store = require('./settings-store');
const helper = require('./window-helper');
const systemLook = require('./system-look');
const { accentFor } = require('./taskbar-style');

const REAPPLY_MS = 1000;

let getTheme = () => ({ accent: '#4f8cff', mode: 'dark' });
let timer = null;
let applied = false; // has DeskForge changed the taskbar since it started?

function init({ theme }) {
  if (theme) getTheme = theme;
  refresh().catch((err) => console.warn('[DeskForge] Taskbar style:', err.message));
}

// Apply the current style once. Returns how many taskbars changed (one per screen).
async function applyNow() {
  const { style } = store.get().taskbar;
  if (style === 'off' || !helper.isWindows) return 0;
  const theme = getTheme() || {};
  const { mode, colour } = accentFor(style, theme.accent, theme.mode);
  const changed = await helper.setTaskbarAccent(mode, colour);
  applied = true;
  return Number(changed) || 0;
}

// Give the taskbar back to Windows.
async function reset() {
  if (!applied || !helper.isWindows) return;
  applied = false;
  await helper.setTaskbarAccent(0, 0);
}

// Match the settings: start or stop re-applying the style.
async function refresh() {
  clearInterval(timer);
  timer = null;
  if (!helper.isWindows) return 0;
  if (store.get().taskbar.style === 'off') {
    await reset();
    return 0;
  }
  const changed = await applyNow();
  timer = setInterval(() => applyNow().catch(() => {}), REAPPLY_MS);
  return changed;
}

// Change the style and/or icon position. Returns { changed, problems }.
async function update({ style, align } = {}) {
  const before = store.get().taskbar;
  const changes = {};
  if (style !== undefined) changes.style = style;
  if (align !== undefined) changes.align = align;
  store.update({ taskbar: changes });
  const after = store.get().taskbar;
  const problems = [];
  if (after.align !== before.align) problems.push(...(await systemLook.setTaskbarAlignment(after.align)));
  let changed = 0;
  try {
    changed = await refresh();
  } catch (err) {
    problems.push(`taskbar style: ${err.message}`);
  }
  return { taskbar: after, changed, problems };
}

// Called as DeskForge quits: hand the taskbar back (but don't wait long).
function beforeQuit() {
  clearInterval(timer);
  timer = null;
  if (!applied) return Promise.resolve();
  return Promise.race([reset().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1500))]);
}

module.exports = { init, refresh, update, beforeQuit };
