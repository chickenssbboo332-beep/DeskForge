// spotify.js
// ----------
// Talks to Spotify for the Music player, using Spotify's official Web API.
//
// How it works, in plain words:
//   1. You make a free "app" on developer.spotify.com and paste its Client ID
//      into DeskForge. (Spotify asks every program that uses its API to do
//      this. DeskForge can't ship one shared ID: since 2026 Spotify only
//      lets each ID be used by five people.)
//   2. "Connect" opens Spotify's own sign-in page in your normal browser.
//      You sign in there and press "Agree". DeskForge never sees your
//      password.
//   3. Spotify sends the browser back to a tiny web server that DeskForge
//      runs on your own PC for a moment (http://127.0.0.1:43821/callback),
//      with a one-time code. DeskForge swaps that code for a "token": a
//      key that lets it see your playlists and tell Spotify what to play.
//   4. Music plays in your Spotify app (on this PC, your phone, a speaker,
//      ...). DeskForge is the remote control. Spotify only allows this
//      for Premium accounts.
//
// This uses "PKCE", the sign-in method Spotify recommends for desktop apps:
// no secret password is stored inside DeskForge.
//
// Everything that touches the network or disk is passed in (`deps`), so the
// tests can run this file without Spotify or Electron.

const crypto = require('crypto');
const http = require('http');

const REDIRECT_PORT = 43821;
const REDIRECT_URI = `http://127.0.0.1:${REDIRECT_PORT}/callback`;
const ACCOUNTS = 'https://accounts.spotify.com';
const API = 'https://api.spotify.com/v1';
// What DeskForge asks permission for: see and control playback, and read
// your playlists. Nothing that changes your library or account.
const SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-read-private',
  'playlist-read-collaborative',
];
// How long to wait for you to finish signing in, in the browser.
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

// ---------------------------------------------------------------------------
// Small pure helpers (tested in test/music.test.js)
// ---------------------------------------------------------------------------

// A Spotify Client ID is 32 letters and digits.
function isValidClientId(id) {
  return /^[0-9a-zA-Z]{32}$/.test(String(id || '').trim());
}

const base64url = (buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// PKCE: a random "verifier" kept secret on this PC, and its SHA-256
// "challenge" that goes to Spotify. Only someone holding the verifier can
// turn the sign-in code into a token.
function makePkce() {
  const verifier = base64url(crypto.randomBytes(64));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function buildAuthUrl({ clientId, challenge, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SCOPES.join(' '),
    state,
  });
  return `${ACCOUNTS}/authorize?${params}`;
}

// Pick a picture that's at least `size` pixels wide (or the biggest one).
function pickImage(images, size = 64) {
  if (!Array.isArray(images) || !images.length) return null;
  const sorted = images.filter((i) => i && i.url).sort((a, b) => (a.width || 0) - (b.width || 0));
  const good = sorted.find((i) => (i.width || 0) >= size) || sorted[sorted.length - 1];
  return good ? good.url : null;
}

function simplifyTrack(track) {
  if (!track || !track.uri) return null;
  return {
    kind: 'track',
    uri: track.uri,
    name: track.name || '',
    detail: (track.artists || []).map((a) => a.name).join(', '),
    image: pickImage(track.album && track.album.images),
    durationMs: track.duration_ms || 0,
  };
}

function simplifyPlaylist(playlist) {
  if (!playlist || !playlist.uri) return null;
  const owner = playlist.owner && (playlist.owner.display_name || playlist.owner.id);
  return {
    kind: 'playlist',
    uri: playlist.uri,
    name: playlist.name || '',
    detail: owner ? `Playlist · ${owner}` : 'Playlist',
    image: pickImage(playlist.images, 120),
  };
}

function simplifyPlayer(state) {
  if (!state || !state.item) return { active: Boolean(state && state.device), playing: false, track: null, device: state && state.device ? state.device.name : null };
  return {
    active: true,
    playing: Boolean(state.is_playing),
    progressMs: state.progress_ms || 0,
    track: simplifyTrack(state.item) || {
      // Podcasts come back as "episodes" with a slightly different shape.
      uri: state.item.uri,
      name: state.item.name || '',
      detail: state.item.show ? state.item.show.name : '',
      image: pickImage(state.item.images),
      durationMs: state.item.duration_ms || 0,
    },
    device: state.device ? state.device.name : null,
    shuffle: Boolean(state.shuffle_state),
  };
}

function simplifyDevice(device) {
  return { id: device.id, name: device.name, type: device.type, active: Boolean(device.is_active) };
}

// Turn a Spotify error into a sentence a person can act on.
function friendlyError(status, body) {
  const reason = body && body.error && (body.error.reason || body.error.message);
  if (status === 401) return 'Spotify signed DeskForge out. Press Connect again.';
  if (status === 403)
    return (
      'Spotify said no. Playing music from other apps needs Spotify Premium, and the Spotify account must be the one ' +
      'that made the developer app (or be added under User Management on developer.spotify.com).'
    );
  if (status === 404 || reason === 'NO_ACTIVE_DEVICE')
    return 'No Spotify app is open. Open Spotify on this PC or your phone, then try again.';
  if (status === 429) return 'Spotify says DeskForge asked too often. Wait a minute and try again.';
  if (status >= 500) return 'Spotify is having trouble right now. Try again in a minute.';
  return reason ? `Spotify: ${reason}` : `Spotify answered with error ${status}.`;
}

// Is this a Spotify address DeskForge may play? ("spotify:track:...",
// "spotify:playlist:..." and so on.)
function isSpotifyUri(uri) {
  return /^spotify:(track|album|playlist|artist|episode|show):[0-9A-Za-z]{10,40}$/.test(String(uri || ''));
}

// ---------------------------------------------------------------------------
// The client: sign-in, tokens and API calls
// ---------------------------------------------------------------------------

// deps:
//   fetch(url, options)   the network (global fetch in the app)
//   load() -> saved       { clientId, refreshToken } or {}
//   save(saved)           remember { clientId, refreshToken }
//   openExternal(url)     open a web page in the normal browser
//   port                  (tests only) a different port for the sign-in server
function createSpotifyClient(deps) {
  const fetchFn = deps.fetch;
  const port = deps.port || REDIRECT_PORT;
  let accessToken = null;
  let accessExpires = 0;
  let loginServer = null;
  let cancelLogin = null; // stops the sign-in that's waiting, if any
  let profileName = null;

  const saved = () => deps.load() || {};

  function status() {
    const { clientId, refreshToken } = saved();
    return {
      clientId: clientId || '',
      connected: Boolean(clientId && refreshToken),
      name: profileName,
      signingIn: Boolean(loginServer),
      redirectUri: REDIRECT_URI,
    };
  }

  async function tokenRequest(params) {
    const response = await fetchFn(`${ACCOUNTS}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(body.error_description || body.error || `Spotify sign-in failed (${response.status}).`);
      err.status = response.status;
      err.code = body.error;
      throw err;
    }
    return body;
  }

  function keepTokens(body) {
    accessToken = body.access_token;
    // Renew a minute early, so a request never uses a token that just ran out.
    accessExpires = Date.now() + ((body.expires_in || 3600) - 60) * 1000;
    // Spotify sometimes sends a new refresh token. Keep the newest one.
    if (body.refresh_token) deps.save({ ...saved(), refreshToken: body.refresh_token });
  }

  async function getAccessToken() {
    if (accessToken && Date.now() < accessExpires) return accessToken;
    const { clientId, refreshToken } = saved();
    if (!clientId || !refreshToken) throw new Error('Spotify is not connected yet.');
    try {
      keepTokens(await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId }));
    } catch (err) {
      // "invalid_grant": the key was taken back (you removed access, or
      // changed the app). Forget it so the window shows Connect again.
      if (err.code === 'invalid_grant') deps.save({ clientId });
      throw err;
    }
    return accessToken;
  }

  // Call the Web API. Returns the answer (or null when there is none).
  async function api(method, path, body) {
    const token = await getAccessToken();
    const response = await fetchFn(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 204 || response.status === 202) return null;
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      if (response.status === 401) accessToken = null;
      const err = new Error(friendlyError(response.status, data));
      err.status = response.status;
      err.reason = data && data.error && data.error.reason;
      throw err;
    }
    return data;
  }

  // ---- Sign-in ----

  function stopLoginServer() {
    if (loginServer) {
      loginServer.close();
      loginServer = null;
    }
  }

  // Start signing in. Resolves when you've finished in the browser (or
  // gave up, or 5 minutes passed).
  function connect(clientId) {
    clientId = String(clientId || '').trim();
    if (!isValidClientId(clientId)) {
      return Promise.reject(new Error('That doesn\'t look like a Client ID. It is 32 letters and numbers, from your app on developer.spotify.com.'));
    }
    cancelConnect();
    const { verifier, challenge } = makePkce();
    const state = base64url(crypto.randomBytes(16));

    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (err) => {
        if (done) return;
        done = true;
        cancelLogin = null;
        clearTimeout(timer);
        // Give the browser a moment to receive the "you can close this" page.
        setTimeout(() => {
          server.close();
          if (loginServer === server) loginServer = null;
        }, 200);
        if (err) reject(err);
        else resolve({ ...status(), signingIn: false });
      };

      const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, `http://127.0.0.1:${port}`);
        if (url.pathname !== '/callback') {
          res.writeHead(404).end();
          return;
        }
        const reply = (ok, message) => {
          res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            `<!doctype html><meta charset="utf-8"><title>DeskForge</title><body style="font-family:system-ui;padding:40px;text-align:center">` +
              `<h2>${ok ? 'DeskForge is connected to Spotify' : 'Spotify was not connected'}</h2>` +
              `<p>${message}</p><p>You can close this tab and go back to DeskForge.</p></body>`
          );
        };
        // The "state" proves this answer belongs to the sign-in we started.
        if (url.searchParams.get('state') !== state) {
          reply(false, 'This sign-in link is old or not from DeskForge.');
          return;
        }
        if (url.searchParams.get('error')) {
          reply(false, 'You pressed Cancel, so nothing changed.');
          finish(new Error('Spotify sign-in was cancelled.'));
          return;
        }
        try {
          deps.save({ clientId });
          keepTokens(
            await tokenRequest({
              grant_type: 'authorization_code',
              code: url.searchParams.get('code') || '',
              redirect_uri: REDIRECT_URI,
              client_id: clientId,
              code_verifier: verifier,
            })
          );
          profileName = null;
          reply(true, 'Music you pick in DeskForge will play in your Spotify app.');
          finish(null);
        } catch (err) {
          reply(false, 'Spotify didn\'t accept the sign-in. Check the Redirect URI in your Spotify app settings.');
          finish(err);
        }
      });
      loginServer = server;
      server.on('error', (err) =>
        finish(
          err.code === 'EADDRINUSE'
            ? new Error(`Port ${port} is busy, so DeskForge can't receive Spotify's answer. Close other apps and try again.`)
            : err
        )
      );
      cancelLogin = () => finish(new Error('Spotify sign-in was cancelled.'));
      const timer = setTimeout(() => finish(new Error('Spotify sign-in took too long. Press Connect to try again.')), LOGIN_TIMEOUT_MS);
      // Listen on this PC only: nothing on your network can reach it.
      server.listen(port, '127.0.0.1', () => {
        Promise.resolve(deps.openExternal(buildAuthUrl({ clientId, challenge, state }))).catch(finish);
      });
    });
  }

  function cancelConnect() {
    if (cancelLogin) cancelLogin();
    stopLoginServer();
  }

  function disconnect() {
    accessToken = null;
    profileName = null;
    deps.save({ clientId: saved().clientId });
    return status();
  }

  // ---- What the Music window asks for ----

  async function getProfileName() {
    if (profileName) return profileName;
    const me = await api('GET', '/me');
    profileName = (me && (me.display_name || me.id)) || 'Spotify';
    return profileName;
  }

  async function search(query) {
    query = String(query || '').trim().slice(0, 200);
    if (!query) return { tracks: [], playlists: [] };
    // Since 2026 Spotify returns at most 10 results per type.
    const params = new URLSearchParams({ q: query, type: 'track,playlist', limit: '10' });
    const data = (await api('GET', `/search?${params}`)) || {};
    return {
      tracks: ((data.tracks && data.tracks.items) || []).map(simplifyTrack).filter(Boolean),
      playlists: ((data.playlists && data.playlists.items) || []).map(simplifyPlaylist).filter(Boolean),
    };
  }

  async function playlists() {
    const data = (await api('GET', '/me/playlists?limit=50')) || {};
    return (data.items || []).map(simplifyPlaylist).filter(Boolean);
  }

  async function devices() {
    const data = (await api('GET', '/me/player/devices')) || {};
    return (data.devices || []).map(simplifyDevice);
  }

  async function player() {
    return simplifyPlayer(await api('GET', '/me/player'));
  }

  // Play a track or playlist. `deviceId` is optional: without it Spotify
  // uses the device that played last.
  async function play(uri, deviceId) {
    if (uri !== undefined && uri !== null && !isSpotifyUri(uri)) throw new Error('That is not a Spotify link DeskForge can play.');
    let body;
    if (uri) body = uri.startsWith('spotify:track:') || uri.startsWith('spotify:episode:') ? { uris: [uri] } : { context_uri: uri };
    const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
    await api('PUT', `/me/player/play${query}`, body);
  }

  const control = {
    pause: () => api('PUT', '/me/player/pause'),
    next: () => api('POST', '/me/player/next'),
    previous: () => api('POST', '/me/player/previous'),
    shuffle: (on) => api('PUT', `/me/player/shuffle?state=${on ? 'true' : 'false'}`),
    volume: (percent) => api('PUT', `/me/player/volume?volume_percent=${Math.max(0, Math.min(100, Math.round(Number(percent) || 0)))}`),
    transfer: (deviceId) => api('PUT', '/me/player', { device_ids: [String(deviceId)], play: true }),
  };

  return { status, connect, cancelConnect, disconnect, getProfileName, search, playlists, devices, player, play, control };
}

module.exports = {
  REDIRECT_URI,
  REDIRECT_PORT,
  SCOPES,
  isValidClientId,
  makePkce,
  buildAuthUrl,
  pickImage,
  simplifyTrack,
  simplifyPlaylist,
  simplifyPlayer,
  friendlyError,
  isSpotifyUri,
  createSpotifyClient,
};
