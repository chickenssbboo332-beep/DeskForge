// data-services.js
// ----------------
// The information widgets show: weather, sunrise/sunset and system stats.
//
// Widgets never fetch this themselves. They ask the main process through
// `window.deskforge` (see src/preload/preload.js), and the functions here
// do the work. That keeps widgets as simple HTML files and means ten
// widgets showing the weather still only make one web request.
//
// Weather comes from Open-Meteo (https://open-meteo.com), which is free
// and needs no API key, so DeskForge works straight after you download it.

const os = require('os');
const fs = require('fs');

// Give up on a web request after 10 seconds, so a slow network can't leave
// a widget waiting forever.
const REQUEST_TIMEOUT_MS = 10000;

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

// ---------------------------------------------------------------------------
// Finding a city
// ---------------------------------------------------------------------------

// Turn a city name like "Mumbai" into coordinates.
async function findCity(name) {
  const cleanName = String(name || '').trim().slice(0, 100);
  if (!cleanName) throw new Error('Type the name of a city first');
  const url =
    'https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' +
    encodeURIComponent(cleanName);
  const data = await getJson(url);
  const place = data.results && data.results[0];
  if (!place) throw new Error(`Could not find a city called "${cleanName}"`);
  return {
    city: [place.name, place.country].filter(Boolean).join(', '),
    latitude: place.latitude,
    longitude: place.longitude,
  };
}

// ---------------------------------------------------------------------------
// Weather (with sunrise and sunset)
// ---------------------------------------------------------------------------

// Open-Meteo describes the sky with a number called a "WMO weather code".
// This turns those numbers into words, an emoji, and a simple "sky" name
// that widgets can use to draw their own icon.
const WEATHER_CODES = {
  0: ['Clear sky', '☀️', 'clear'],
  1: ['Mostly clear', '🌤️', 'mostly-clear'],
  2: ['Partly cloudy', '⛅', 'partly-cloudy'],
  3: ['Cloudy', '☁️', 'cloudy'],
  45: ['Fog', '🌫️', 'fog'],
  48: ['Freezing fog', '🌫️', 'fog'],
  51: ['Light drizzle', '🌦️', 'drizzle'],
  53: ['Drizzle', '🌦️', 'drizzle'],
  55: ['Heavy drizzle', '🌧️', 'rain'],
  61: ['Light rain', '🌦️', 'drizzle'],
  63: ['Rain', '🌧️', 'rain'],
  65: ['Heavy rain', '🌧️', 'rain'],
  71: ['Light snow', '🌨️', 'snow'],
  73: ['Snow', '🌨️', 'snow'],
  75: ['Heavy snow', '❄️', 'snow'],
  80: ['Rain showers', '🌦️', 'drizzle'],
  81: ['Rain showers', '🌧️', 'rain'],
  82: ['Violent showers', '⛈️', 'storm'],
  95: ['Thunderstorm', '⛈️', 'storm'],
  96: ['Thunderstorm with hail', '⛈️', 'storm'],
  99: ['Thunderstorm with hail', '⛈️', 'storm'],
};

// Remember the last answer for 15 minutes so we don't ask too often.
let weatherCache = { key: '', time: 0, data: null };
const FIFTEEN_MINUTES = 15 * 60 * 1000;

async function getWeather(location, unit = 'celsius') {
  const key = `${location.latitude},${location.longitude},${unit}`;
  if (weatherCache.key === key && Date.now() - weatherCache.time < FIFTEEN_MINUTES) {
    return weatherCache.data;
  }

  const params = new URLSearchParams({
    latitude: location.latitude,
    longitude: location.longitude,
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day',
    daily: 'temperature_2m_max,temperature_2m_min,sunrise,sunset',
    temperature_unit: unit,
    // "auto" means "today" is today in that city. Times come back as Unix
    // timestamps (seconds since 1970), which mean the same moment in every
    // time zone, so sunrise/sunset are right even if your PC's clock is set
    // to a different zone from the city.
    timezone: 'auto',
    timeformat: 'unixtime',
    forecast_days: '1',
  });
  const raw = await getJson(`https://api.open-meteo.com/v1/forecast?${params}`);
  return parseWeather(raw, location, unit, key);
}

// Turn Open-Meteo's answer into the simple object widgets get.
// Kept separate from the request so the tests can check it with sample data.
function parseWeather(raw, location, unit, cacheKey) {

  const [description, icon, sky] = WEATHER_CODES[raw.current.weather_code] || ['Unknown', '🌡️', 'unknown'];
  const data = {
    city: location.city,
    temperature: Math.round(raw.current.temperature_2m),
    feelsLike: Math.round(raw.current.apparent_temperature),
    high: Math.round(raw.daily.temperature_2m_max[0]),
    low: Math.round(raw.daily.temperature_2m_min[0]),
    windSpeed: Math.round(raw.current.wind_speed_10m),
    unit: unit === 'fahrenheit' ? '°F' : '°C',
    description,
    // One of: clear, mostly-clear, partly-cloudy, cloudy, fog, drizzle, rain,
    // snow, storm, unknown. `isDay` says whether to draw a sun or a moon.
    sky,
    isDay: Boolean(raw.current.is_day),
    icon: raw.current.is_day ? icon : icon.replace('☀️', '🌙').replace('🌤️', '🌙'),
    // Milliseconds since 1970, ready for `new Date(...)`. Near the poles
    // there may be no sunrise or sunset at all, so these can be null.
    sunrise: Number.isFinite(raw.daily.sunrise?.[0]) ? raw.daily.sunrise[0] * 1000 : null,
    sunset: Number.isFinite(raw.daily.sunset?.[0]) ? raw.daily.sunset[0] * 1000 : null,
  };

  if (cacheKey) weatherCache = { key: cacheKey, time: Date.now(), data };
  return data;
}

// ---------------------------------------------------------------------------
// System stats
// ---------------------------------------------------------------------------

// CPU usage can't be read as a single number. Instead each CPU core counts
// how many milliseconds it has spent busy and idle since the computer started.
// We compare two readings and work out what share of the time was busy.
let lastCpuTimes = readCpuTimes();

function readCpuTimes() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    for (const [type, ms] of Object.entries(cpu.times)) {
      total += ms;
      if (type === 'idle') idle += ms;
    }
  }
  return { idle, total };
}

function getCpuPercent() {
  const now = readCpuTimes();
  const idle = now.idle - lastCpuTimes.idle;
  const total = now.total - lastCpuTimes.total;
  lastCpuTimes = now;
  if (total <= 0) return 0;
  return Math.round(100 * (1 - idle / total));
}

function getDiskUsage() {
  // The main drive: C:\ on Windows, / everywhere else.
  const drive = process.platform === 'win32' ? 'C:\\' : '/';
  try {
    const stats = fs.statfsSync(drive);
    const total = stats.blocks * stats.bsize;
    const free = stats.bavail * stats.bsize;
    return { drive, usedPercent: Math.round(100 * (1 - free / total)), freeGB: +(free / 1e9).toFixed(1) };
  } catch {
    return null;
  }
}

function getSystemStats() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  return {
    cpuPercent: getCpuPercent(),
    cpuName: os.cpus()[0]?.model.trim() || 'CPU',
    cores: os.cpus().length,
    memoryPercent: Math.round(100 * (1 - freeMem / totalMem)),
    memoryUsedGB: +((totalMem - freeMem) / 1e9).toFixed(1),
    memoryTotalGB: +(totalMem / 1e9).toFixed(1),
    disk: getDiskUsage(),
    uptimeHours: +(os.uptime() / 3600).toFixed(1),
  };
}

module.exports = { findCity, getWeather, parseWeather, getSystemStats };
