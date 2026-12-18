// music-manager.js
// ----------------
// The Music player window: YouTube Music, YouTube and Spotify in one place.
//
// The window has two parts:
//   - DeskForge's own page on top (src/renderer/music): the source tabs,
//     the play/pause buttons, and the whole Spotify panel.
//   - Below it, for YouTube Music and YouTube, a "view" showing the real
//     website (music-sites.js explains why and what it may open). That
//     view lives in its own browser "session" called persist:deskforge-music,
//     so if you sign in to YouTube there you stay signed in, and none of it
//     mixes with the rest of DeskForge.
//
// Closing the window while music plays only hides it (like Spotify does),
// so the music keeps going. "Stop music" in the tray menu really closes it.
// You can turn that off in the window ("Keep playing when I close this").
//
// Spotify: spotify.js does the talking to Spotify. Spotify's songs are
// protected (DRM) and plain Electron can't play them, so the music itself
// plays in your Spotify app and DeskForge is the remote control.

const fs = require('fs');
const path = require('path');
const { BrowserWindow, WebContentsView, session, shell, safeStorage, app } = require('electron');

const sites = require('./music-sites');
const { createSpotifyClient, isSpotifyUri } = require('./spotify');

const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
const PAGE = path.join(__dirname, '..', 'renderer', 'music', 'index.html');
const PARTITION = 'persist:deskforge-music';
// Height of DeskForge's own bar at the top of the window, in CSS pixels.
// Must match --bar-height in music.css.
const BAR_HEIGHT = 64;

let musicWindow = null;
let view = null;
let viewSource = null; // 'youtube-music' or 'youtube' once a site was opened
let current = 'youtube-music'; // the tab showing now
let reallyClosing = false;
let loadFailed = false; // the site couldn't load: show DeskForge's message instead
let sessionReady = false;
let pollTimer = null;
let deps = { changed: () => {}, accent: () => null };

// ---------------------------------------------------------------------------
// Saved choices (music.json in DeskForge's settings folder)
// ---------------------------------------------------------------------------
// { keepPlaying, lastSource, spotify: { clientId, refreshToken } }
// The Spotify key is encrypted with Windows' own protection (safeStorage)
// when available, so only your Windows account can read it.

const musicFile = () => path.join(app.getPath('userData'), 'music.json');

function readFile() {
  try {
    const data = JSON.parse(fs.readFileSync(musicFile(), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function writeFile(data) {
  try {
    fs.mkdirSync(path.dirname(musicFile()), { recursive: true });
    fs.writeFileSync(musicFile(), JSON.stringify(data, null, 2));
  } catch (err) {
    console.warn('[DeskForge] Music: could not save music.json:', err.message);
  }
}

function prefs() {
  const data = readFile();
  return {
    keepPlaying: data.keepPlaying !== false,
    lastSource: ['youtube-music', 'youtube', 'spotify'].includes(data.lastSource) ? data.lastSource : 'youtube-music',
  };
}

function setPrefs(changes) {
  const data = readFile();
  if (typeof changes.keepPlaying === 'boolean') data.keepPlaying = changes.keepPlaying;
  if (['youtube-music', 'youtube', 'spotify'].includes(changes.lastSource)) data.lastSource = changes.lastSource;
  writeFile(data);
  return prefs();
}

const canEncrypt = () => {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
};

function loadSpotify() {
  const saved = readFile().spotify || {};
  let refreshToken = null;
  try {
    if (saved.refreshTokenEncrypted && canEncrypt()) {
      refreshToken = safeStorage.decryptString(Buffer.from(saved.refreshTokenEncrypted, 'base64'));
    } else if (saved.refreshToken) {
      refreshToken = saved.refreshToken;
    }
  } catch {
    refreshToken = null; // e.g. the file was copied from another PC
  }
  return { clientId: typeof saved.clientId === 'string' ? saved.clientId : '', refreshToken };
}

function saveSpotify({ clientId, refreshToken }) {
  const data = readFile();
  const spotify = { clientId: clientId || '' };
  if (refreshToken) {
    if (canEncrypt()) spotify.refreshTokenEncrypted = safeStorage.encryptString(refreshToken).toString('base64');
    else spotify.refreshToken = refreshToken; // Linux without a keyring
  }
  data.spotify = spotify;
  writeFile(data);
}

const spotify = createSpotifyClient({
  fetch: (...args) => fetch(...args),
  load: loadSpotify,
  save: saveSpotify,
  openExternal: (url) => shell.openExternal(url),
});

// ---------------------------------------------------------------------------
// The YouTube view
// ---------------------------------------------------------------------------

function setUpSession() {
  if (sessionReady) return;
  sessionReady = true;
  const music = session.fromPartition(PARTITION);
  music.setUserAgent(sites.chromeUserAgent(music.getUserAgent()));
  // Full screen for videos is fine. No camera, microphone, location,
  // notifications, ... (YouTube doesn't need them to play music).
  music.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'fullscreen'));
  music.setPermissionCheckHandler((_contents, permission) => permission === 'fullscreen');
  // No downloads from the music view.
  music.on('will-download', (event) => event.preventDefault());
}

// Does this page belong to the music view? main.js asks, so its "pages may
// not navigate" rule leaves the music view alone (it checks its own rule).
function ownsContents(contents) {
  return Boolean(view && !view.webContents.isDestroyed() && view.webContents === contents);
}

function createView() {
  setUpSession();
  view = new WebContentsView({
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // The website gets no DeskForge API: no preload script here.
    },
  });
  view.setBackgroundColor('#0f0f0f');
  const contents = view.webContents;
  contents.setUserAgent(sites.chromeUserAgent(contents.getUserAgent()));

  // Only YouTube (and Google sign-in) inside the view. Anything else opens
  // in your normal browser.
  const guard = (event, url) => {
    if (!sites.isAllowedMusicUrl(url)) {
      event.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.setWindowOpenHandler(({ url }) => {
    if (sites.isAllowedMusicUrl(url)) contents.loadURL(url);
    else if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('did-navigate', sendState);
  contents.on('did-navigate-in-page', sendState);
  contents.on('page-title-updated', sendState);
  contents.on('media-started-playing', sendState);
  contents.on('media-paused', sendState);
  contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    // -3 means "cancelled" (we blocked it on purpose); that isn't a problem.
    if (isMainFrame && code !== -3) {
      loadFailed = true;
      layout();
      send('music:load-failed', { description, url });
    }
  });
  contents.on('did-start-loading', () => {
    if (loadFailed) {
      loadFailed = false;
      layout();
    }
  });
  contents.on('render-process-gone', () => send('music:load-failed', { description: 'The page stopped working', url: '' }));

  musicWindow.contentView.addChildView(view);
  layout();
}

// Put the view under DeskForge's bar, filling the rest of the window.
function layout() {
  if (!musicWindow || !view) return;
  const [width, height] = musicWindow.getContentSize();
  const showView = current !== 'spotify' && !loadFailed;
  view.setVisible(showView);
  view.setBounds({ x: 0, y: BAR_HEIGHT, width, height: Math.max(0, height - BAR_HEIGHT) });
}

function showSource(source) {
  if (!['youtube-music', 'youtube', 'spotify'].includes(source)) return state();
  current = source;
  setPrefs({ lastSource: source });
  if (source !== 'spotify') {
    if (!view) createView();
    // Switching between YouTube Music and YouTube loads the other site in
    // the same view (one player at a time, so two songs never overlap).
    if (viewSource !== source || loadFailed) {
      viewSource = source;
      loadFailed = false;
      view.webContents.loadURL(sites.SOURCES[source].home).catch(() => {});
    }
  }
  layout();
  sendState();
  return state();
}

async function readPlaying() {
  if (!view || view.webContents.isDestroyed()) return null;
  try {
    return sites.cleanPlaying(await view.webContents.executeJavaScript(sites.READ_PLAYING_SCRIPT, false));
  } catch {
    return null;
  }
}

function state() {
  const contents = view && !view.webContents.isDestroyed() ? view.webContents : null;
  return {
    source: current,
    viewSource,
    canGoBack: Boolean(contents && contents.navigationHistory.canGoBack()),
    canGoForward: Boolean(contents && contents.navigationHistory.canGoForward()),
    audible: Boolean(contents && contents.isCurrentlyAudible()),
    loading: Boolean(contents && contents.isLoading()),
    prefs: prefs(),
  };
}

function send(channel, payload) {
  if (musicWindow && !musicWindow.isDestroyed()) musicWindow.webContents.send(channel, payload);
}

function sendState() {
  send('music:state', state());
  deps.changed();
}

// While the window is open, tell the bar what YouTube is playing.
function startPolling() {
  stopPolling();
  pollTimer = setInterval(async () => {
    if (!musicWindow || musicWindow.isDestroyed() || !musicWindow.isVisible()) return;
    const playing = await readPlaying();
    send('music:playing', playing);
  }, 1500);
}

function stopPolling() {
  clearInterval(pollTimer);
  pollTimer = null;
}

async function youtubeControl(action) {
  if (!view || !sites.CONTROL_SCRIPTS[action]) return false;
  try {
    return Boolean(await view.webContents.executeJavaScript(sites.CONTROL_SCRIPTS[action], true));
  } catch {
    return false;
  }
}

function navigate(action) {
  if (!view) return state();
  const contents = view.webContents;
  if (action === 'back' && contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
  else if (action === 'forward' && contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
  else if (action === 'reload') contents.reload();
  else if (action === 'home' && viewSource) contents.loadURL(sites.SOURCES[viewSource].home).catch(() => {});
  return state();
}

// ---------------------------------------------------------------------------
// The window
// ---------------------------------------------------------------------------

function open(source) {
  if (musicWindow && !musicWindow.isDestroyed()) {
    if (musicWindow.isMinimized()) musicWindow.restore();
    musicWindow.show();
    musicWindow.focus();
    if (source) showSource(source);
    return;
  }
  reallyClosing = false;
  musicWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 560,
    minHeight: 420,
    title: 'DeskForge Music',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    backgroundColor: '#111114',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  musicWindow.removeMenu();
  musicWindow.loadFile(PAGE);
  musicWindow.once('ready-to-show', () => musicWindow.show());
  musicWindow.on('resize', layout);

  // Close while music plays: just hide, so it keeps playing.
  musicWindow.on('close', (event) => {
    if (reallyClosing) return;
    if (prefs().keepPlaying && view && !view.webContents.isDestroyed() && view.webContents.isCurrentlyAudible()) {
      event.preventDefault();
      musicWindow.hide();
      deps.changed();
    }
  });
  musicWindow.on('closed', () => {
    stopPolling();
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
    musicWindow = null;
    view = null;
    viewSource = null;
    loadFailed = false;
    deps.changed();
  });

  startPolling();
  showSource(source || prefs().lastSource);
}

// Close for real, stopping any music (tray: "Stop music").
function stop() {
  reallyClosing = true;
  if (musicWindow && !musicWindow.isDestroyed()) musicWindow.close();
}

function isOpen() {
  return Boolean(musicWindow && !musicWindow.isDestroyed());
}

function isPlayingHidden() {
  return Boolean(isOpen() && !musicWindow.isVisible() && view && view.webContents.isCurrentlyAudible());
}

function getWindow() {
  return musicWindow;
}

// ---------------------------------------------------------------------------
// What the Music window may ask for (main.js wires these to IPC)
// ---------------------------------------------------------------------------

// Every Spotify call answers { ok: true, ... } or { ok: false, error },
// so the page can show the sentence instead of a red error in the console.
const wrap = (fn) => async (...args) => {
  try {
    return { ok: true, value: await fn(...args) };
  } catch (err) {
    return { ok: false, error: err.message, reason: err.reason || null };
  }
};

const api = {
  getState: () => state(),
  showSource: (source) => showSource(source),
  navigate: (action) => navigate(action),
  youtubeControl: (action) => youtubeControl(action),
  setPrefs: (changes) => {
    const result = setPrefs(changes && typeof changes === 'object' ? changes : {});
    sendState();
    return result;
  },
  spotifyStatus: () => spotify.status(),
  spotifyConnect: wrap((clientId) => spotify.connect(clientId)),
  spotifyCancel: () => spotify.cancelConnect(),
  spotifyDisconnect: () => spotify.disconnect(),
  spotifyProfile: wrap(() => spotify.getProfileName()),
  spotifySearch: wrap((query) => spotify.search(query)),
  spotifyPlaylists: wrap(() => spotify.playlists()),
  spotifyDevices: wrap(() => spotify.devices()),
  spotifyPlayer: wrap(() => spotify.player()),
  spotifyPlay: wrap((uri, deviceId) => spotify.play(uri || null, deviceId ? String(deviceId) : undefined)),
  spotifyControl: wrap((action, value) => {
    if (!Object.prototype.hasOwnProperty.call(spotify.control, action)) throw new Error('Unknown Spotify button.');
    return spotify.control[action](value);
  }),
  // Without an account: open the Spotify app itself (or a search in it).
  openSpotifyApp: (query) => {
    const q = String(query || '').trim().slice(0, 200);
    return shell.openExternal(q ? `spotify:search:${encodeURIComponent(q)}` : 'spotify:');
  },
  openInSpotifyApp: (uri) => {
    if (isSpotifyUri(uri)) return shell.openExternal(uri);
  },
  openDeveloperDashboard: () => shell.openExternal('https://developer.spotify.com/dashboard'),
};

function init(dependencies) {
  deps = { ...deps, ...dependencies };
  // Quitting DeskForge must close the window for real (not just hide it).
  app.on('before-quit', () => {
    reallyClosing = true;
  });
}

module.exports = { init, open, stop, isOpen, isPlayingHidden, getWindow, ownsContents, api, BAR_HEIGHT };
