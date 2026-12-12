// scene-manager.js
// ----------------
// Startup scenes: one click opens a set of apps and lays them out in the
// zones of a snap layout. Apps that are already open aren't opened again;
// their window is just moved into place.
//
// How a scene runs:
//   1. Look at which windows are open now.
//   2. Open every app that doesn't have a window yet.
//   3. Every half second, look for each app's window (by its program name)
//      and move it into its zone, for up to 20 seconds.
// Moving windows needs Windows; elsewhere the apps just open.

const path = require('path');
const crypto = require('crypto');
const { shell, screen } = require('electron');

const store = require('./settings-store');
const helper = require('./window-helper');
const { zonesFor } = require('./snap-layouts');
const { isLink, isSafeLink } = require('./validation');
const { exeNameFor, findWindowFor, MAX_SCENES } = require('./scenes');

const WAIT_MS = 20000;
const LOOK_EVERY_MS = 500;

const listScenes = () => store.get().scenes;

function saveScene(scene) {
  const scenes = [...listScenes()];
  const clean = { ...scene, id: scene.id || crypto.randomUUID() };
  const index = scenes.findIndex((s) => s.id === clean.id);
  if (index >= 0) scenes[index] = clean;
  else if (scenes.length >= MAX_SCENES) throw new Error(`You can have up to ${MAX_SCENES} scenes`);
  else scenes.push(clean);
  store.update({ scenes });
  return store.get().scenes.find((s) => s.id === clean.id);
}

function deleteScene(id) {
  store.update({ scenes: listScenes().filter((s) => s.id !== id) });
}

// A Windows shortcut (.lnk) points at the real program; its name is what
// the window helper will report.
function exeHintFor(target) {
  if (helper.isWindows && /\.lnk$/i.test(target)) {
    try {
      return shell.readShortcutLink(target).target || target;
    } catch {
      return target;
    }
  }
  return target;
}

async function open(target) {
  if (isLink(target)) {
    if (!isSafeLink(target)) throw new Error('That link is not safe to open');
    await shell.openExternal(target);
    return;
  }
  const error = await shell.openPath(target);
  if (error) throw new Error(error);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Run a scene. Returns { opened, arranged, notFound, problems } (lists of app names).
async function runScene(id) {
  const scene = listScenes().find((s) => s.id === id);
  if (!scene) throw new Error('That scene no longer exists');
  const result = { opened: [], arranged: [], notFound: [], problems: [] };

  // Zones on the screen where the mouse is (that's where you're looking).
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const zones = zonesFor(scene.layout, display.workArea, store.get().snapZones.gap);

  const apps = scene.apps.map((app) => ({ ...app, exeHint: exeHintFor(app.target) }));
  const windowsBefore = await helper.listWindows().catch(() => []);
  const before = new Set(windowsBefore.map((w) => w.id));

  // Open what isn't open yet.
  for (const app of apps) {
    const alreadyOpen = findWindowFor(app, windowsBefore);
    if (alreadyOpen) continue; // just arrange it, don't open a second copy
    try {
      await open(app.target);
      result.opened.push(app.name);
    } catch (err) {
      result.problems.push(`${app.name}: ${err.message}`);
    }
  }

  // Put each app with a zone into it, as its window appears.
  const waiting = apps.filter((app) => app.zone >= 0 && zones[app.zone] && exeNameFor(app.exeHint));
  if (!helper.isWindows || !waiting.length) return result;
  const claimed = new Set();
  const deadline = Date.now() + WAIT_MS;
  while (waiting.length && Date.now() < deadline) {
    const windows = await helper.listWindows().catch(() => []);
    for (const app of [...waiting]) {
      const win = findWindowFor(app, windows, { before, claimed });
      if (!win) continue;
      claimed.add(win.id);
      waiting.splice(waiting.indexOf(app), 1);
      // Give a brand-new window a moment to finish appearing before moving it.
      if (!before.has(win.id)) await sleep(400);
      try {
        await helper.moveWindow(win.id, helper.toScreen(zones[app.zone]));
        result.arranged.push(app.name);
      } catch (err) {
        result.problems.push(`${app.name}: ${err.message}`);
      }
    }
    if (waiting.length) await sleep(LOOK_EVERY_MS);
  }
  result.notFound.push(...waiting.map((app) => app.name));
  return result;
}

// What to call a picked file in a scene.
const nameFor = (file) => path.win32.basename(file).replace(/\.(exe|lnk|url|bat|cmd)$/i, '');

module.exports = { listScenes, saveScene, deleteScene, runScene, nameFor };
