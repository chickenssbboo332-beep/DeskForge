// update-manager.js
// -----------------
// Lets DeskForge update itself from inside the app, so nobody has to
// download and run a new DeskForge-Setup.exe by hand.
//
// How it works:
// 1. Every GitHub release has a small file called latest.yml next to the
//    installer. It says which version is newest and where its .exe is.
//    (The Release workflow builds and uploads both.)
// 2. "Check for updates" (Settings > General) reads that file using
//    electron-updater. If the version there is newer than ours, we offer it.
// 3. "Download" fetches the new installer in the background and checks it
//    is the exact file the release lists (a SHA-512 checksum).
// 4. "Restart and update" closes DeskForge, runs the installer quietly and
//    opens the new version. Settings, themes and widgets are kept, because
//    they live in your user folder, not in the app folder.
//
// Updating only works in the installed Windows app. When you run DeskForge
// from the source code (npm start) there is nothing installed to replace,
// so we say "use git pull" instead.

const { app } = require('electron');
const { friendlyUpdateError, plainNotes } = require('./updates');

// How often to look again while DeskForge stays open (it also looks once
// shortly after it starts). Only a tiny file is fetched.
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000; // 6 hours
const FIRST_CHECK_DELAY_MS = 15 * 1000;

// Everything the Settings page needs to draw the Updates panel.
//   status: 'unsupported' | 'idle' | 'checking' | 'up-to-date' | 'available'
//           | 'downloading' | 'downloaded' | 'error'
let state = { status: 'idle', current: app.getVersion() };
let updater = null; // electron-updater's autoUpdater, loaded only when needed
let listeners = [];
let timer = null;

// Why updating can't work here, or null if it can.
function unsupportedReason() {
  if (process.platform !== 'win32') return 'platform';
  if (!app.isPackaged) return 'source';
  // The CI smoke test runs the packaged app; it must not talk to GitHub.
  if (process.env.DESKFORGE_NO_UPDATES) return 'disabled';
  return null;
}

function setState(changes) {
  state = { ...state, ...changes, current: app.getVersion() };
  for (const listener of listeners) listener(state);
}

function getUpdater() {
  if (updater) return updater;
  ({ autoUpdater: updater } = require('electron-updater'));
  // We ask before downloading, so nobody's internet is used by surprise...
  updater.autoDownload = false;
  // ...but once an update is downloaded, quitting DeskForge installs it.
  updater.autoInstallOnAppQuit = true;
  updater.allowPrerelease = false;
  updater.logger = {
    info: () => {},
    warn: (message) => console.warn('[DeskForge] Updates:', message),
    error: (message) => console.warn('[DeskForge] Updates:', message),
    debug: () => {},
  };

  updater.on('checking-for-update', () => setState({ status: 'checking', error: null }));
  updater.on('update-available', (info) =>
    setState({ status: 'available', latest: info.version, notes: plainNotes(info.releaseNotes), percent: 0 })
  );
  updater.on('update-not-available', (info) =>
    setState({ status: 'up-to-date', latest: info.version, checkedAt: Date.now() })
  );
  updater.on('download-progress', (progress) =>
    setState({ status: 'downloading', percent: Math.round(progress.percent || 0) })
  );
  updater.on('update-downloaded', (info) => setState({ status: 'downloaded', latest: info.version, percent: 100 }));
  updater.on('error', (err) => {
    // A failed background check shouldn't shout; only show it if the panel
    // was busy with something the person asked for.
    if (state.quiet && state.status === 'checking') return setState({ status: 'idle', quiet: false });
    setState({ status: 'error', error: friendlyUpdateError(err) });
  });
  return updater;
}

// Look for a newer version. `quiet` is for the automatic check: if it
// fails (no internet, say), the panel simply stays as it was.
async function check({ quiet = false } = {}) {
  const reason = unsupportedReason();
  if (reason) {
    setState({ status: 'unsupported', reason });
    return state;
  }
  // Don't start again while busy, or throw away a finished download.
  if (['checking', 'downloading', 'downloaded'].includes(state.status)) return state;
  setState({ status: 'checking', error: null, quiet });
  try {
    await getUpdater().checkForUpdates();
  } catch (err) {
    if (quiet) setState({ status: 'idle', quiet: false });
    else setState({ status: 'error', error: friendlyUpdateError(err) });
  }
  setState({ quiet: false });
  return state;
}

async function download() {
  if (unsupportedReason() || state.status !== 'available') return state;
  setState({ status: 'downloading', percent: 0, error: null });
  try {
    await getUpdater().downloadUpdate();
  } catch (err) {
    setState({ status: 'error', error: friendlyUpdateError(err) });
  }
  return state;
}

// Close DeskForge, install the new version quietly and open it again.
function install() {
  if (state.status !== 'downloaded') return false;
  // isSilent = true: no installer pages (it keeps the folder you chose
  // before). isForceRunAfter = true: open DeskForge again afterwards.
  getUpdater().quitAndInstall(true, true);
  return true;
}

function getState() {
  // Running from source, or not on Windows: say so straight away.
  const reason = unsupportedReason();
  if (state.status === 'idle' && reason) state = { ...state, status: 'unsupported', reason };
  return state;
}

function onChange(listener) {
  listeners.push(listener);
}

// Check quietly soon after start, then every few hours.
function startAutoCheck() {
  if (unsupportedReason() || timer) return;
  setTimeout(() => check({ quiet: true }), FIRST_CHECK_DELAY_MS);
  timer = setInterval(() => check({ quiet: true }), CHECK_EVERY_MS);
  timer.unref?.();
}

module.exports = { check, download, install, getState, onChange, startAutoCheck };
