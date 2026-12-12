// scenes.js
// ---------
// Startup scenes: one click opens a set of apps and lays them out in snap
// zones ("Study": browser on the left, notes on the right).
//
// This file holds the parts that don't need Electron, so they can be
// tested: checking saved scenes, and working out which open window belongs
// to which app.

const path = require('path');

const MAX_SCENES = 20;
const MAX_APPS = 8;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim().length > 0 && v.length < 2000;

// The program name Windows reports for an app, e.g.
//   C:\Program Files\Mozilla Firefox\firefox.exe -> "firefox"
// Links (https://...) have none: we can't tell which browser window is theirs.
function exeNameFor(target) {
  if (!isText(target) || /^[a-z][a-z0-9+.-]*:\/\//i.test(target)) return null;
  const base = path.win32.basename(target.trim());
  return base.replace(/\.(exe|lnk|bat|cmd)$/i, '').toLowerCase() || null;
}

// A scene from settings.json, checked and cleaned up (or null if unusable).
// `layoutIds` are the snap layouts that exist.
function normalizeScene(scene, layoutIds) {
  if (!isObject(scene) || !isText(scene.id)) return null;
  const layout = layoutIds.includes(scene.layout) ? scene.layout : layoutIds[0];
  const apps = (Array.isArray(scene.apps) ? scene.apps : [])
    .filter((app) => isObject(app) && isText(app.target))
    .slice(0, MAX_APPS)
    .map((app) => ({
      name: (isText(app.name) ? app.name : path.win32.basename(app.target)).slice(0, 60),
      target: app.target.trim(),
      // Which zone of the layout (counting from 0), or -1 to leave it where it opens.
      zone: Number.isInteger(app.zone) && app.zone >= -1 && app.zone < 8 ? app.zone : -1,
    }));
  return {
    id: scene.id.slice(0, 60),
    name: (isText(scene.name) ? scene.name.trim() : 'My scene').slice(0, 40),
    layout,
    apps,
  };
}

function normalizeScenes(scenes, layoutIds) {
  if (!Array.isArray(scenes)) return [];
  const seen = new Set();
  return scenes
    .map((scene) => normalizeScene(scene, layoutIds))
    .filter((scene) => scene && !seen.has(scene.id) && seen.add(scene.id))
    .slice(0, MAX_SCENES);
}

// Find the window that belongs to `app` among `windows` (from the window
// helper). Windows already claimed by another app in the scene are skipped.
// A window that wasn't open before the scene started (`before` = set of ids)
// is preferred, so a freshly opened app wins over an old one.
function findWindowFor(app, windows, { before = new Set(), claimed = new Set() } = {}) {
  const exe = exeNameFor(app.exeHint || app.target);
  if (!exe) return null;
  const mine = windows.filter(
    (w) => (w.exe || '').toLowerCase() === exe && !claimed.has(w.id) && !w.minimized
  );
  return mine.find((w) => !before.has(w.id)) || mine[0] || null;
}

module.exports = { MAX_SCENES, MAX_APPS, exeNameFor, normalizeScene, normalizeScenes, findWindowFor };
