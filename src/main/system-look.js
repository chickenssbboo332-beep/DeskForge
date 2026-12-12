// system-look.js
// --------------
// Gives Windows itself the theme's accent colour and DeskForge cursors.
//
// Both are OFF until the user switches them on (Settings > Themes >
// "Windows accent colour and cursors"), because they change Windows, not
// just DeskForge.
//
// Safety net: before DeskForge changes any of these Windows settings for the
// first time, it saves the original values in windows-look-backup.json (in
// DeskForge's own folder). Switching an option off, or pressing "Restore my
// Windows look", writes the originals back exactly and deletes the backup.
//
// windows-look.js works out what to write; this file does the writing.

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const desktop = require('./windows-desktop');
const look = require('./windows-look');

const backupFile = () => path.join(app.getPath('userData'), 'windows-look-backup.json');
const id = ({ key, name }) => `${key}|${name}`;

// ---------------------------------------------------------------------------
// The backup of the original Windows values
// ---------------------------------------------------------------------------

function readBackup() {
  try {
    const data = JSON.parse(fs.readFileSync(backupFile(), 'utf8'));
    return data && typeof data.values === 'object' ? data : { values: {} };
  } catch {
    return { values: {} };
  }
}

function writeBackup(backup) {
  const file = backupFile();
  if (!Object.keys(backup.values).length) {
    fs.rmSync(file, { force: true });
    return;
  }
  // Write to a temporary file first so a crash can't leave half a backup.
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(backup, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

function hasBackup() {
  return Object.keys(readBackup().values).length > 0;
}

// Save the current value of each registry entry, unless it is already saved
// (the backup must keep the user's ORIGINAL look, not DeskForge's last one).
async function backUp(entries) {
  const backup = readBackup();
  const missing = entries.filter((entry) => !backup.values[id(entry)]);
  if (!missing.length) return;
  const byKey = {};
  for (const key of new Set(missing.map((e) => e.key))) byKey[key] = await desktop.regQuery(key);
  for (const entry of missing) {
    const current = byKey[entry.key][entry.name];
    backup.values[id(entry)] = current
      ? { key: entry.key, name: entry.name, exists: true, type: current.type, data: current.data }
      : { key: entry.key, name: entry.name, exists: false };
  }
  backup.savedAt = backup.savedAt || new Date().toISOString();
  writeBackup(backup);
}

// Put saved values back. `entries` limits it to some values (default: all).
async function restoreValues(entries) {
  const backup = readBackup();
  const wanted = entries ? new Set(entries.map(id)) : null;
  const problems = [];
  for (const [key, saved] of Object.entries(backup.values)) {
    if (wanted && !wanted.has(key)) continue;
    try {
      if (saved.exists) await desktop.regWrite(saved);
      else await desktop.regDelete(saved);
      delete backup.values[key];
    } catch (err) {
      problems.push(`${saved.name || '(default)'}: ${err.message}`);
    }
  }
  writeBackup(backup);
  return problems;
}

// ---------------------------------------------------------------------------
// Cursor files
// ---------------------------------------------------------------------------

// Write the .cur files for a style into DeskForge's folder and return their
// paths. Accent cursors get a folder per colour, so switching back to a
// theme reuses its files.
function writeCursorFiles(style, accent) {
  const name = style === 'accent' ? `accent-${accent.slice(1).toLowerCase()}` : style;
  const folder = path.join(app.getPath('userData'), 'cursors', name);
  fs.mkdirSync(folder, { recursive: true });
  const files = look.buildCursorFiles(style, accent);
  const paths = {};
  for (const [role, data] of Object.entries(files)) {
    paths[role] = path.join(folder, `${role.toLowerCase()}.cur`);
    if (!fs.existsSync(paths[role])) fs.writeFileSync(paths[role], data);
  }
  return paths;
}

// ---------------------------------------------------------------------------
// Applying and restoring
// ---------------------------------------------------------------------------

// Give Windows the look of `theme`, as far as `options` allow.
// options = { accent: true/false, cursor: 'off' | 'accent' | 'dark' | 'light' }
// Returns a list of problems (empty when everything worked).
async function applyForTheme(theme, options) {
  if (!desktop.isWindows) return [];
  const problems = [];
  let colours = false;
  let cursors = false;

  if (options.accent) {
    try {
      await backUp(look.ACCENT_VALUES);
      for (const value of look.accentRegistryPlan(theme.accent)) await desktop.regWrite(value);
      colours = true;
    } catch (err) {
      problems.push(`Windows accent colour: ${err.message}`);
    }
  }

  if (options.cursor && options.cursor !== 'off') {
    try {
      const files = writeCursorFiles(options.cursor, theme.accent);
      await backUp(look.CURSOR_VALUES);
      for (const value of look.cursorRegistryPlan(files)) await desktop.regWrite(value);
      cursors = true;
    } catch (err) {
      problems.push(`cursors: ${err.message}`);
    }
  }

  if (colours || cursors) {
    try {
      await desktop.refreshLook({ colours, cursors });
    } catch (err) {
      problems.push(`refreshing Windows: ${err.message}`);
    }
  }
  return problems;
}

// Move the Windows 11 taskbar icons: 'centre', 'left', or 'unchanged'
// (which puts back whatever the user had before DeskForge changed it).
async function setTaskbarAlignment(align) {
  if (!desktop.isWindows) return [];
  if (align === 'unchanged') return restore('taskbar');
  try {
    await backUp(look.TASKBAR_VALUES);
    for (const value of look.taskbarAlignPlan(align)) await desktop.regWrite(value);
    await desktop.refreshLook({ taskbar: true });
    return [];
  } catch (err) {
    return [`taskbar icons: ${err.message}`];
  }
}

// Put back the original accent colour, cursors, taskbar icons, or all.
// part = 'accent', 'cursor', 'taskbar' or 'all'.
async function restore(part = 'all') {
  if (!desktop.isWindows) return [];
  const entries = {
    accent: look.ACCENT_VALUES,
    cursor: look.CURSOR_VALUES,
    taskbar: look.TASKBAR_VALUES,
  }[part] || null;
  const problems = await restoreValues(entries);
  try {
    await desktop.refreshLook({
      colours: part === 'accent' || part === 'all',
      cursors: part === 'cursor' || part === 'all',
      taskbar: part === 'taskbar' || part === 'all',
    });
  } catch (err) {
    problems.push(`refreshing Windows: ${err.message}`);
  }
  return problems;
}

module.exports = { applyForTheme, setTaskbarAlignment, restore, hasBackup };
