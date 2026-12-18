// music.js
// --------
// The Music player window's own page: the bar on top and the Spotify panel.
// The YouTube website below the bar is shown by the main process
// (music-manager.js); this page only sends it button presses.
//
// Everything goes through window.deskforge.music (see preload.js).

const music = window.deskforge.music;
const sp = music.spotify;
const $ = (id) => document.getElementById(id);

const PLAY_ICON = '<path d="M7 4.5v15l13-7.5z" />';
const PAUSE_ICON = '<rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" />';

let state = null;
let spotifyStatus = null;
let spotifyPlayer = null;
let spotifyTimer = null;
let pcTimer = null;

function setToggleIcon(svg, playing) {
  svg.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
}

// Show a sentence under a part of the page (red when it's a problem).
function say(element, text, isError = false) {
  element.textContent = text || '';
  element.classList.toggle('error', Boolean(isError));
}

// A picture element that quietly hides if the picture can't load.
function picture(url, className) {
  if (!url) {
    const blank = document.createElement('div');
    blank.className = className || 'placeholder';
    return blank;
  }
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.src = url;
  if (className) img.className = className;
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  return img;
}

// ---------------------------------------------------------------------------
// The bar: source tabs and website buttons
// ---------------------------------------------------------------------------

function render(newState) {
  const before = state ? state.source : null;
  state = newState;
  for (const button of document.querySelectorAll('.source')) {
    button.setAttribute('aria-selected', String(button.dataset.source === state.source));
  }
  const onSpotify = state.source === 'spotify';
  $('siteNav').hidden = onSpotify;
  $('spotify').hidden = !onSpotify;
  $('behind').hidden = onSpotify;
  $('navBack').disabled = !state.canGoBack;
  $('navForward').disabled = !state.canGoForward;
  $('keepPlaying').checked = state.prefs.keepPlaying;
  // Load the Spotify panel when you switch to it (not on every update).
  if (onSpotify && before !== 'spotify') startSpotify();
  else if (!onSpotify) stopSpotifyTimers();
}

for (const button of document.querySelectorAll('.source')) {
  button.addEventListener('click', async () => {
    $('behindText').textContent = 'Loading…';
    $('retry').hidden = true;
    render(await music.showSource(button.dataset.source));
  });
}

$('navBack').addEventListener('click', async () => render(await music.navigate('back')));
$('navForward').addEventListener('click', async () => render(await music.navigate('forward')));
$('navReload').addEventListener('click', async () => render(await music.navigate('reload')));
$('navHome').addEventListener('click', async () => render(await music.navigate('home')));
$('retry').addEventListener('click', async () => {
  $('retry').hidden = true;
  $('behindText').textContent = 'Loading…';
  render(await music.navigate('reload'));
});
$('keepPlaying').addEventListener('change', (event) => music.setPrefs({ keepPlaying: event.target.checked }));

music.onState(render);
music.onLoadFailed(({ description }) => {
  $('behindText').textContent = `YouTube couldn't load (${description || 'no connection'}). Check your internet connection.`;
  $('retry').hidden = false;
});

// What YouTube is playing (sent every second or two while the window is open).
music.onPlaying((playing) => {
  const show = Boolean(playing && playing.hasVideo && (playing.title || playing.playing));
  $('ytMini').hidden = !show;
  if (!show) return;
  $('ytTitle').textContent = playing.title || 'YouTube';
  $('ytArtist').textContent = playing.artist || '';
  if (playing.art) $('ytArt').src = playing.art;
  $('ytArt').hidden = !playing.art;
  setToggleIcon($('ytToggleIcon'), playing.playing);
});
$('ytToggle').addEventListener('click', () => music.youtubeControl('toggle'));
$('ytNext').addEventListener('click', () => music.youtubeControl('next'));
$('ytPrev').addEventListener('click', () => music.youtubeControl('previous'));

// ---------------------------------------------------------------------------
// Spotify
// ---------------------------------------------------------------------------

function stopSpotifyTimers() {
  clearInterval(spotifyTimer);
  clearInterval(pcTimer);
  spotifyTimer = null;
  pcTimer = null;
}

async function startSpotify() {
  spotifyStatus = await sp.status();
  $('spNotConnected').hidden = spotifyStatus.connected;
  $('spConnected').hidden = !spotifyStatus.connected;
  $('redirectUri').textContent = spotifyStatus.redirectUri;
  if (!$('clientId').value) $('clientId').value = spotifyStatus.clientId;
  stopSpotifyTimers();
  if (spotifyStatus.connected) {
    loadConnected();
    spotifyTimer = setInterval(refreshPlayer, 3000);
  } else {
    refreshPcNowPlaying();
    pcTimer = setInterval(refreshPcNowPlaying, 3000);
  }
}

// ---- Not connected: the Spotify app on this PC ----

async function refreshPcNowPlaying() {
  if (document.hidden) return;
  if (window.deskforge.platform !== 'win32') {
    say($('pcHint'), 'Showing what plays in the Spotify app works on Windows.');
    return;
  }
  let now = null;
  try {
    now = await window.deskforge.getNowPlaying();
  } catch {
    now = null;
  }
  if (now && now.title) {
    $('pcTitle').textContent = now.title;
    $('pcArtist').textContent = now.artist || now.app || '';
    setToggleIcon($('pcToggleIcon'), now.status === 'Playing');
  } else {
    $('pcTitle').textContent = 'Nothing is playing';
    $('pcArtist').textContent = 'Play something in Spotify and it shows here.';
    setToggleIcon($('pcToggleIcon'), false);
  }
}

for (const button of document.querySelectorAll('[data-pc]')) {
  button.addEventListener('click', async () => {
    await window.deskforge.mediaControl(button.dataset.pc);
    setTimeout(refreshPcNowPlaying, 600);
  });
}

$('appSearchForm').addEventListener('submit', (event) => {
  event.preventDefault();
  sp.openApp($('appSearch').value);
});
$('openApp').addEventListener('click', () => sp.openApp(''));
$('openDashboard').addEventListener('click', () => sp.openDashboard());

$('connectForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('connectButton').disabled = true;
  $('cancelConnect').hidden = false;
  say($('connectMessage'), 'Your browser opened Spotify\'s sign-in page. Sign in there and press Agree, then come back here.');
  const result = await sp.connect($('clientId').value);
  $('connectButton').disabled = false;
  $('cancelConnect').hidden = true;
  if (result.ok) {
    say($('connectMessage'), '');
    startSpotify();
  } else {
    say($('connectMessage'), result.error, true);
  }
});
$('cancelConnect').addEventListener('click', () => sp.cancel());

// ---- Connected ----

async function loadConnected() {
  sp.profile().then((r) => {
    $('spWho').textContent = r.ok ? `Signed in as ${r.value}` : '';
    if (!r.ok) showSpotifyError(r);
  });
  refreshPlayer();
  refreshDevices();
  const lists = await sp.playlists();
  const grid = $('spPlaylists');
  grid.replaceChildren();
  if (!lists.ok) {
    grid.append(hintParagraph(lists.error));
    return;
  }
  if (!lists.value.length) grid.append(hintParagraph('You have no playlists yet.'));
  for (const item of lists.value) grid.append(tile(item));
}

function hintParagraph(text) {
  const p = document.createElement('p');
  p.className = 'hint';
  p.textContent = text;
  return p;
}

function showSpotifyError(result) {
  say($('spMessage'), result.error, true);
  // Signed out (the key was taken back): show the Connect card again.
  if (/signed DeskForge out|not connected/i.test(result.error)) startSpotify();
}

async function refreshPlayer() {
  if (document.hidden) return;
  const result = await sp.player();
  if (!result.ok) {
    showSpotifyError(result);
    return;
  }
  spotifyPlayer = result.value;
  const track = spotifyPlayer.track;
  $('spTitle').textContent = track ? track.name : 'Nothing is playing';
  $('spArtist').textContent = track
    ? `${track.detail}${spotifyPlayer.device ? ` · on ${spotifyPlayer.device}` : ''}`
    : 'Pick a song or playlist below.';
  $('spArt').hidden = !(track && track.image);
  if (track && track.image) $('spArt').src = track.image;
  setToggleIcon($('spToggleIcon'), spotifyPlayer.playing);
  $('spShuffle').setAttribute('aria-pressed', String(Boolean(spotifyPlayer.shuffle)));
}

async function refreshDevices() {
  const result = await sp.devices();
  const select = $('spDevice');
  const chosen = select.value;
  select.replaceChildren();
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = 'The last one I used';
  select.append(auto);
  if (!result.ok) return;
  for (const device of result.value) {
    const option = document.createElement('option');
    option.value = device.id;
    option.textContent = `${device.name}${device.active ? ' (playing)' : ''}`;
    select.append(option);
  }
  if ([...select.options].some((o) => o.value === chosen)) select.value = chosen;
}

$('spDevice').addEventListener('focus', refreshDevices);
$('spDevice').addEventListener('change', async () => {
  const id = $('spDevice').value;
  if (!id) return;
  const result = await sp.control('transfer', id);
  if (!result.ok) showSpotifyError(result);
  else say($('spMessage'), '');
  setTimeout(refreshPlayer, 800);
});

// Play something. If no Spotify app is open, open the one on this PC,
// wait for it to show up, and try again.
async function playUri(uri) {
  say($('spMessage'), 'Starting…');
  const device = $('spDevice').value || undefined;
  let result = await sp.play(uri, device);
  if (!result.ok && /No Spotify app is open/.test(result.error)) {
    say($('spMessage'), 'Opening the Spotify app on this PC…');
    sp.openApp('');
    for (let i = 0; i < 10 && !result.ok; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const devices = await sp.devices();
      const first = devices.ok && devices.value[0];
      if (first) result = await sp.play(uri, first.id);
    }
    refreshDevices();
  }
  if (result.ok) say($('spMessage'), '');
  else showSpotifyError(result);
  setTimeout(refreshPlayer, 800);
}

$('spToggle').addEventListener('click', async () => {
  const result = spotifyPlayer && spotifyPlayer.playing ? await sp.control('pause') : await sp.play(null, $('spDevice').value || undefined);
  if (!result.ok) showSpotifyError(result);
  else say($('spMessage'), '');
  setTimeout(refreshPlayer, 500);
});
for (const button of document.querySelectorAll('[data-sp]')) {
  button.addEventListener('click', async () => {
    const result = await sp.control(button.dataset.sp);
    if (!result.ok) showSpotifyError(result);
    setTimeout(refreshPlayer, 700);
  });
}
$('spShuffle').addEventListener('click', async () => {
  const result = await sp.control('shuffle', !(spotifyPlayer && spotifyPlayer.shuffle));
  if (!result.ok) showSpotifyError(result);
  setTimeout(refreshPlayer, 500);
});

$('disconnect').addEventListener('click', async () => {
  await sp.disconnect();
  $('spResults').hidden = true;
  say($('spMessage'), '');
  startSpotify();
});

$('spSearchForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = $('spSearch').value.trim();
  if (!query) return;
  const result = await sp.search(query);
  if (!result.ok) {
    showSpotifyError(result);
    return;
  }
  $('spResults').hidden = false;
  const list = $('spTracks');
  list.replaceChildren();
  if (!result.value.tracks.length) list.append(hintParagraph('No songs found.'));
  for (const track of result.value.tracks) list.append(trackRow(track));
  const grid = $('spResultPlaylists');
  grid.replaceChildren();
  if (!result.value.playlists.length) grid.append(hintParagraph('No playlists found.'));
  for (const item of result.value.playlists) grid.append(tile(item));
});

function trackRow(track) {
  const li = document.createElement('li');
  const text = document.createElement('div');
  text.className = 'text';
  const name = document.createElement('span');
  name.textContent = track.name;
  const detail = document.createElement('small');
  detail.textContent = track.detail;
  text.append(name, detail);
  const play = document.createElement('button');
  play.className = 'icon solid';
  play.title = `Play ${track.name}`;
  play.setAttribute('aria-label', `Play ${track.name}`);
  play.innerHTML = `<svg viewBox="0 0 24 24">${PLAY_ICON}</svg>`;
  play.addEventListener('click', () => playUri(track.uri));
  li.append(picture(track.image), text, play);
  li.addEventListener('dblclick', () => playUri(track.uri));
  return li;
}

function tile(item) {
  const button = document.createElement('button');
  button.className = 'tile';
  button.title = `Play ${item.name}`;
  const name = document.createElement('span');
  name.textContent = item.name;
  const detail = document.createElement('small');
  detail.textContent = item.detail;
  button.append(picture(item.image), name, detail);
  button.addEventListener('click', () => playUri(item.uri));
  return button;
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

setToggleIcon($('ytToggleIcon'), false);
setToggleIcon($('pcToggleIcon'), false);
setToggleIcon($('spToggleIcon'), false);
music.getState().then(render);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state && state.source === 'spotify') startSpotify();
});
