// Tests for the Music player helpers: music-sites.js (where the YouTube view
// may go) and spotify.js (Spotify sign-in and API calls, with a fake Spotify).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');

const sites = require('../src/main/music-sites');
const spotify = require('../src/main/spotify');

// ---------------------------------------------------------------------------
// music-sites.js
// ---------------------------------------------------------------------------

test('the YouTube view may open YouTube and Google sign-in only', () => {
  for (const ok of [
    'https://music.youtube.com/watch?v=abc',
    'https://www.youtube.com/',
    'https://youtube.com/results?search_query=lofi',
    'https://youtu.be/abc',
    'https://accounts.google.com/ServiceLogin',
    'https://consent.youtube.com/m?continue=x',
  ]) {
    assert.equal(sites.isAllowedMusicUrl(ok), true, ok);
  }
  for (const bad of [
    'http://www.youtube.com/', // not https
    'https://evil.com/youtube.com',
    'https://youtube.com.evil.com/',
    'https://notyoutube.com/',
    'https://mail.google.com/', // Google, but not sign-in
    'file:///C:/Windows/win.ini',
    'javascript:alert(1)',
    'not a url',
    '',
  ]) {
    assert.equal(sites.isAllowedMusicUrl(bad), false, bad);
  }
});

test('the music view looks like plain Chrome to websites', () => {
  const electron =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) deskforge/0.2.0 Chrome/140.0.7339.41 Electron/45.7.0 Safari/537.36';
  assert.equal(
    sites.chromeUserAgent(electron),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.7339.41 Safari/537.36'
  );
});

test('what the YouTube page reports is tidied', () => {
  assert.equal(sites.cleanPlaying(null), null);
  const clean = sites.cleanPlaying({ title: 'x'.repeat(1000), artist: 5, art: 'javascript:alert(1)', playing: 1, hasVideo: true });
  assert.equal(clean.title.length, 300);
  assert.equal(clean.artist, '5');
  assert.equal(clean.art, null);
  assert.equal(clean.playing, true);
  assert.equal(sites.cleanPlaying({ art: 'https://i.ytimg.com/vi/a/hq.jpg' }).art, 'https://i.ytimg.com/vi/a/hq.jpg');
});

test('the scripts run inside YouTube are valid JavaScript', () => {
  for (const script of [sites.READ_PLAYING_SCRIPT, ...Object.values(sites.CONTROL_SCRIPTS)]) {
    assert.doesNotThrow(() => new Function(`return ${script}`));
  }
});

// ---------------------------------------------------------------------------
// spotify.js: small helpers
// ---------------------------------------------------------------------------

test('Client IDs are 32 letters and digits', () => {
  assert.equal(spotify.isValidClientId('0123456789abcdef0123456789ABCDEF'), true);
  assert.equal(spotify.isValidClientId(' 0123456789abcdef0123456789abcdef '), true);
  assert.equal(spotify.isValidClientId('short'), false);
  assert.equal(spotify.isValidClientId('0123456789abcdef0123456789abcde!'), false);
  assert.equal(spotify.isValidClientId(null), false);
});

test('PKCE challenge is the SHA-256 of the verifier', () => {
  const { verifier, challenge } = spotify.makePkce();
  assert.match(verifier, /^[A-Za-z0-9_-]{43,128}$/);
  const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
  assert.equal(challenge, expected);
});

test('the sign-in link asks Spotify for the right things', () => {
  const url = new URL(spotify.buildAuthUrl({ clientId: 'abc', challenge: 'xyz', state: 's1' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
  assert.equal(url.searchParams.get('client_id'), 'abc');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:43821/callback');
  assert.equal(url.searchParams.get('state'), 's1');
  assert.match(url.searchParams.get('scope'), /user-modify-playback-state/);
});

test('Spotify answers are turned into simple objects', () => {
  const track = spotify.simplifyTrack({
    uri: 'spotify:track:1',
    name: 'Song',
    artists: [{ name: 'A' }, { name: 'B' }],
    album: { images: [{ url: 'big', width: 640 }, { url: 'small', width: 64 }] },
    duration_ms: 1000,
  });
  assert.deepEqual(track, { kind: 'track', uri: 'spotify:track:1', name: 'Song', detail: 'A, B', image: 'small', durationMs: 1000 });
  assert.equal(spotify.simplifyTrack(null), null);
  assert.equal(spotify.simplifyPlaylist({ uri: 'spotify:playlist:1', name: 'Mix', owner: { display_name: 'Me' } }).detail, 'Playlist · Me');
  assert.deepEqual(spotify.simplifyPlayer(null), { active: false, playing: false, track: null, device: null });
  const player = spotify.simplifyPlayer({ is_playing: true, item: { uri: 'spotify:track:1', name: 'S', artists: [] }, device: { name: 'PC' } });
  assert.equal(player.playing, true);
  assert.equal(player.device, 'PC');
});

test('Spotify errors become sentences people can act on', () => {
  assert.match(spotify.friendlyError(403, {}), /Premium/);
  assert.match(spotify.friendlyError(404, {}), /Open Spotify/);
  assert.match(spotify.friendlyError(400, { error: { reason: 'NO_ACTIVE_DEVICE' } }), /Open Spotify/);
  assert.match(spotify.friendlyError(429, {}), /too often/);
});

test('only real Spotify links can be played', () => {
  assert.equal(spotify.isSpotifyUri('spotify:track:4uLU6hMCjMI75M1A2tKUQC'), true);
  assert.equal(spotify.isSpotifyUri('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'), true);
  assert.equal(spotify.isSpotifyUri('https://open.spotify.com/track/x'), false);
  assert.equal(spotify.isSpotifyUri('spotify:track:x" onerror="'), false);
  assert.equal(spotify.isSpotifyUri('spotify:user:me'), false);
});

// ---------------------------------------------------------------------------
// spotify.js: the client, against a pretend Spotify
// ---------------------------------------------------------------------------

const CLIENT_ID = '0123456789abcdef0123456789abcdef';

// A fake fetch that answers like Spotify and records what was asked.
function fakeSpotify(routes) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body, headers: options.headers || {} });
    for (const [match, answer] of routes) {
      if (url.includes(match)) {
        const { status = 200, json = null } = typeof answer === 'function' ? answer(url, options) : answer;
        return {
          ok: status >= 200 && status < 300,
          status,
          json: async () => json,
          text: async () => (json === null ? '' : JSON.stringify(json)),
        };
      }
    }
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
  return { fetch, calls };
}

function memoryStore(initial = {}) {
  let saved = { ...initial };
  return { load: () => saved, save: (value) => (saved = { ...value }), get: () => saved };
}

test('signing in: browser comes back with a code, DeskForge gets a token', async () => {
  const store = memoryStore();
  const { fetch, calls } = fakeSpotify([
    ['/api/token', { json: { access_token: 'A1', refresh_token: 'R1', expires_in: 3600 } }],
  ]);
  // Pretend to be the browser: follow the sign-in link straight to the
  // callback, the way Spotify would after you press Agree.
  const openExternal = (authUrl) => {
    const state = new URL(authUrl).searchParams.get('state');
    setTimeout(() => {
      http.get(`http://127.0.0.1:43899/callback?code=CODE1&state=${state}`, (res) => res.resume());
    }, 10);
  };
  const client = spotify.createSpotifyClient({ fetch, ...store, openExternal, port: 43899 });
  const status = await client.connect(CLIENT_ID);
  assert.equal(status.connected, true);
  assert.deepEqual(store.get(), { clientId: CLIENT_ID, refreshToken: 'R1' });
  const body = new URLSearchParams(calls[0].body);
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code'), 'CODE1');
  assert.ok(body.get('code_verifier'));
});

test('a callback with the wrong state is ignored', async () => {
  const store = memoryStore();
  const { fetch } = fakeSpotify([['/api/token', { json: { access_token: 'A', refresh_token: 'R' } }]]);
  let answerStatus = null;
  const openExternal = () => {
    setTimeout(() => {
      http.get('http://127.0.0.1:43898/callback?code=EVIL&state=wrong', (res) => {
        answerStatus = res.statusCode;
        res.resume();
        client.cancelConnect();
      });
    }, 10);
  };
  const client = spotify.createSpotifyClient({ fetch, ...store, openExternal, port: 43898 });
  const pending = client.connect(CLIENT_ID).catch((err) => err);
  const result = await pending;
  assert.match(result.message, /cancelled/);
  assert.equal(answerStatus, 400);
  assert.equal(store.get().refreshToken, undefined);
});

test('a bad Client ID is refused before opening the browser', async () => {
  let opened = false;
  const client = spotify.createSpotifyClient({ fetch: async () => ({}), ...memoryStore(), openExternal: () => (opened = true) });
  await assert.rejects(client.connect('nope'), /Client ID/);
  assert.equal(opened, false);
});

test('API calls refresh the token and send it', async () => {
  const store = memoryStore({ clientId: CLIENT_ID, refreshToken: 'R1' });
  const { fetch, calls } = fakeSpotify([
    ['/api/token', { json: { access_token: 'A2', expires_in: 3600 } }],
    ['/v1/search', { json: { tracks: { items: [{ uri: 'spotify:track:1', name: 'One', artists: [{ name: 'X' }] }] }, playlists: { items: [null] } } }],
  ]);
  const client = spotify.createSpotifyClient({ fetch, ...store, openExternal: () => {} });
  const result = await client.search('one');
  assert.equal(result.tracks[0].name, 'One');
  assert.equal(result.playlists.length, 0);
  assert.equal(new URLSearchParams(calls[0].body).get('grant_type'), 'refresh_token');
  assert.equal(calls[1].headers.Authorization, 'Bearer A2');
  assert.match(calls[1].url, /limit=10/);
  // The refresh token stays when Spotify doesn't send a new one.
  assert.equal(store.get().refreshToken, 'R1');
});

test('playing a playlist uses context_uri, a song uses uris', async () => {
  const store = memoryStore({ clientId: CLIENT_ID, refreshToken: 'R1' });
  const { fetch, calls } = fakeSpotify([
    ['/api/token', { json: { access_token: 'A', expires_in: 3600 } }],
    ['/me/player/play', { status: 204 }],
  ]);
  const client = spotify.createSpotifyClient({ fetch, ...store, openExternal: () => {} });
  await client.play('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M', 'dev1');
  await client.play('spotify:track:4uLU6hMCjMI75M1A2tKUQC');
  const plays = calls.filter((c) => c.url.includes('/me/player/play'));
  assert.match(plays[0].url, /device_id=dev1/);
  assert.deepEqual(JSON.parse(plays[0].body), { context_uri: 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M' });
  assert.deepEqual(JSON.parse(plays[1].body), { uris: ['spotify:track:4uLU6hMCjMI75M1A2tKUQC'] });
  await assert.rejects(client.play('https://example.com'), /not a Spotify link/);
});

test('no Premium and no open app give clear messages', async () => {
  const store = memoryStore({ clientId: CLIENT_ID, refreshToken: 'R1' });
  const { fetch } = fakeSpotify([
    ['/api/token', { json: { access_token: 'A', expires_in: 3600 } }],
    ['/me/player/next', { status: 403, json: { error: { status: 403, message: 'Premium required', reason: 'PREMIUM_REQUIRED' } } }],
    ['/me/player/play', { status: 404, json: { error: { status: 404, message: 'No active device', reason: 'NO_ACTIVE_DEVICE' } } }],
  ]);
  const client = spotify.createSpotifyClient({ fetch, ...store, openExternal: () => {} });
  await assert.rejects(client.control.next(), /Premium/);
  await assert.rejects(client.play(null), /No Spotify app is open/);
});

test('a revoked sign-in forgets the key so Connect shows again', async () => {
  const store = memoryStore({ clientId: CLIENT_ID, refreshToken: 'OLD' });
  const { fetch } = fakeSpotify([['/api/token', { status: 400, json: { error: 'invalid_grant', error_description: 'Refresh token revoked' } }]]);
  const client = spotify.createSpotifyClient({ fetch, ...store, openExternal: () => {} });
  await assert.rejects(client.playlists(), /revoked/);
  assert.deepEqual(store.get(), { clientId: CLIENT_ID });
  assert.equal(client.status().connected, false);
});
