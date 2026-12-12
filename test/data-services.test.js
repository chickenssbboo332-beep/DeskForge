// Tests for data-services.js. Web requests are replaced with fake answers,
// so these tests don't need the internet (and don't prove Open-Meteo is up).

const test = require('node:test');
const assert = require('node:assert/strict');

const data = require('../src/main/data-services');

// A shortened real answer from Open-Meteo (timeformat=unixtime).
const SAMPLE = {
  current: { temperature_2m: 7.4, apparent_temperature: 4.2, weather_code: 2, wind_speed_10m: 13.1, is_day: 1 },
  daily: { temperature_2m_max: [9.2], temperature_2m_min: [2.6], sunrise: [1797062280], sunset: [1797090660] },
};
const LONDON = { city: 'London', latitude: 51.5, longitude: -0.12 };

function fakeFetch(handler) {
  const original = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    return handler(String(url));
  };
  return { calls, restore: () => (global.fetch = original) };
}
const jsonResponse = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

test('weather: Open-Meteo answers become a simple object', () => {
  const weather = data.parseWeather(SAMPLE, LONDON, 'celsius');
  assert.equal(weather.city, 'London');
  assert.equal(weather.temperature, 7);
  assert.equal(weather.feelsLike, 4);
  assert.equal(weather.high, 9);
  assert.equal(weather.low, 3);
  assert.equal(weather.unit, '°C');
  assert.equal(weather.description, 'Partly cloudy');
  assert.equal(weather.icon, '⛅');
  assert.equal(weather.sunrise, 1797062280 * 1000, 'sunrise is in milliseconds');
});

test('weather: night icons and unknown codes', () => {
  const night = data.parseWeather({ ...SAMPLE, current: { ...SAMPLE.current, weather_code: 0, is_day: 0 } }, LONDON, 'fahrenheit');
  assert.equal(night.icon, '🌙');
  assert.equal(night.unit, '°F');
  const odd = data.parseWeather({ ...SAMPLE, current: { ...SAMPLE.current, weather_code: 12345 } }, LONDON, 'celsius');
  assert.equal(odd.description, 'Unknown');
});

test('weather: no sunrise/sunset (polar night) gives null, not a crash', () => {
  const polar = data.parseWeather({ ...SAMPLE, daily: { ...SAMPLE.daily, sunrise: [null], sunset: [null] } }, LONDON, 'celsius');
  assert.equal(polar.sunrise, null);
  assert.equal(polar.sunset, null);
});

test('weather: asks for unix times and caches the answer', async () => {
  const fake = fakeFetch(() => jsonResponse(SAMPLE));
  try {
    const place = { city: 'Test', latitude: 10, longitude: 20 };
    await data.getWeather(place, 'celsius');
    await data.getWeather(place, 'celsius');
    assert.equal(fake.calls.length, 1, 'second call comes from the cache');
    assert.match(fake.calls[0], /timeformat=unixtime/);
    await data.getWeather(place, 'fahrenheit');
    assert.equal(fake.calls.length, 2, 'a different unit is a new request');
  } finally {
    fake.restore();
  }
});

test('weather: a failed request throws a clear error', async () => {
  const fake = fakeFetch(() => jsonResponse({}, 503));
  try {
    await assert.rejects(data.getWeather({ city: 'X', latitude: 1, longitude: 2 }, 'celsius'), /503/);
  } finally {
    fake.restore();
  }
});

test('city search: finds a city and refuses empty or unknown names', async () => {
  const fake = fakeFetch((url) =>
    url.includes('Atlantis')
      ? jsonResponse({})
      : jsonResponse({ results: [{ name: 'Mumbai', country: 'India', latitude: 19.07, longitude: 72.88 }] })
  );
  try {
    assert.deepEqual(await data.findCity('Mumbai'), { city: 'Mumbai, India', latitude: 19.07, longitude: 72.88 });
    await assert.rejects(data.findCity('Atlantis'), /Could not find/);
    await assert.rejects(data.findCity('   '), /Type the name/);
    assert.equal(fake.calls.length, 2, 'an empty name never reaches the network');
  } finally {
    fake.restore();
  }
});

test('system stats are numbers in sensible ranges', () => {
  data.getSystemStats();
  const stats = data.getSystemStats();
  for (const key of ['cpuPercent', 'memoryPercent']) {
    assert.ok(stats[key] >= 0 && stats[key] <= 100, `${key} = ${stats[key]}`);
  }
  assert.ok(stats.memoryTotalGB > 0);
  assert.ok(stats.cores >= 1);
  if (stats.disk) assert.ok(stats.disk.usedPercent >= 0 && stats.disk.usedPercent <= 100);
});

test('weather: a simple sky name for drawing icons', () => {
  const { parseWeather } = require('../src/main/data-services');
  const base = {
    current: { temperature_2m: 10, apparent_temperature: 8, weather_code: 63, wind_speed_10m: 5, is_day: 0 },
    daily: { temperature_2m_max: [12], temperature_2m_min: [6], sunrise: [1765526400], sunset: [1765555200] },
  };
  const rain = parseWeather(base, { city: 'X' }, 'celsius', 'k');
  assert.equal(rain.sky, 'rain');
  assert.equal(rain.isDay, false);
  const odd = parseWeather({ ...base, current: { ...base.current, weather_code: 7 } }, { city: 'X' }, 'celsius', 'k2');
  assert.equal(odd.sky, 'unknown');
});
