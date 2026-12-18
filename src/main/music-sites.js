// music-sites.js
// --------------
// Small helpers for the Music player (music-manager.js) that don't need
// Electron, so they can be tested with plain Node.
//
// The YouTube side of the Music player shows the real YouTube Music and
// YouTube websites inside DeskForge, the same way a browser would. Nothing
// is downloaded or copied: you are simply using YouTube's own site and
// player, signed in (or not) like in any browser.
//
// To keep that window safe, it may only go to YouTube and the Google pages
// YouTube needs (sign-in, cookie consent). Any other link opens in your
// normal web browser instead.

const SOURCES = {
  'youtube-music': { name: 'YouTube Music', home: 'https://music.youtube.com/' },
  youtube: { name: 'YouTube', home: 'https://www.youtube.com/' },
};

// Sites the music view may show. A host matches itself and anything ending
// in "." + it, so "youtube.com" also covers "music.youtube.com".
const ALLOWED_HOSTS = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  // Google sign-in and the "before you continue" cookie page.
  'accounts.google.com',
  'consent.google.com',
  'consent.youtube.com',
  'myaccount.google.com',
];

function hostMatches(host, allowed) {
  return host === allowed || host.endsWith(`.${allowed}`);
}

// May the music view open this address itself? (Otherwise it goes to the
// normal browser.) Only https, and only YouTube or Google sign-in.
function isAllowedMusicUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url));
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  return ALLOWED_HOSTS.some((allowed) => hostMatches(host, allowed));
}

// Electron tells websites it is "Electron" and adds the app's name. Some
// Google pages then refuse to work, so the music view uses the same
// "user agent" text as the Chrome browser that Electron is built on.
function chromeUserAgent(userAgent) {
  return String(userAgent || '')
    .replace(/\s?Electron\/\S+/g, '')
    .replace(/\s?deskforge\/\S+/gi, '')
    .replace(/\s?DeskForge\/\S+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// JavaScript that the main process runs inside the YouTube page to read
// what's playing. Both YouTube and YouTube Music fill in the standard
// "media session" (the same info Windows shows in its volume pop-up).
const READ_PLAYING_SCRIPT = `(() => {
  const meta = navigator.mediaSession && navigator.mediaSession.metadata;
  const video = document.querySelector('video');
  const art = meta && meta.artwork && meta.artwork.length ? meta.artwork[meta.artwork.length - 1].src : null;
  return {
    title: meta ? meta.title : '',
    artist: meta ? meta.artist : '',
    art: art,
    playing: Boolean(video && !video.paused && !video.ended),
    hasVideo: Boolean(video),
  };
})()`;

// Play/pause, next and previous inside the YouTube page. These press the
// page's own buttons, so they behave exactly as if you had clicked them.
const CONTROL_SCRIPTS = {
  toggle: `(() => {
    const video = document.querySelector('video');
    if (!video) return false;
    if (video.paused) video.play(); else video.pause();
    return true;
  })()`,
  next: `(() => {
    const button = document.querySelector('ytmusic-player-bar .next-button, .ytp-next-button');
    if (button) { button.click(); return true; }
    return false;
  })()`,
  previous: `(() => {
    const button = document.querySelector('ytmusic-player-bar .previous-button, .ytp-prev-button');
    const video = document.querySelector('video');
    if (button && button.offsetParent !== null) { button.click(); return true; }
    if (video) { video.currentTime = 0; return true; }
    return false;
  })()`,
};

// Tidy what the page reported, so a strange page can't send us anything
// odd (very long text, non-https pictures, ...).
function cleanPlaying(info) {
  if (!info || typeof info !== 'object') return null;
  const text = (value) => String(value || '').slice(0, 300);
  const art = typeof info.art === 'string' && /^https:\/\//.test(info.art) ? info.art.slice(0, 2000) : null;
  return {
    title: text(info.title),
    artist: text(info.artist),
    art,
    playing: Boolean(info.playing),
    hasVideo: Boolean(info.hasVideo),
  };
}

module.exports = {
  SOURCES,
  ALLOWED_HOSTS,
  isAllowedMusicUrl,
  chromeUserAgent,
  READ_PLAYING_SCRIPT,
  CONTROL_SCRIPTS,
  cleanPlaying,
};
