// window-helper.js
// ----------------
// Lets DeskForge see and move other apps' windows (for snap zones, focus
// dimming and scenes), press Windows shortcuts (for hot corners) and restyle
// the taskbar.
//
// How it works: we keep ONE PowerShell running (see helper-process.js). When
// it starts we send it the C# code in native/window-helper.cs, which it
// compiles once. After that every question is a single short line, and the
// answer comes back as one line of JSON, usually in a few milliseconds.
//
// Positions coming back are real screen pixels. Electron works in "DIPs"
// (pixels divided by the Windows scale, e.g. 150%), so callers convert with
// toDip()/toScreen() below.
//
// On macOS and Linux every function quietly does nothing, so the rest of
// DeskForge still runs there.

const fs = require('fs');
const path = require('path');
const { screen } = require('electron');
const { createHelper } = require('./helper-process');

const isWindows = process.platform === 'win32';
const END_OF_CODE = '__DESKFORGE_CODE_END__';

// PowerShell reads the C# code until the end marker, compiles it, then
// answers one command per line.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$code = New-Object System.Text.StringBuilder
while (($line = [Console]::In.ReadLine()) -ne '${END_OF_CODE}') {
  if ($null -eq $line) { exit }
  [void]$code.AppendLine($line)
}
Add-Type -TypeDefinition $code.ToString() -Language CSharp
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try { $answer = [DeskForgeWindows]::Run($line) }
  catch { $answer = [DeskForgeWindows]::Error($_.Exception.Message) }
  [Console]::Out.WriteLine($answer)
  [Console]::Out.Flush()
}
`;

let helper = null;
function getHelper() {
  if (!helper) {
    const code = fs.readFileSync(path.join(__dirname, 'native', 'window-helper.cs'), 'utf8');
    helper = createHelper({
      command: 'powershell.exe',
      args: [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        Buffer.from(SCRIPT, 'utf16le').toString('base64'),
      ],
      preamble: `${code}\n${END_OF_CODE}\n`,
      // The first answer waits for PowerShell to start and compile the code.
      timeoutMs: 20000,
      // Stop after a quiet half minute; features that watch windows keep it busy.
      idleMs: 30000,
    });
  }
  return helper;
}

const ask = (line) => (isWindows ? getHelper().request(line) : Promise.resolve(null));

// { cursor:{x,y}, mouseDown, shift, moving, active: window | null }
// `moving` is true while the active window is being dragged or resized.
function getState() {
  return ask('state');
}

// Every normal app window: [{ id, pid, exe, title, className, bounds, maximized, minimized }]
async function listWindows() {
  return (await ask('list')) || [];
}

// Put a window's visible frame at `rect` (screen pixels).
function moveWindow(id, rect) {
  if (!/^-?\d+$/.test(String(id))) return Promise.reject(new Error('Not a window id'));
  const r = [rect.x, rect.y, rect.width, rect.height].map((n) => Math.round(n));
  if (r.some((n) => !Number.isFinite(n))) return Promise.reject(new Error('Not a rectangle'));
  return ask(`move ${id} ${r.join(' ')}`);
}

// mode: 0 normal, 2 coloured glass, 3 blur, 4 acrylic. abgr: a 32-bit number.
function setTaskbarAccent(mode, abgr) {
  return ask(`taskbar ${Number(mode) | 0} ${Number(abgr) >>> 0}`);
}

// Tuck one of DeskForge's own windows behind the desktop icons (for live
// wallpapers). Answers 'workerw' or 'progman' (where it went) or 'none'.
function attachToDesktop(browserWindow) {
  const handle = browserWindow.getNativeWindowHandle();
  const id = handle.length >= 8 ? handle.readBigUInt64LE(0) : BigInt(handle.readUInt32LE(0));
  return ask(`wallpaper ${id}`);
}

// Press a Windows shortcut: show-desktop, task-view, start, quick-settings,
// notifications, search or lock.
const SHORTCUTS = ['show-desktop', 'task-view', 'start', 'quick-settings', 'notifications', 'search', 'lock'];
function pressShortcut(name) {
  if (!SHORTCUTS.includes(name)) return Promise.reject(new Error('Unknown shortcut'));
  return ask(`keys ${name}`);
}

// Screen pixels <-> Electron DIPs. Electron only offers these on Windows;
// elsewhere the two are the same.
function toDip(rect) {
  return isWindows ? screen.screenToDipRect(null, rect) : rect;
}
function toScreen(rect) {
  return isWindows ? screen.dipToScreenRect(null, rect) : rect;
}
function pointToDip(point) {
  return isWindows ? screen.screenToDipPoint(point) : point;
}

function stop() {
  if (helper) helper.stop();
}

module.exports = {
  isWindows,
  SHORTCUTS,
  getState,
  listWindows,
  moveWindow,
  setTaskbarAccent,
  attachToDesktop,
  pressShortcut,
  toDip,
  toScreen,
  pointToDip,
  stop,
};
