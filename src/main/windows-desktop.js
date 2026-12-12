// windows-desktop.js
// ------------------
// Everything that talks directly to Windows lives in this one file:
//   - changing the wallpaper
//   - switching Windows between light and dark mode
//   - reading (and controlling) the song that is playing right now
//
// Electron can't do these things by itself, so we ask small built-in
// Windows tools (reg.exe and PowerShell) to do them for us.
//
// On macOS and Linux these functions do nothing (or return null), so the
// rest of the app still runs there, which is handy for development.

const { execFile } = require('child_process');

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
// Now playing
// ---------------------------------------------------------------------------

// Windows 10 and 11 have a "media session" API that music apps (Spotify,
// browsers, Media Player, ...) report to. It is a WinRT API, so from
// PowerShell we need a little helper (Await) to wait for its async calls.
const MEDIA_SCRIPT_START = `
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
$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $manager.GetCurrentSession()
`;

const NOW_PLAYING_SCRIPT =
  MEDIA_SCRIPT_START +
  `
if ($session) {
  $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  [pscustomobject]@{
    title  = $props.Title
    artist = $props.Artist
    album  = $props.AlbumTitle
    status = [string]$session.GetPlaybackInfo().PlaybackStatus
    app    = $session.SourceAppUserModelId
  } | ConvertTo-Json -Compress
}
`;

// Returns { title, artist, album, status, app } or null if nothing is playing.
async function getNowPlaying() {
  if (!isWindows) return null;
  const output = await powershell(NOW_PLAYING_SCRIPT);
  return output ? JSON.parse(output) : null;
}

// action is 'toggle', 'next' or 'previous'.
const MEDIA_ACTIONS = {
  toggle: 'TryTogglePlayPauseAsync',
  next: 'TrySkipNextAsync',
  previous: 'TrySkipPreviousAsync',
};

async function mediaControl(action) {
  const method = MEDIA_ACTIONS[action];
  if (!isWindows || !method) return;
  await powershell(
    MEDIA_SCRIPT_START + `if ($session) { Await ($session.${method}()) ([bool]) | Out-Null }`
  );
}

module.exports = { isWindows, setWallpaper, setDarkMode, getNowPlaying, mediaControl };
