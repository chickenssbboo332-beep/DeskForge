// windows-desktop.js
// ------------------
// Everything that talks directly to Windows lives in this one file:
//   - changing the wallpaper
//   - switching Windows between light and dark mode
//   - reading (and controlling) the song that is playing right now
//   - reading and writing the registry values behind the accent colour and
//     cursors (system-look.js decides what to write)
//
// Electron can't do these things by itself, so we ask small built-in
// Windows tools (reg.exe and PowerShell) to do them for us.
//
// On macOS and Linux these functions do nothing (or return null), so the
// rest of the app still runs there, which is handy for development.

const { execFile } = require('child_process');
const { createHelper } = require('./helper-process');
const { parseRegQuery } = require('./windows-look');

const isWindows = process.platform === 'win32';

// Run a command and give back its output as a Promise.
// `env` lets us pass values (like a file path) in safely, without building
// a command string by hand. That avoids "command injection" bugs.
function run(command, args, env = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { env: { ...process.env, ...env }, windowsHide: true, timeout: 15000 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(stderr || error.message));
        else resolve(stdout.trim());
      }
    );
  });
}

function powershell(script, env) {
  return run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    env
  );
}

// ---------------------------------------------------------------------------
// Wallpaper
// ---------------------------------------------------------------------------

// This PowerShell snippet calls the Windows function SystemParametersInfo,
// which is the official way to change the wallpaper. The image path comes in
// through the DF_WALLPAPER environment variable.
const WALLPAPER_SCRIPT = `
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public class DeskForgeWallpaper {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int SystemParametersInfo(int action, int param, string value, int flags);
}
"@
# 20 = SPI_SETDESKWALLPAPER, 3 = save the change and tell other apps about it
[DeskForgeWallpaper]::SystemParametersInfo(20, 0, $env:DF_WALLPAPER, 3) | Out-Null
`;

async function setWallpaper(imagePath) {
  if (!isWindows) {
    console.log(`[DeskForge] (not Windows) would set wallpaper to: ${imagePath}`);
    return;
  }
  await powershell(WALLPAPER_SCRIPT, { DF_WALLPAPER: imagePath });
}

// After a live wallpaper closes, Windows can keep showing its last frame.
// Setting the same wallpaper again makes Windows paint the desktop afresh.
const REPAINT_SCRIPT = `
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
using System.Text;
public class DeskForgeRepaint {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int SystemParametersInfo(int action, int param, StringBuilder value, int flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int SystemParametersInfo(int action, int param, string value, int flags);
}
"@
$current = New-Object System.Text.StringBuilder 520
# 115 = SPI_GETDESKWALLPAPER, 20 = SPI_SETDESKWALLPAPER
[DeskForgeRepaint]::SystemParametersInfo(115, 520, $current, 0) | Out-Null
[DeskForgeRepaint]::SystemParametersInfo(20, 0, $current.ToString(), 0) | Out-Null
`;

async function repaintWallpaper() {
  if (!isWindows) return;
  await powershell(REPAINT_SCRIPT);
}

// ---------------------------------------------------------------------------
// Light / dark mode
// ---------------------------------------------------------------------------

// Windows stores its light/dark choice in two registry values:
//   AppsUseLightTheme   -> app windows (File Explorer, Settings, ...)
//   SystemUsesLightTheme -> taskbar and Start menu
// 1 means light, 0 means dark.
const PERSONALIZE_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';

async function setDarkMode(dark) {
  if (!isWindows) {
    console.log(`[DeskForge] (not Windows) would set dark mode: ${dark}`);
    return;
  }
  const value = dark ? '0' : '1';
  for (const name of ['AppsUseLightTheme', 'SystemUsesLightTheme']) {
    await run('reg.exe', ['add', PERSONALIZE_KEY, '/v', name, '/t', 'REG_DWORD', '/d', value, '/f']);
  }
}

// ---------------------------------------------------------------------------
// Registry helpers (used for the accent colour and cursors)
// ---------------------------------------------------------------------------

// Read every value under a registry key: { name: { type, data } }.
// A key that doesn't exist yet gives {}.
async function regQuery(key) {
  if (!isWindows) return {};
  try {
    return parseRegQuery(await run('reg.exe', ['query', key]));
  } catch {
    return {};
  }
}

// Write one value. name '' means the key's unnamed "(Default)" value.
async function regWrite({ key, name, type, data }) {
  if (!isWindows) return;
  const target = name ? ['/v', name] : ['/ve'];
  await run('reg.exe', ['add', key, ...target, '/t', type, '/d', String(data), '/f']);
}

async function regDelete({ key, name }) {
  if (!isWindows) return;
  const target = name ? ['/v', name] : ['/ve'];
  try {
    await run('reg.exe', ['delete', key, ...target, '/f']);
  } catch {
    // Already gone: that's what we wanted.
  }
}

// After changing those values, tell Windows to look at them again:
//   - "ImmersiveColorSet" makes the taskbar, Start and title bars pick up
//     the new accent colour
//   - SPI_SETCURSORS (87) reloads the cursors from the registry
const REFRESH_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class DeskForgeLook {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int SystemParametersInfo(int action, int param, string value, int flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, int msg, IntPtr wParam, string lParam, int flags, int timeout, out IntPtr result);
}
"@
$result = [IntPtr]::Zero
if ($env:DF_COLOURS -eq '1') {
  # 0xFFFF = every window, 0x1A = WM_SETTINGCHANGE, 2 = don't wait for hung apps
  [DeskForgeLook]::SendMessageTimeout([IntPtr]0xFFFF, 0x1A, [IntPtr]::Zero, 'ImmersiveColorSet', 2, 3000, [ref]$result) | Out-Null
}
if ($env:DF_CURSORS -eq '1') {
  [DeskForgeLook]::SystemParametersInfo(87, 0, $null, 3) | Out-Null
}
if ($env:DF_TASKBAR -eq '1') {
  # The same message the Taskbar settings page sends after a change.
  [DeskForgeLook]::SendMessageTimeout([IntPtr]0xFFFF, 0x1A, [IntPtr]::Zero, 'TraySettings', 2, 3000, [ref]$result) | Out-Null
}
`;

async function refreshLook({ colours, cursors, taskbar }) {
  if (!isWindows) return;
  await powershell(REFRESH_SCRIPT, {
    DF_COLOURS: colours ? '1' : '0',
    DF_CURSORS: cursors ? '1' : '0',
    DF_TASKBAR: taskbar ? '1' : '0',
  });
}

// ---------------------------------------------------------------------------
// Now playing
// ---------------------------------------------------------------------------

// Windows 10 and 11 have a "media session" API that music apps (Spotify,
// browsers, Media Player, ...) report to. It's a WinRT API, so from
// PowerShell we need a little helper (Await) to wait for its async calls.
//
// Starting PowerShell takes a moment and some CPU, so instead of starting
// it every few seconds we keep ONE PowerShell running while a widget needs
// it (see helper-process.js). It reads a command per line ("get", "toggle",
// "next", "previous") and answers each with one line of JSON. After a
// minute with no questions it is stopped.
const MEDIA_HELPER_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]
function Await($task, $resultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($task))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

function Reply($value) {
  [Console]::Out.WriteLine((@{ ok = $true; value = $value } | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    # Ask for the current session every time: the user may have switched apps.
    $session = $manager.GetCurrentSession()
    switch ($line.Trim()) {
      'get' {
        if (-not $session) { Reply $null; break }
        $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        Reply ([ordered]@{
          title  = $props.Title
          artist = $props.Artist
          album  = $props.AlbumTitle
          status = [string]$session.GetPlaybackInfo().PlaybackStatus
          app    = $session.SourceAppUserModelId
        })
      }
      'toggle'   { if ($session) { Await ($session.TryTogglePlayPauseAsync()) ([bool]) | Out-Null }; Reply $null }
      'next'     { if ($session) { Await ($session.TrySkipNextAsync()) ([bool]) | Out-Null }; Reply $null }
      'previous' { if ($session) { Await ($session.TrySkipPreviousAsync()) ([bool]) | Out-Null }; Reply $null }
      default    { [Console]::Out.WriteLine('{"ok":false,"error":"unknown command"}'); [Console]::Out.Flush() }
    }
  } catch {
    [Console]::Out.WriteLine((@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
}
`;

// PowerShell's -EncodedCommand takes the script as Base64 of UTF-16LE text,
// which avoids every quoting problem and needs no script file on disk.
const mediaHelper = createHelper({
  command: 'powershell.exe',
  args: [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(MEDIA_HELPER_SCRIPT, 'utf16le').toString('base64'),
  ],
  // The first answer includes PowerShell starting up, so allow a while.
  timeoutMs: 15000,
  idleMs: 60000,
});

// Returns { title, artist, album, status, app } or null if nothing is playing.
async function getNowPlaying() {
  if (!isWindows) return null;
  return mediaHelper.request('get');
}

// action is 'toggle', 'next' or 'previous'.
async function mediaControl(action) {
  if (!isWindows || !['toggle', 'next', 'previous'].includes(action)) return;
  await mediaHelper.request(action);
}

// Stop the helper (called when DeskForge quits).
function stopHelpers() {
  mediaHelper.stop();
}

module.exports = {
  isWindows,
  setWallpaper,
  repaintWallpaper,
  setDarkMode,
  regQuery,
  regWrite,
  regDelete,
  refreshLook,
  getNowPlaying,
  mediaControl,
  stopHelpers,
};
