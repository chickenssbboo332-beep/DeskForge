// diagnostics.js
// --------------
// Builds a short report to paste into a GitHub issue when something goes
// wrong: versions, screens, which features are on, and DeskForge's recent
// warnings. It is written for sharing, so it leaves out private things:
//   - no city name or coordinates (just "set" or "not set")
//   - your user name and home folder are replaced with <user> and <home>
//   - no dock app paths or links, no theme wallpaper paths
// The report is shown to you before you copy it, so you can check it.

const os = require('os');

// Keep the last 50 warnings and errors DeskForge logged.
const recentLogs = [];
const MAX_LOGS = 50;

function captureConsole() {
  for (const level of ['warn', 'error']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      const text = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ');
      recentLogs.push(`${new Date().toISOString()} ${level.toUpperCase()} ${text}`);
      if (recentLogs.length > MAX_LOGS) recentLogs.shift();
      original(...args);
    };
  }
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Replace the home folder and user name in any text. Works for Windows
// paths in either slash style and is case-insensitive like Windows.
function redact(text, { home = os.homedir(), user = safeUserName() } = {}) {
  let result = String(text);
  const homes = new Set([home, home.replace(/\\/g, '/'), home.replace(/\//g, '\\')]);
  for (const h of homes) {
    if (h && h.length > 2) result = result.replace(new RegExp(escapeRegExp(h), 'gi'), '<home>');
  }
  if (user && user.length > 1) {
    result = result.replace(new RegExp(`\\b${escapeRegExp(user)}\\b`, 'gi'), '<user>');
  }
  // Drive paths that are still left, e.g. D:\Games\My Game\game.exe, become
  // <path>. Folder names may contain spaces; the last part may not.
  result = result.replace(/\b[a-z]:[\\/](?:[^\\/\r\n"'<>|]*[\\/])*[^\s\\/"'<>|]*/gi, '<path>');
  return result;
}

function safeUserName() {
  try {
    return os.userInfo().username;
  } catch {
    return '';
  }
}

// `info` comes from the main process: { appVersion, versions, settings,
// displays, widgets }. Returns the report as plain text.
function buildReport(info) {
  const { settings } = info;
  const lines = [
    '### DeskForge diagnostics',
    '',
    `- DeskForge: ${info.appVersion}`,
    `- Electron: ${info.versions.electron}, Chrome: ${info.versions.chrome}, Node: ${info.versions.node}`,
    `- OS: ${os.type()} ${os.release()} (${os.arch()})`,
    `- CPU: ${os.cpus().length} cores, memory: ${Math.round(os.totalmem() / 1e9)} GB`,
    `- Screens: ${info.displays.map((d) => `${d.width}x${d.height} @${d.scaleFactor}x`).join(', ') || 'unknown'}`,
    `- Theme: ${settings.activeThemeId} (custom themes: ${settings.customThemes.length})`,
    `- Auto day/night switch: ${settings.autoSwitch.enabled ? 'on' : 'off'}; location: ${settings.location ? 'set' : 'not set'}`,
    `- Profile: ${settings.activeProfileId || 'none'} (profiles: ${settings.profiles?.length ?? 0})`,
    `- Widgets on: ${settings.widgets.enabled.join(', ') || 'none'}; locked: ${settings.widgets.locked}; on top: ${settings.widgets.alwaysOnTop}`,
    `- Your own widgets installed: ${info.widgets.filter((w) => w.source === 'user').length}`,
    `- Dock: ${settings.dock.enabled ? `${settings.dock.style}, ${settings.dock.position}, ${settings.dock.iconSize}px, auto-hide ${settings.dock.autoHide}` : 'off'}; items: ${settings.dock.items ? settings.dock.items.length : 'default'}`,
    `- Clock: ${settings.timeFormat}; reduce motion: ${settings.reduceMotion}; launcher shortcut: ${settings.launcherShortcut || 'off'}`,
    '',
    '<details><summary>Recent warnings</summary>',
    '',
    '```',
    ...(recentLogs.length ? recentLogs : ['(none)']),
    '```',
    '</details>',
  ];
  return redact(lines.join('\n'));
}

module.exports = { captureConsole, redact, buildReport, _recentLogs: recentLogs };
