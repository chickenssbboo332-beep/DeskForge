// pack-manager.js
// ---------------
// Lists, applies, undoes, shares and imports theme packs (see packs.js for
// what a pack is).
//
// Applying a pack only changes settings and then asks the other parts of
// DeskForge to catch up, through the `apply` functions passed in. That keeps
// this file easy to test without Electron:
//   apply.theme(id)          apply a theme (wallpaper, mode, accent)
//   apply.look({ cursor })   Windows cursors (backed up first, restorable)
//   apply.taskbar({ style }) the taskbar style
//   apply.live()             open, close or update the live wallpaper
//   apply.widgets()          open and close widgets
//   apply.dock()             redraw the dock
//   apply.changed()          tell Settings and the tray menu

const fs = require('fs');
const path = require('path');

const {
  MAX_PACK_BYTES,
  normalizePack,
  decodeWallpaper,
  packFromDesktop,
  captureLook,
  toSaved,
} = require('./packs');

// store:       the settings store
// builtInDir:  the /packs folder
// themesDir:   the /themes folder (built-in packs borrow its wallpapers)
// userDir:     where pack pictures are kept (inside DeskForge's own folder);
//              a folder path, or a function that gives one
function createPackManager({ store, builtInDir, themesDir, userDir, apply }) {
  const picturesDir = () => (typeof userDir === 'function' ? userDir() : userDir);

  function loadBuiltIn() {
    const packs = [];
    let files = [];
    try {
      files = fs.readdirSync(builtInDir).filter((f) => f.endsWith('.json')).sort();
    } catch {
      return packs;
    }
    for (const file of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(builtInDir, file), 'utf8'));
        const pack = normalizePack(raw, { source: 'built-in' });
        packs.push({
          id: `builtin-${path.basename(file, '.json')}`,
          builtIn: true,
          order: Number.isFinite(raw.order) ? raw.order : 99,
          ...pack,
          wallpaper: pack.wallpaper ? path.join(themesDir, pack.wallpaper) : null,
        });
      } catch (err) {
        console.warn(`[DeskForge] Skipping broken pack ${file}: ${err.message}`);
      }
    }
    return packs.sort((a, b) => a.order - b.order);
  }

  function listPacks() {
    const own = store.get().customPacks.map((p) => ({ ...p, builtIn: false }));
    return [...loadBuiltIn(), ...own];
  }

  const findPack = (id) => listPacks().find((p) => p.id === id);

  // Windows can't read pictures from inside the packed app, so built-in
  // pack wallpapers are copied to DeskForge's own folder first.
  function localWallpaper(pack) {
    if (!pack.wallpaper) return null;
    if (!pack.builtIn) return fs.existsSync(pack.wallpaper) ? pack.wallpaper : null;
    const folder = path.join(picturesDir(), pack.id);
    fs.mkdirSync(folder, { recursive: true });
    const target = path.join(folder, path.basename(pack.wallpaper));
    if (!fs.existsSync(target) || fs.statSync(target).size !== fs.statSync(pack.wallpaper).size) {
      fs.copyFileSync(pack.wallpaper, target);
    }
    return target;
  }

  // Put a look on screen: settings first, then everything catches up.
  async function show({ themeId, live, taskbar, cursor, widgets, dock }) {
    store.update({ widgets: { enabled: widgets }, dock, liveWallpaper: live });
    apply.widgets();
    apply.dock();
    apply.live();
    const problems = [];
    const themeResult = await apply.theme(themeId).catch((err) => ({ problems: [err.message] }));
    problems.push(...(themeResult?.problems || []));
    const taskbarResult = await apply.taskbar({ style: taskbar }).catch((err) => ({ problems: [err.message] }));
    problems.push(...(taskbarResult?.problems || []));
    if (cursor !== store.get().windowsLook.cursor) {
      const lookResult = await apply.look({ cursor }).catch((err) => ({ problems: [err.message] }));
      problems.push(...(lookResult?.problems || []));
    }
    apply.changed();
    return { problems };
  }

  async function applyPack(id) {
    const pack = findPack(id);
    if (!pack) throw new Error('That pack no longer exists');
    const settings = store.get();

    // The pack's colours become a theme you can also pick on its own
    // (Settings > Themes), named after the pack.
    const themeId = `pack-${pack.id.replace(/^pack-/, '')}`.slice(0, 64);
    const wallpaper = localWallpaper(pack);
    const theme = { id: themeId, name: pack.name, mode: pack.mode, accent: pack.accent, wallpaper, builtIn: false };
    const customThemes = settings.customThemes.filter((t) => t.id !== themeId);

    // A pack whose live wallpaper is its own picture shows it slowly drifting.
    let live = { enabled: pack.live.enabled, scene: pack.live.scene, speed: pack.live.speed };
    let custom = settings.liveWallpaper.custom;
    if (pack.live.scene === 'picture') {
      const wallId = `packwall-${pack.id}`.slice(0, 64);
      custom = custom.filter((c) => c.id !== wallId);
      if (wallpaper) {
        custom = [...custom, { id: wallId, name: pack.name, file: wallpaper, motion: 'drift' }];
        live = { ...live, scene: 'custom', customId: wallId };
      } else {
        live = { ...live, scene: 'aurora' };
      }
    }

    // Remember the desktop from before the first pack, so Undo goes all the
    // way back even after trying several packs.
    const previousLook = settings.activePackId && settings.previousLook ? settings.previousLook : captureLook(settings);
    store.update({ customThemes: [...customThemes, theme], previousLook, activePackId: pack.id });
    store.update({ liveWallpaper: { custom } });
    const result = await show({
      themeId,
      live,
      taskbar: pack.taskbar,
      cursor: pack.cursor,
      widgets: pack.widgets,
      dock: pack.dock,
    });
    return { pack: pack.name, ...result };
  }

  async function undo() {
    const { previousLook } = store.get();
    if (!previousLook) return null;
    store.update({ previousLook: null, activePackId: null });
    const themeExists = store.get().customThemes.some((t) => t.id === previousLook.themeId) || !previousLook.themeId.startsWith('pack-');
    return show({ ...previousLook, themeId: themeExists ? previousLook.themeId : store.get().activeThemeId });
  }

  // Save the desktop as it is now to a .deskforge-pack file.
  function exportTo(filePath, details, activeTheme) {
    const settings = store.get();
    let picture = null;
    // Put the picture you see inside the pack: your own picture if one is
    // showing, otherwise the theme's wallpaper.
    const live = settings.liveWallpaper;
    const custom = live.scene === 'custom' ? live.custom.find((c) => c.id === live.customId) : null;
    const candidates = [custom?.kind === 'image' && !/\.gif$/i.test(custom.file) ? custom.file : null, activeTheme?.wallpaper];
    for (const file of candidates) {
      if (!file || !fs.existsSync(file)) continue;
      const bytes = fs.readFileSync(file);
      try {
        const ext = decodeWallpaper(`data:image/x;base64,${bytes.toString('base64')}`).ext;
        picture = { bytes, ext };
        break;
      } catch {
        // Not a picture we can share (or too big): try the next one.
      }
    }
    const pack = packFromDesktop(details, settings, activeTheme, picture);
    fs.writeFileSync(filePath, JSON.stringify(pack));
    return { name: pack.name, withPicture: Boolean(picture) };
  }

  // Read a .deskforge-pack file, check it, keep its picture, and list it.
  function importFrom(filePath) {
    const size = fs.statSync(filePath).size;
    if (size > MAX_PACK_BYTES) throw new Error('That file is too big to be a theme pack');
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      throw new Error("That file isn't a DeskForge theme pack");
    }
    const pack = normalizePack(raw, { source: 'file' });
    const id = `pack-${Date.now()}`;
    let wallpaper = null;
    if (pack.wallpaper) {
      const { ext, bytes } = decodeWallpaper(pack.wallpaper);
      const folder = path.join(picturesDir(), id);
      fs.mkdirSync(folder, { recursive: true });
      wallpaper = path.join(folder, `wallpaper.${ext}`);
      fs.writeFileSync(wallpaper, bytes);
    }
    const saved = toSaved(id, { ...pack, wallpaper });
    store.update({ customPacks: [...store.get().customPacks, saved] });
    apply.changed();
    return { id, name: pack.name };
  }

  function deletePack(id) {
    const settings = store.get();
    if (!settings.customPacks.some((p) => p.id === id)) throw new Error('Only packs you imported can be deleted');
    store.update({
      customPacks: settings.customPacks.filter((p) => p.id !== id),
      activePackId: settings.activePackId === id ? null : settings.activePackId,
    });
    // Its picture is kept: a theme or live wallpaper may still be using it.
    apply.changed();
  }

  return { listPacks, applyPack, undo, exportTo, importFrom, deletePack };
}

module.exports = { createPackManager };
