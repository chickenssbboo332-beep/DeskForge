// scenes.js
// ---------
// The animated scenes behind live wallpapers. Each scene draws itself on a
// <canvas>, many times a second. The same code draws the full-screen
// wallpaper AND the small moving previews in Settings.
//
// How a scene works:
//   const scene = DeskForgeScenes.create('aurora');
//   scene.resize(width, height);          // when the canvas changes size
//   scene.draw(context2d, input);         // once per frame
//
// `input` tells the scene everything it may react to:
//   t        seconds since the start (already sped up or slowed down)
//   dt       seconds since the last frame
//   accent   the theme's accent colour, like '#ff7a3d'
//   mode     'dark' or 'light'
//   audio    { level, bass, mid, high, beat, spectrum } all 0..1 (0 when silent)
//   weather  { sky, isDay } from the weather service, or null
//   sun      { sunrise, sunset } in milliseconds, or nulls
//   now      the time to show, in milliseconds (normally Date.now())
//
// Everything is drawn with the plain Canvas 2D API, no libraries. To keep it
// light, things that never change (mountains, trees, glows) are drawn once
// into a hidden canvas and then copied each frame, which is very fast.
//
// This file also works in Node (for the tests): see the bottom.

(function (root) {
  // -------------------------------------------------------------------------
  // Little helpers
  // -------------------------------------------------------------------------

  const TAU = Math.PI * 2;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const fract = (v) => v - Math.floor(v);

  function hexToRgb(hex) {
    const value = parseInt(String(hex || '#4f8cff').replace('#', ''), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  }
  function rgbToHex([r, g, b]) {
    return '#' + [r, g, b].map((c) => Math.round(clamp(c, 0, 255)).toString(16).padStart(2, '0')).join('');
  }
  // Mix two colours: k = 0 gives a, k = 1 gives b.
  function mixHex(a, b, k) {
    const x = hexToRgb(a);
    const y = hexToRgb(b);
    return rgbToHex([lerp(x[0], y[0], k), lerp(x[1], y[1], k), lerp(x[2], y[2], k)]);
  }
  function rgba(hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
  }
  // Turn the colour wheel: shiftHue('#ff0000', 120) is green.
  function shiftHue(hex, degrees, lightness = 0) {
    let [r, g, b] = hexToRgb(hex).map((c) => c / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    let l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h /= 6;
    }
    h = fract(h + degrees / 360);
    l = clamp(l + lightness, 0, 1);
    s = Math.max(s, 0.45); // keep companions colourful even for grey accents
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (t) => {
      t = fract(t);
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return rgbToHex([channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255]);
  }

  // The same "random" numbers every time, so mountains don't jump around
  // when the window is resized.
  function seeded(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // A hidden canvas to draw things once (works in browsers and is skipped in Node).
  function makeCanvas(width, height) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, width);
    c.height = Math.max(1, height);
    return c;
  }

  // A soft round glow, drawn once and reused for every firefly / particle.
  function glowSprite(colour, size = 64) {
    const c = makeCanvas(size, size);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, rgba('#ffffff', 1));
    grad.addColorStop(0.15, rgba(colour, 0.95));
    grad.addColorStop(0.45, rgba(colour, 0.25));
    grad.addColorStop(1, rgba(colour, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }

  // A smooth wavy line made of a few sine waves (cheaper than real noise).
  function ridge(x, seed, scale) {
    return (
      Math.sin(x * 0.0031 * scale + seed) * 0.5 +
      Math.sin(x * 0.0077 * scale + seed * 2.3) * 0.3 +
      Math.sin(x * 0.019 * scale + seed * 4.1) * 0.12 +
      Math.sin(x * 0.047 * scale + seed * 7.7) * 0.05
    );
  }

  // A row of mountains as a closed shape along the bottom.
  function mountainPath(g, w, h, base, height, seed, scale) {
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w + 8; x += 8) {
      const peak = Math.abs(ridge(x, seed, scale)); // abs() gives sharp peaks
      g.lineTo(x, base - peak * height);
    }
    g.lineTo(w, h);
    g.closePath();
  }

  // -------------------------------------------------------------------------
  // Sun and sky (used by Living sky and Tide; exported for the tests)
  // -------------------------------------------------------------------------

  const HOUR = 3600 * 1000;
  const DAY = 24 * HOUR;

  // Where is the sun? altitude 1 = high noon, 0 = on the horizon,
  // -1 = the middle of the night. progress = 0..1 through the day (or night).
  function skyState(now, sunrise, sunset) {
    if (!Number.isFinite(sunrise) || !Number.isFinite(sunset) || sunset <= sunrise) {
      // No real times (offline, or near the poles): pretend 7am to 7pm today.
      const d = new Date(now);
      d.setHours(7, 0, 0, 0);
      sunrise = d.getTime();
      sunset = sunrise + 12 * HOUR;
    }
    // The times may be for another day; move them to the day around `now`.
    while (now < sunrise - DAY / 2) {
      sunrise -= DAY;
      sunset -= DAY;
    }
    while (now > sunset + DAY / 2) {
      sunrise += DAY;
      sunset += DAY;
    }
    if (now >= sunrise && now <= sunset) {
      const progress = (now - sunrise) / (sunset - sunrise);
      return { isDay: true, progress, altitude: Math.sin(progress * Math.PI) };
    }
    // Night: from the last sunset to the next sunrise.
    const lastSunset = now > sunset ? sunset : sunset - DAY;
    const nextSunrise = now > sunset ? sunrise + DAY : sunrise;
    const progress = (now - lastSunset) / (nextSunrise - lastSunset);
    return { isDay: false, progress, altitude: -Math.sin(progress * Math.PI) };
  }

  // Sky colours (top and bottom of the sky) for a sun altitude.
  const SKY_STOPS = [
    [-1, '#02040d', '#0a1330'],
    [-0.2, '#0b1436', '#28305f'],
    [-0.04, '#1e2a63', '#8a4a6e'],
    [0.04, '#33508f', '#ff9a62'],
    [0.18, '#3f74c4', '#ffc996'],
    [0.45, '#2c6ad3', '#9fd0ff'],
    [1, '#1d5fd1', '#8cc8ff'],
  ];
  function skyPalette(altitude) {
    const a = clamp(altitude, -1, 1);
    for (let i = 1; i < SKY_STOPS.length; i++) {
      const [hiAlt, hiTop, hiBottom] = SKY_STOPS[i];
      const [loAlt, loTop, loBottom] = SKY_STOPS[i - 1];
      if (a <= hiAlt) {
        const k = (a - loAlt) / (hiAlt - loAlt);
        return { top: mixHex(loTop, hiTop, k), bottom: mixHex(loBottom, hiBottom, k) };
      }
    }
    const last = SKY_STOPS[SKY_STOPS.length - 1];
    return { top: last[1], bottom: last[2] };
  }

  // What the weather looks like: how cloudy, and what's falling.
  function weatherEffects(sky) {
    const table = {
      clear: { clouds: 0.05, rain: 0, snow: 0, fog: 0, storm: false },
      'mostly-clear': { clouds: 0.18, rain: 0, snow: 0, fog: 0, storm: false },
      'partly-cloudy': { clouds: 0.4, rain: 0, snow: 0, fog: 0, storm: false },
      cloudy: { clouds: 0.75, rain: 0, snow: 0, fog: 0, storm: false },
      fog: { clouds: 0.5, rain: 0, snow: 0, fog: 1, storm: false },
      drizzle: { clouds: 0.65, rain: 0.35, snow: 0, fog: 0.2, storm: false },
      rain: { clouds: 0.85, rain: 1, snow: 0, fog: 0.25, storm: false },
      snow: { clouds: 0.7, rain: 0, snow: 1, fog: 0.2, storm: false },
      storm: { clouds: 0.95, rain: 1, snow: 0, fog: 0.2, storm: true },
    };
    return table[sky] || table.clear;
  }

  // -------------------------------------------------------------------------
  // The scenes
  // -------------------------------------------------------------------------

  const factories = {};

  // ---- Aurora --------------------------------------------------------------
  factories.aurora = function () {
    let w = 0;
    let h = 0;
    let stars = [];
    let land = null;
    let strips = {};
    let stripKey = '';

    function makeStrip(colour, top) {
      const c = makeCanvas(1, 256);
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, rgba(top, 0));
      grad.addColorStop(0.45, rgba(top, 0.25));
      grad.addColorStop(0.85, rgba(colour, 0.85));
      grad.addColorStop(0.95, rgba('#ffffff', 0.6));
      grad.addColorStop(1, rgba(colour, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, 1, 256);
      return c;
    }

    return {
      resize(width, height) {
        w = width;
        h = height;
        const rand = seeded(7);
        stars = Array.from({ length: Math.round((w * h) / 5000) }, () => ({
          x: rand() * w,
          y: rand() * h * 0.75,
          r: rand() < 0.1 ? 1.6 : 0.9,
          phase: rand() * TAU,
          rate: 0.5 + rand() * 2,
        }));
        // Mountains with snowy edges, drawn once.
        land = makeCanvas(w, h);
        const g = land.getContext('2d');
        mountainPath(g, w, h, h * 0.8, h * 0.3, 1.7, 1100 / Math.max(w, 1));
        g.fillStyle = '#0c1a2b';
        g.fill();
        g.strokeStyle = 'rgba(220, 235, 255, 0.18)';
        g.lineWidth = 1.5;
        g.stroke();
        mountainPath(g, w, h, h * 0.92, h * 0.2, 4.2, 1600 / Math.max(w, 1));
        g.fillStyle = '#050b14';
        g.fill();
      },
      draw(g, s) {
        const a = s.audio;
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#01040c');
        sky.addColorStop(0.6, mixHex('#061527', s.accent, 0.08));
        sky.addColorStop(1, '#0b2236');
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);

        g.fillStyle = '#ffffff';
        for (const star of stars) {
          g.globalAlpha = 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(s.t * star.rate + star.phase));
          g.fillRect(star.x, star.y, star.r, star.r);
        }

        // Three curtains of light, coloured from the theme.
        const colours = [s.accent, shiftHue(s.accent, -55, 0.05), shiftHue(s.accent, 70, 0.08)];
        const key = colours.join();
        if (key !== stripKey) {
          strips = colours.map((c, i) => makeStrip(c, colours[(i + 1) % 3]));
          stripKey = key;
        }
        g.globalCompositeOperation = 'lighter';
        const step = Math.max(3, Math.round(w / 260));
        for (let i = 0; i < 3; i++) {
          const base = h * (0.34 + 0.09 * i);
          const amp = h * 0.07;
          const speed = 0.12 + i * 0.05;
          for (let x = -step; x < w + step; x += step) {
            const n =
              Math.sin(x * 0.0019 + s.t * speed + i * 2) +
              0.55 * Math.sin(x * 0.0051 - s.t * speed * 1.7 + i) +
              0.2 * Math.sin(x * 0.013 + s.t * 0.7);
            const y = base + n * amp;
            const tall = h * (0.18 + 0.07 * Math.sin(x * 0.0027 + s.t * 0.35 + i)) * (1 + a.bass * 0.9);
            const glow = 0.3 + 0.28 * Math.sin(x * 0.0072 + s.t * (0.8 + i * 0.3) + i * 1.7) + a.level * 0.35;
            g.globalAlpha = clamp(glow, 0.05, 1);
            // Columns touch but never overlap: overlaps would add up into stripes.
            g.drawImage(strips[i], x, y - tall, step, tall);
          }
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        g.drawImage(land, 0, 0);
      },
    };
  };

  // ---- Living sky ----------------------------------------------------------
  factories.sky = function () {
    let w = 0;
    let h = 0;
    let stars = [];
    let clouds = [];
    let drops = [];
    let flakes = [];
    let flash = 0;
    let nextFlash = 4;
    const rand = seeded(11);

    function hills(g, palette, light) {
      const layers = [
        [0.74, 0.12, 2.1, 900, '#3d5a73'],
        [0.84, 0.1, 5.3, 1300, '#263f52'],
        [0.95, 0.08, 8.8, 1900, '#13232f'],
      ];
      for (const [base, height, seed, scale, colour] of layers) {
        mountainPath(g, w, h, h * base, h * height, seed, scale / Math.max(w, 1));
        // Hills pick up the colour of the sky near the horizon, and get darker at night.
        g.fillStyle = mixHex(mixHex(colour, palette.bottom, 0.25), '#03060c', 1 - light);
        g.fill();
      }
    }

    return {
      resize(width, height) {
        w = width;
        h = height;
        stars = Array.from({ length: Math.round((w * h) / 4500) }, () => ({
          x: rand() * w,
          y: rand() * h * 0.7,
          r: rand() < 0.12 ? 1.5 : 0.8,
          phase: rand() * TAU,
        }));
        clouds = Array.from({ length: 16 }, (_, i) => ({
          x: rand() * w * 1.4 - w * 0.2,
          y: h * (0.06 + rand() * 0.42),
          size: (0.6 + rand() * 0.9) * Math.max(60, w * 0.07),
          speed: 4 + rand() * 10,
          order: i / 16,
        }));
        drops = Array.from({ length: 420 }, () => ({ x: rand() * w, y: rand() * h, v: 0.8 + rand() * 0.6 }));
        flakes = Array.from({ length: 260 }, () => ({ x: rand() * w, y: rand() * h, r: 1 + rand() * 2.2, v: 0.4 + rand() * 0.8, p: rand() * TAU }));
      },
      draw(g, s) {
        const state = skyState(s.now, s.sun?.sunrise, s.sun?.sunset);
        const fx = weatherEffects(s.weather?.sky);
        const palette = skyPalette(state.altitude);
        // Clouds grey the sky out.
        const grey = state.altitude > 0 ? '#7d8796' : '#191c24';
        const top = mixHex(palette.top, grey, fx.clouds * 0.65);
        const bottom = mixHex(palette.bottom, grey, fx.clouds * 0.55);
        const light = clamp(0.25 + state.altitude * 0.9, 0.08, 1) * (1 - fx.clouds * 0.35);

        const sky = g.createLinearGradient(0, 0, 0, h * 0.85);
        sky.addColorStop(0, top);
        sky.addColorStop(1, bottom);
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);

        // Stars come out as the sun goes down (fewer behind clouds).
        const starAlpha = clamp(-state.altitude * 2.5, 0, 1) * (1 - fx.clouds);
        if (starAlpha > 0.01) {
          g.fillStyle = '#ffffff';
          for (const star of stars) {
            g.globalAlpha = starAlpha * (0.45 + 0.55 * Math.sin(s.t * 1.3 + star.phase) ** 2);
            g.fillRect(star.x, star.y, star.r, star.r);
          }
          g.globalAlpha = 1;
        }

        // The sun by day, the moon by night, both along an arc.
        const x = w * (0.08 + 0.84 * state.progress);
        const y = h * 0.8 - Math.abs(state.altitude) * h * 0.62;
        const r = Math.max(14, Math.min(w, h) * 0.045);
        const hidden = fx.clouds * 0.8;
        if (state.isDay) {
          const warm = mixHex('#fff4d6', '#ff8a3d', clamp(1 - state.altitude * 3, 0, 1));
          const halo = g.createRadialGradient(x, y, 0, x, y, r * 7);
          halo.addColorStop(0, rgba(warm, 0.55 * (1 - hidden)));
          halo.addColorStop(1, rgba(warm, 0));
          g.fillStyle = halo;
          g.fillRect(x - r * 7, y - r * 7, r * 14, r * 14);
          g.fillStyle = rgba(warm, 1 - hidden);
          g.beginPath();
          g.arc(x, y, r, 0, TAU);
          g.fill();
        } else {
          const halo = g.createRadialGradient(x, y, 0, x, y, r * 5);
          halo.addColorStop(0, rgba('#cfd8ff', 0.25 * (1 - hidden)));
          halo.addColorStop(1, rgba('#cfd8ff', 0));
          g.fillStyle = halo;
          g.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
          g.fillStyle = rgba('#eef1ff', 0.95 * (1 - hidden));
          g.beginPath();
          g.arc(x, y, r * 0.8, 0, TAU);
          g.fill();
          // A crescent: shade part of the moon (only inside the moon).
          g.save();
          g.beginPath();
          g.arc(x, y, r * 0.8, 0, TAU);
          g.clip();
          g.fillStyle = top;
          g.globalAlpha = 0.85 * (1 - hidden);
          g.beginPath();
          g.arc(x + r * 0.35, y - r * 0.2, r * 0.75, 0, TAU);
          g.fill();
          g.restore();
        }

        // Clouds: soft puffs that drift across.
        const count = Math.round(fx.clouds * clouds.length);
        const cloudColour = mixHex(state.altitude > 0 ? '#ffffff' : '#3a4152', '#565d6b', fx.rain * 0.6);
        for (let i = 0; i < count; i++) {
          const c = clouds[i];
          c.x += c.speed * s.dt;
          if (c.x - c.size * 2 > w) c.x = -c.size * 2;
          // All the puffs in one shape, filled once, so overlaps don't show.
          g.fillStyle = rgba(cloudColour, 0.32 + 0.4 * fx.clouds);
          g.beginPath();
          for (let k = 0; k < 5; k++) {
            const px = c.x + (k - 2) * c.size * 0.42;
            const py = c.y - Math.sin((k / 4) * Math.PI) * c.size * 0.35;
            const pr = c.size * (0.45 + 0.15 * Math.sin(k * 1.7));
            g.moveTo(px + pr, py);
            g.arc(px, py, pr, 0, TAU);
          }
          g.rect(c.x - c.size * 0.85, c.y - c.size * 0.1, c.size * 1.7, c.size * 0.4);
          g.fill('nonzero');
        }

        // Lightning: the whole sky flashes now and then.
        if (fx.storm) {
          nextFlash -= s.dt;
          if (nextFlash <= 0) {
            flash = 1;
            nextFlash = 3 + rand() * 7;
          }
        }
        if (flash > 0.01) {
          g.fillStyle = rgba('#dfe8ff', flash * 0.55);
          g.fillRect(0, 0, w, h);
          flash *= Math.pow(0.02, s.dt); // fades out in about a second
        }

        hills(g, { bottom }, light);

        // Rain: slanted streaks.
        if (fx.rain > 0) {
          const n = Math.round(drops.length * fx.rain);
          g.strokeStyle = rgba('#c9d6ea', 0.35);
          g.lineWidth = 1;
          g.beginPath();
          for (let i = 0; i < n; i++) {
            const d = drops[i];
            d.y += h * 1.1 * d.v * s.dt;
            d.x -= h * 0.2 * d.v * s.dt;
            if (d.y > h) {
              d.y = -20;
              d.x = rand() * w * 1.2;
            }
            g.moveTo(d.x, d.y);
            g.lineTo(d.x - 3, d.y + 16 * d.v);
          }
          g.stroke();
        }
        // Snow: flakes that sway as they fall.
        if (fx.snow > 0) {
          g.fillStyle = rgba('#ffffff', 0.85);
          for (const f of flakes) {
            f.y += h * 0.08 * f.v * s.dt;
            f.x += Math.sin(s.t * 0.8 + f.p) * 12 * s.dt;
            if (f.y > h) {
              f.y = -5;
              f.x = rand() * w;
            }
            g.beginPath();
            g.arc(f.x, f.y, f.r, 0, TAU);
            g.fill();
          }
        }
        // Fog: pale bands drifting low over the hills.
        if (fx.fog > 0) {
          const fogColour = state.altitude > 0 ? '#e6eaf0' : '#6b7383';
          for (let i = 0; i < 3; i++) {
            const y0 = h * (0.62 + i * 0.12) + Math.sin(s.t * 0.1 + i) * 10;
            const band = g.createLinearGradient(0, y0 - h * 0.12, 0, y0 + h * 0.12);
            band.addColorStop(0, rgba(fogColour, 0));
            band.addColorStop(0.5, rgba(fogColour, 0.35 * fx.fog));
            band.addColorStop(1, rgba(fogColour, 0));
            g.fillStyle = band;
            g.fillRect(0, y0 - h * 0.12, w, h * 0.24);
          }
        }
      },
    };
  };

  // ---- Pulse ---------------------------------------------------------------
  factories.pulse = function () {
    let w = 0;
    let h = 0;
    const BARS = 120;
    const heights = new Float32Array(BARS);
    let particles = [];
    let colours = [];
    let colourKey = '';
    let sprite = null;
    const rand = seeded(5);

    return {
      resize(width, height) {
        w = width;
        h = height;
      },
      draw(g, s) {
        const a = s.audio;
        if (colourKey !== s.accent) {
          colourKey = s.accent;
          // Colours sweep round the ring: accent -> a neighbour hue -> back.
          colours = Array.from({ length: BARS }, (_, i) =>
            shiftHue(s.accent, Math.sin((i / BARS) * TAU) * 45, 0.05)
          );
          sprite = glowSprite(shiftHue(s.accent, 20, 0.15), 48);
        }
        const cx = w / 2;
        const cy = h / 2;
        const unit = Math.min(w, h);

        const bg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.75);
        bg.addColorStop(0, mixHex('#0b0b14', s.accent, 0.22 + a.bass * 0.2));
        bg.addColorStop(0.5, mixHex('#07070c', s.accent, 0.06));
        bg.addColorStop(1, '#030306');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);

        // Faint rings, like ripples.
        g.strokeStyle = rgba(s.accent, 0.06);
        g.lineWidth = 1;
        for (let i = 1; i <= 4; i++) {
          const rr = unit * (0.18 + i * 0.09) + fract(s.t * 0.05 + i * 0.25) * unit * 0.09;
          g.beginPath();
          g.arc(cx, cy, rr, 0, TAU);
          g.stroke();
        }

        // With music, bars follow the spectrum. Without it, they breathe gently.
        const spectrum = a.spectrum;
        const hasMusic = a.level > 0.02 && spectrum && spectrum.length;
        const radius = unit * 0.17 * (1 + a.bass * 0.12);
        const rotate = s.t * 0.04;
        g.globalCompositeOperation = 'lighter';
        g.lineCap = 'round';
        const width = ((TAU * radius) / BARS) * 0.5;
        for (let i = 0; i < BARS; i++) {
          // Mirror the spectrum so low notes sit at the top and bottom.
          const half = i < BARS / 2 ? i : BARS - 1 - i;
          let target;
          if (hasMusic) {
            const bin = Math.floor((half / (BARS / 2)) * spectrum.length * 0.7);
            target = spectrum[bin] * 0.9 + a.level * 0.15;
          } else {
            target = 0.18 + 0.1 * Math.sin(i * 0.31 + s.t * 1.7) + 0.08 * Math.sin(i * 0.13 - s.t * 1.1);
          }
          heights[i] = lerp(heights[i], target, clamp(s.dt * 14, 0, 1));
          const len = unit * 0.02 + heights[i] * unit * 0.2;
          const angle = rotate + (i / BARS) * TAU;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const x1 = cx + cos * radius;
          const y1 = cy + sin * radius;
          const x2 = cx + cos * (radius + len);
          const y2 = cy + sin * (radius + len);
          // A wide faint stroke for the glow, a thin bright one on top.
          g.strokeStyle = rgba(colours[i], 0.18);
          g.lineWidth = width * 2.6;
          g.beginPath();
          g.moveTo(x1, y1);
          g.lineTo(x2, y2);
          g.stroke();
          g.strokeStyle = rgba(colours[i], 0.9);
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(x1, y1);
          g.lineTo(x2, y2);
          g.stroke();
        }

        // Glow in the middle.
        const core = g.createRadialGradient(cx, cy, 0, cx, cy, radius * 0.95);
        core.addColorStop(0, rgba(s.accent, 0.28 + a.level * 0.5));
        core.addColorStop(1, rgba(s.accent, 0));
        g.fillStyle = core;
        g.beginPath();
        g.arc(cx, cy, radius * 0.95, 0, TAU);
        g.fill();

        // Sparks fly out on each beat (and now and then when it's quiet).
        if (a.beat || (!hasMusic && rand() < s.dt * 0.6)) {
          for (let k = 0; k < (a.beat ? 26 : 6); k++) {
            const angle = rand() * TAU;
            particles.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius, vx: Math.cos(angle), vy: Math.sin(angle), life: 1, speed: unit * (0.1 + rand() * 0.25) });
          }
        }
        particles = particles.filter((p) => p.life > 0);
        for (const p of particles) {
          p.x += p.vx * p.speed * s.dt;
          p.y += p.vy * p.speed * s.dt;
          p.life -= s.dt * 0.7;
          g.globalAlpha = clamp(p.life, 0, 1);
          const size = 14 * (0.5 + p.life) * (unit / 700);
          g.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      },
    };
  };

  // ---- Neon drive -----------------------------------------------------------
  factories.neon = function () {
    let w = 0;
    let h = 0;
    let stars = [];
    let hills = null;
    let hillsKey = '';
    const rand = seeded(3);

    return {
      resize(width, height) {
        w = width;
        h = height;
        hillsKey = '';
        stars = Array.from({ length: 90 }, () => ({ x: rand() * w, y: rand() * h * 0.45, r: rand() < 0.2 ? 1.5 : 0.9 }));
      },
      draw(g, s) {
        const a = s.audio;
        const horizon = h * 0.6;
        const glow = s.accent;
        const hot = '#ff2a6d';

        const sky = g.createLinearGradient(0, 0, 0, horizon);
        sky.addColorStop(0, '#07021a');
        sky.addColorStop(0.55, '#260a46');
        sky.addColorStop(1, mixHex(hot, glow, 0.25));
        g.fillStyle = sky;
        g.fillRect(0, 0, w, horizon);
        g.fillStyle = 'rgba(255, 255, 255, 0.7)';
        for (const star of stars) g.fillRect(star.x, star.y, star.r, star.r);

        // A big striped sun sinking into the horizon.
        const r = h * 0.24 * (1 + a.bass * 0.05);
        const sx = w / 2;
        const sy = horizon - r * 0.35;
        const halo = g.createRadialGradient(sx, sy, r * 0.6, sx, sy, r * 2.2);
        halo.addColorStop(0, rgba(hot, 0.35 + a.level * 0.3));
        halo.addColorStop(1, rgba(hot, 0));
        g.fillStyle = halo;
        g.fillRect(sx - r * 2.2, sy - r * 2.2, r * 4.4, r * 4.4);
        const sun = g.createLinearGradient(0, sy - r, 0, sy + r);
        sun.addColorStop(0, '#ffe27a');
        sun.addColorStop(0.55, '#ff8a5c');
        sun.addColorStop(1, mixHex(hot, glow, 0.3));
        g.save();
        g.beginPath();
        g.arc(sx, sy, r, 0, TAU);
        g.clip();
        g.fillStyle = sun;
        g.fillRect(sx - r, sy - r, r * 2, r * 2);
        // Gaps in the sun, wider near the bottom, sliding slowly down.
        g.fillStyle = sky;
        for (let i = 0; i < 7; i++) {
          const k = fract(i / 7 + s.t * 0.03);
          const y = sy + k * r;
          g.fillRect(sx - r, y, r * 2, 1 + k * r * 0.09);
        }
        g.restore();

        // Purple hills with glowing edges (drawn once per colour).
        if (hillsKey !== glow) {
          hillsKey = glow;
          hills = makeCanvas(w, Math.ceil(horizon) + 2);
          const hg = hills.getContext('2d');
          mountainPath(hg, w, horizon + 2, horizon + 2, h * 0.13, 2.4, 1400 / Math.max(w, 1));
          hg.fillStyle = '#12042a';
          hg.fill();
          hg.strokeStyle = rgba(glow, 0.8);
          hg.lineWidth = 1.5;
          hg.stroke();
        }
        g.drawImage(hills, 0, 0);

        // The floor and its grid rushing towards you.
        g.fillStyle = '#06010f';
        g.fillRect(0, horizon, w, h - horizon);
        const bright = 0.55 + a.bass * 0.45;
        const depth = h - horizon;
        g.lineWidth = 1.4;
        g.strokeStyle = rgba(glow, bright);
        g.beginPath();
        const move = fract(s.t * 0.7);
        for (let j = 1; j < 40; j++) {
          const d = j - move;
          if (d < 0.5) continue;
          const y = horizon + depth / (d * 0.9);
          if (y > h) continue;
          g.moveTo(0, y);
          g.lineTo(w, y);
        }
        const lines = 22;
        for (let i = -lines; i <= lines; i++) {
          g.moveTo(w / 2 + i * w * 0.012, horizon);
          g.lineTo(w / 2 + i * w * 0.16, h);
        }
        g.stroke();
        // The same lines again, wide and faint, for a neon glow.
        g.globalAlpha = 0.18;
        g.lineWidth = 6;
        g.stroke();
        g.globalAlpha = 1;
        const fade = g.createLinearGradient(0, horizon, 0, horizon + depth * 0.35);
        fade.addColorStop(0, rgba(mixHex(hot, glow, 0.4), 0.55));
        fade.addColorStop(1, rgba('#06010f', 0));
        g.fillStyle = fade;
        g.fillRect(0, horizon, w, depth * 0.35);
      },
    };
  };

  // ---- Tide -----------------------------------------------------------------
  factories.tide = function () {
    let w = 0;
    let h = 0;
    let stars = [];
    const rand = seeded(9);

    return {
      resize(width, height) {
        w = width;
        h = height;
        stars = Array.from({ length: Math.round((w * h) / 6000) }, () => ({ x: rand() * w, y: rand() * h * 0.5, r: rand() < 0.15 ? 1.4 : 0.8, p: rand() * TAU }));
      },
      draw(g, s) {
        const a = s.audio;
        // The sky follows the real time of day, like Living sky.
        const state = skyState(s.now, s.sun?.sunrise, s.sun?.sunset);
        const palette = skyPalette(state.altitude);
        const horizon = h * 0.52;
        const sky = g.createLinearGradient(0, 0, 0, horizon);
        sky.addColorStop(0, palette.top);
        sky.addColorStop(1, palette.bottom);
        g.fillStyle = sky;
        g.fillRect(0, 0, w, horizon);
        g.fillStyle = mixHex('#04121f', palette.top, 0.3);
        g.fillRect(0, horizon, w, h - horizon);
        const night = clamp(-state.altitude * 2.5, 0, 1);
        if (night > 0.01) {
          g.fillStyle = '#ffffff';
          for (const star of stars) {
            g.globalAlpha = night * (0.4 + 0.6 * Math.sin(s.t + star.p) ** 2);
            g.fillRect(star.x, star.y, star.r, star.r);
          }
          g.globalAlpha = 1;
        }

        // Moon (or sun) low over the sea, and its shimmering path on the water.
        const mx = w * 0.68;
        const my = horizon - h * 0.18;
        const mr = Math.min(w, h) * 0.05;
        const disc = state.isDay ? '#fff1cf' : '#eef1ff';
        const halo = g.createRadialGradient(mx, my, 0, mx, my, mr * 6);
        halo.addColorStop(0, rgba(disc, 0.35));
        halo.addColorStop(1, rgba(disc, 0));
        g.fillStyle = halo;
        g.fillRect(mx - mr * 6, my - mr * 6, mr * 12, mr * 12);
        g.fillStyle = disc;
        g.beginPath();
        g.arc(mx, my, mr, 0, TAU);
        g.fill();

        // Wave layers, back to front. Each is a row of added-up sine waves.
        const deep = mixHex(mixHex('#04121f', s.accent, 0.12), palette.top, 0.25);
        const near = mixHex('#0e3a52', palette.bottom, 0.2);
        const layers = 7;
        for (let L = 0; L < layers; L++) {
          const k = L / (layers - 1);
          const y0 = horizon + (h - horizon) * (k * k * 0.9 + 0.02);
          const amp = (2 + k * h * 0.03) * (1 + a.bass * 1.4);
          const freq = 0.012 / (0.4 + k);
          const speed = 0.4 + k * 0.5;
          g.beginPath();
          g.moveTo(0, h);
          for (let x = 0; x <= w + 10; x += 10) {
            const y = y0 + amp * (Math.sin(x * freq + s.t * speed + L * 1.3) + 0.45 * Math.sin(x * freq * 2.3 - s.t * speed * 1.4 + L));
            g.lineTo(x, y);
          }
          g.lineTo(w, h);
          g.closePath();
          g.fillStyle = mixHex(deep, near, k);
          g.fill();
          g.strokeStyle = rgba('#bfe3ff', 0.06 + k * 0.05);
          g.lineWidth = 1;
          g.stroke();

          // The moon's path: short bright dashes that sparkle.
          g.fillStyle = rgba(disc, 0.25 + 0.2 * a.level);
          for (let n = 0; n < 4; n++) {
            const flick = Math.sin(s.t * 3 + L * 2.1 + n * 1.7);
            if (flick < 0.2) continue;
            const spread = mr * (1 + k * 6);
            const dx = Math.sin(L * 12.9 + n * 78.2) * spread;
            g.fillRect(mx + dx - spread * 0.3, y0 + 2, spread * 0.6 * flick, 1.5);
          }
        }
      },
    };
  };

  // ---- Fireflies -------------------------------------------------------------
  factories.fireflies = function () {
    let w = 0;
    let h = 0;
    let forest = null;
    let flies = [];
    let sprite = null;
    let spriteKey = '';
    const rand = seeded(21);

    function tree(g, x, base, height) {
      const width = height * 0.32;
      for (let i = 0; i < 4; i++) {
        const top = base - height * (0.35 + i * 0.2);
        const spread = width * (1 - i * 0.2);
        g.beginPath();
        g.moveTo(x, top - height * 0.18);
        g.lineTo(x - spread, top + height * 0.16);
        g.lineTo(x + spread, top + height * 0.16);
        g.closePath();
        g.fill();
      }
      g.fillRect(x - width * 0.06, base - height * 0.3, width * 0.12, height * 0.3);
    }

    return {
      resize(width, height) {
        w = width;
        h = height;
        forest = makeCanvas(w, h);
        const g = forest.getContext('2d');
        const r = seeded(4);
        g.fillStyle = '#0a241e';
        for (let x = -20; x < w + 40; x += 28 + r() * 30) tree(g, x, h * 0.86, h * (0.22 + r() * 0.12));
        g.fillRect(0, h * 0.86, w, h * 0.14);
        g.fillStyle = '#03100c';
        for (let x = -30; x < w + 60; x += 50 + r() * 70) tree(g, x, h * 1.02, h * (0.3 + r() * 0.18));
        g.fillRect(0, h * 0.94, w, h * 0.06);
        flies = Array.from({ length: 130 }, () => ({
          x: rand() * w,
          y: h * (0.25 + rand() * 0.7),
          heading: rand() * TAU,
          p: rand() * TAU,
          rate: 0.6 + rand() * 1.4,
          size: 0.6 + rand() * 0.8,
          speed: (8 + rand() * 18) * (h / 900),
        }));
      },
      draw(g, s) {
        const a = s.audio;
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#020a10');
        sky.addColorStop(0.55, '#06201c');
        sky.addColorStop(1, '#0a2a20');
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);
        const moon = g.createRadialGradient(w * 0.2, h * 0.18, 0, w * 0.2, h * 0.18, h * 0.5);
        moon.addColorStop(0, 'rgba(200, 230, 210, 0.16)');
        moon.addColorStop(1, 'rgba(200, 230, 210, 0)');
        g.fillStyle = moon;
        g.fillRect(0, 0, w, h);
        g.drawImage(forest, 0, 0);

        const colour = mixHex('#ffd56b', s.accent, 0.35);
        if (colour !== spriteKey) {
          spriteKey = colour;
          sprite = glowSprite(colour, 64);
        }
        g.globalCompositeOperation = 'lighter';
        for (const f of flies) {
          // Wander: turn a little left or right, smoothly.
          f.heading += Math.sin(s.t * 0.7 + f.p * 3) * s.dt * 1.4;
          f.x += Math.cos(f.heading) * f.speed * s.dt * (1 + a.level);
          f.y += Math.sin(f.heading) * f.speed * 0.6 * s.dt;
          if (f.x < -20) f.x = w + 20;
          if (f.x > w + 20) f.x = -20;
          if (f.y < h * 0.15) f.heading = Math.abs(f.heading) % Math.PI;
          if (f.y > h * 0.98) f.heading = -Math.abs(f.heading) % Math.PI;
          const blink = Math.max(0, Math.sin(s.t * f.rate + f.p)) ** 3;
          const glow = clamp(0.15 + blink * 0.85 + a.bass * 0.4, 0, 1);
          const size = (10 + 26 * glow) * f.size * (1 + a.beat * 0.4) * (h / 900);
          g.globalAlpha = glow;
          g.drawImage(sprite, f.x - size / 2, f.y - size / 2, size, size);
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      },
    };
  };

  // ---- Silk -----------------------------------------------------------------
  factories.silk = function () {
    let w = 0;
    let h = 0;
    const blobs = Array.from({ length: 5 }, (_, i) => ({
      a: 0.05 + i * 0.013,
      b: 0.04 + ((i * 7) % 5) * 0.011,
      c: 0.07 + i * 0.01,
      p: i * 1.9,
      q: i * 2.7,
      hue: [0, 45, -50, 160, 95][i],
    }));
    return {
      resize(width, height) {
        w = width;
        h = height;
      },
      draw(g, s) {
        const light = s.mode === 'light';
        g.fillStyle = light ? '#f4f1ec' : '#07070b';
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = light ? 'multiply' : 'lighter';
        const big = Math.max(w, h);
        for (const b of blobs) {
          const x = w * (0.5 + 0.4 * Math.sin(s.t * b.a + b.p));
          const y = h * (0.5 + 0.38 * Math.cos(s.t * b.b + b.q));
          const r = big * (0.32 + 0.1 * Math.sin(s.t * b.c + b.p)) * (1 + s.audio.level * 0.15);
          const colour = shiftHue(s.accent, b.hue, light ? 0.2 : -0.05);
          const grad = g.createRadialGradient(x, y, 0, x, y, r);
          grad.addColorStop(0, rgba(colour, light ? 0.55 : 0.5));
          grad.addColorStop(1, rgba(colour, 0));
          g.fillStyle = grad;
          g.fillRect(x - r, y - r, r * 2, r * 2);
        }
        g.globalCompositeOperation = 'source-over';
        // A soft dark edge (a "vignette") keeps desktop icons readable.
        const v = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, big * 0.75);
        v.addColorStop(0, 'rgba(0, 0, 0, 0)');
        v.addColorStop(1, light ? 'rgba(0, 0, 0, 0.08)' : 'rgba(0, 0, 0, 0.45)');
        g.fillStyle = v;
        g.fillRect(0, 0, w, h);
      },
    };
  };

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  const SILENT = Object.freeze({ level: 0, bass: 0, mid: 0, high: 0, beat: 0, spectrum: null });

  function create(id) {
    const factory = factories[id] || factories.aurora;
    return factory();
  }

  const api = {
    ids: Object.keys(factories),
    create,
    SILENT,
    skyState,
    skyPalette,
    weatherEffects,
    mixHex,
    shiftHue,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DeskForgeScenes = api;
})(typeof window !== 'undefined' ? window : globalThis);
