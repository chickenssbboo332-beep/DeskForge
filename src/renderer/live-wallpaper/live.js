// live.js
// -------
// Runs one live wallpaper window: picks the scene, runs the animation at the
// chosen frame rate, rests when DeskForge says the desktop is hidden, and
// (if allowed) listens to the sound the PC is playing so scenes can dance.
//
// About the music: the main process lets this window hear the PC's sound
// output ("loopback"), the same thing screen-recording apps use. The sound
// is only turned into a few numbers (how loud the bass is, and so on) right
// here, every frame. Nothing is recorded, saved or sent anywhere.

const live = window.deskforge.live;
const canvas = document.getElementById('scene');
const context = canvas.getContext('2d', { alpha: false, desynchronized: true });

let config = null;
let scene = null;
let sceneId = '';
let t = 0;
let lastFrame = 0;
let running = false;
let frames = 0;

// For the smoke test: what is this window doing?
window.__live = { scene: '', frames: 0, music: 'off', paused: false };

// ---------------------------------------------------------------------------
// Size
// ---------------------------------------------------------------------------

// The canvas uses CSS pixels (not every physical pixel). On a 150% screen
// that's two-thirds of the pixels to fill, which saves a lot of power, and
// soft gradients look just as good.
function fit() {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
  if (scene) scene.resize(width, height);
  drawOnce();
}
window.addEventListener('resize', fit);

// ---------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------

let analyser = null;
let audioContext = null;
let audioStream = null;
let bins = null;
let peak = 0.3;
let bassAverage = 0;
let lastBeat = 0;
const audio = { level: 0, bass: 0, mid: 0, high: 0, beat: 0, spectrum: new Float32Array(64) };

const average = (from, to) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += bins[i];
  return sum / (to - from) / 255;
};

function listen(now) {
  if (!analyser) {
    audio.level = audio.bass = audio.mid = audio.high = audio.beat = 0;
    return;
  }
  analyser.getByteFrequencyData(bins);
  const raw = average(0, 64);
  // Quiet songs and loud songs should both move the picture, so follow the
  // loudest moment of the last few seconds and scale to that.
  peak = Math.max(raw, peak * 0.995, 0.12);
  const scale = 0.6 / peak;
  for (let i = 0; i < 64; i++) audio.spectrum[i] = Math.min(1, (bins[i] / 255) * scale);
  audio.level = Math.min(1, raw * scale);
  audio.bass = Math.min(1, average(1, 6) * scale * 0.8);
  audio.mid = Math.min(1, average(6, 24) * scale);
  audio.high = Math.min(1, average(24, 64) * scale * 1.4);
  // A beat: the bass jumps well above its recent average.
  bassAverage = bassAverage * 0.92 + audio.bass * 0.08;
  audio.beat = audio.bass > 0.35 && audio.bass > bassAverage * 1.35 && now - lastBeat > 180 ? 1 : 0;
  if (audio.beat) lastBeat = now;
}

// Called by DeskForge (from the main process) to start listening. It has to
// come from there, because Chromium only allows this after a "user action".
window.startMusic = async () => {
  if (analyser) return 'listening';
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
    // We only want the sound: stop the picture of the screen straight away.
    stream.getVideoTracks().forEach((track) => track.stop());
    const tracks = stream.getAudioTracks();
    if (!tracks.length) throw new Error('no sound was shared');
    audioStream = new MediaStream(tracks);
    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(audioStream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.72;
    bins = new Uint8Array(analyser.frequencyBinCount);
    // Not connected to the speakers, so you never hear it twice.
    source.connect(analyser);
    report('listening');
    return 'listening';
  } catch (err) {
    stopMusic();
    report('unavailable', err.message || String(err));
    return 'unavailable';
  }
};

function stopMusic() {
  analyser = null;
  bins = null;
  audioStream?.getTracks().forEach((track) => track.stop());
  audioStream = null;
  audioContext?.close().catch(() => {});
  audioContext = null;
}

function report(music, detail = '') {
  window.__live.music = music;
  live.report({ music, detail, scene: sceneId });
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function input(dt) {
  return {
    t,
    dt,
    accent: config.accent,
    mode: config.mode,
    audio: config.music ? audio : window.DeskForgeScenes.SILENT,
    weather: config.weather,
    sun: config.sun,
    now: Date.now(),
  };
}

function drawOnce() {
  if (!config || !scene) return;
  scene.draw(context, input(0));
  frames++;
  window.__live.frames = frames;
}

function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const minGap = 1000 / config.fps - 2;
  if (lastFrame && now - lastFrame < minGap) return;
  const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 1 / config.fps;
  lastFrame = now;
  t += dt * config.speed;
  if (config.music) listen(now);
  scene.draw(context, input(dt));
  frames++;
  window.__live.frames = frames;
}

// ---------------------------------------------------------------------------
// Your own wallpaper (a picture, GIF or video)
// ---------------------------------------------------------------------------

const media = document.getElementById('media');
let mediaUrl = '';

function showCustom(custom) {
  canvas.hidden = true;
  media.hidden = false;
  if (custom.url !== mediaUrl) {
    mediaUrl = custom.url;
    media.replaceChildren();
    if (custom.kind === 'video') {
      const video = document.createElement('video');
      video.muted = true; // wallpapers never make a sound
      video.loop = true;
      video.playsInline = true;
      video.autoplay = true;
      video.src = custom.url;
      video.addEventListener('loadeddata', () => (window.__live.mediaReady = true));
      video.addEventListener('error', () => report(window.__live.music, "the video couldn't be played"));
      media.append(video);
    } else {
      const img = document.createElement('img');
      img.alt = '';
      img.addEventListener('load', () => (window.__live.mediaReady = true));
      img.src = custom.url;
      media.append(img);
    }
    window.__live.mediaReady = false;
  }
  // GIFs and videos move by themselves, so they don't drift as well.
  media.classList.toggle('drift', custom.kind === 'image' && custom.motion === 'drift' && !custom.gif);
  const still = config.paused || config.reduceMotion;
  media.classList.toggle('paused', still);
  const video = media.querySelector('video');
  if (video) {
    if (still) video.pause();
    else video.play().catch(() => {});
  }
}

function hideCustom() {
  if (media.hidden) return;
  media.hidden = true;
  media.replaceChildren();
  mediaUrl = '';
  canvas.hidden = false;
}

// With music on, your own wallpaper gently "breathes" with the bass.
function pulseCustom(now) {
  if (!config || config.scene !== 'custom' || media.hidden) return;
  requestAnimationFrame(pulseCustom);
  if (!config.music || !analyser || config.paused || config.reduceMotion) {
    media.style.transform = '';
    return;
  }
  listen(now);
  media.style.transform = `scale(${(1 + audio.bass * 0.025).toFixed(4)})`;
}

function start() {
  if (running) return;
  running = true;
  lastFrame = 0;
  requestAnimationFrame(frame);
}

function stop() {
  running = false;
}

// Still pictures (Reduce motion) are redrawn once a minute, so Living sky
// still follows the sun.
setInterval(() => {
  if (config && !running && !config.paused && config.scene !== 'custom') drawOnce();
}, 60 * 1000);

function apply(newConfig) {
  config = newConfig;
  if (config.scene === 'custom' && config.custom) {
    stop();
    const wasHidden = media.hidden;
    showCustom(config.custom);
    sceneId = 'custom';
    window.__live.scene = 'custom';
    window.__live.paused = Boolean(config.paused);
    if (wasHidden) requestAnimationFrame(pulseCustom);
    if (!config.music && analyser) {
      stopMusic();
      report('off');
    }
    return;
  }
  hideCustom();
  if (sceneId === 'custom') sceneId = '';
  if (config.scene !== sceneId) {
    sceneId = config.scene;
    scene = window.DeskForgeScenes.create(sceneId);
    scene.resize(canvas.width, canvas.height);
    // Start a little way in, so the first frame already looks lively.
    t = 30;
  }
  window.__live.scene = sceneId;
  window.__live.paused = Boolean(config.paused);
  if (!config.music && analyser) {
    stopMusic();
    report('off');
  }
  if (config.paused || config.reduceMotion) {
    stop();
    drawOnce();
  } else {
    start();
  }
}

live.onConfig(apply);
fit();
live.getConfig().then(apply);
