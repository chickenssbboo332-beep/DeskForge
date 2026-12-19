// main.js
// -------
// The starting point of DeskForge. Electron runs this file first.
//
// An Electron app has two kinds of code:
//   - The "main process" (this file and the others in src/main). It runs
//     Node.js, can touch the computer (files, Windows settings, programs)
//     and opens windows.
//   - "Renderer processes": the web pages inside each window (the widgets,
//     the dock and Settings). They are ordinary HTML/CSS/JS and can only
//     talk to the computer by asking the main process through IPC messages.
//
// This file:
//   1. starts the app and shows a tray icon (bottom-right of the taskbar)
//   2. opens the widgets, the dock and (when asked) the Settings window
//   3. answers the IPC messages that the windows send

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage, screen, session, clipboard } = require('electron');

// Remember recent warnings for the diagnostics report (Settings > General).
const diagnostics = require('./diagnostics');
diagnostics.captureConsole();

const store = require('./settings-store');
const themes = require('./theme-manager');
const widgets = require('./widget-manager');
const dock = require('./dock-manager');
const data = require('./data-services');
const desktop = require('./windows-desktop');
const systemLook = require('./system-look');
const windowsLook = require('./windows-look');
const backup = require('./backup');
const { createProfileManager } = require('./profile-manager');
const { extractPalette } = require('./palette');
const launcher = require('./launcher-manager');
const windowHelper = require('./window-helper');
const overlay = require('./overlay-manager');
const snap = require('./snap-manager');
const { LAYOUTS } = require('./snap-layouts');
const taskbar = require('./taskbar-manager');
const hotCorners = require('./hot-corner-manager');
const focusDim = require('./focus-dim-manager');
const scenes = require('./scene-manager');
const liveWallpaper = require('./live-wallpaper-manager');
const { createPackManager } = require('./pack-manager');
const music = require('./music-manager');
const updates = require('./update-manager');
const { SCENES: LIVE_SCENES, IMAGE_TYPES, VIDEO_TYPES, MAX_CUSTOM, kindOf } = require('./live-wallpaper');
const { ACTIONS: CORNER_ACTIONS } = require('./hot-corners');
const { STYLES: TASKBAR_STYLES } = require('./taskbar-style');
const { PHOTO_TYPES } = require('./photo-store');

// Desktop profiles change the theme, widgets and dock together.
const profiles = createProfileManager(store, {
  theme: (id) => themes.applyTheme(id),
  widgets: () => widgets.syncWidgets(),
  dock: () => dock.refreshDock(),
  changed: () => {
    updateTrayMenu();
    if (settingsWindow) settingsWindow.webContents.send('settings:changed');
  },
});

// Theme packs change the theme, live wallpaper, taskbar, cursors, widgets
// and dock together (see pack-manager.js).
const packs = createPackManager({
  store,
  builtInDir: path.join(__dirname, '..', '..', 'packs'),
  themesDir: path.join(__dirname, '..', '..', 'themes'),
  // Asked for only when needed, after DESKFORGE_USER_DATA (below) has been read.
  userDir: () => path.join(app.getPath('userData'), 'packs'),
  apply: {
    theme: (id) => themes.applyTheme(id),
    look: (changes) => updateWindowsLook(changes),
    taskbar: (changes) => taskbar.update(changes),
    live: () => liveWallpaper.refresh(),
    widgets: () => widgets.syncWidgets(),
    dock: () => dock.refreshDock(),
    changed: () => {
      updateTrayMenu();
      if (settingsWindow) settingsWindow.webContents.send('settings:changed');
    },
  },
});

const ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');
const TRAY_ICON = path.join(__dirname, '..', '..', 'assets', 'tray-icon.png');

let tray = null;
let settingsWindow = null;
// Whether the quick launcher's keyboard shortcut could be registered.
let launcherStatus = { ok: true, shortcut: '' };

// For testing (and "portable" use) the settings folder can be moved by
// setting the DESKFORGE_USER_DATA environment variable.
if (process.env.DESKFORGE_USER_DATA) app.setPath('userData', process.env.DESKFORGE_USER_DATA);

// Widgets get their own deskforge-widget:// address. Electron needs to hear
// about custom addresses before the app is ready.
widgets.registerScheme();

// Only allow one copy of DeskForge to run. Opening it again shows Settings.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openSettings());
  app.whenReady().then(start);
}

// DeskForge lives in the tray, so closing every window must not quit it.
app.on('window-all-closed', () => {});

// Before quitting, hand the taskbar back to Windows (if DeskForge styled it).
let quitting = false;
app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  quitting = true;
  Promise.allSettled([taskbar.beforeQuit(), liveWallpaper.beforeQuit()]).finally(() => app.quit());
});

// Give keyboard shortcuts back to Windows when DeskForge quits.
app.on('will-quit', () => {
  const { globalShortcut } = require('electron');
  globalShortcut.unregisterAll();
  desktop.stopHelpers();
  windowHelper.stop();
});

function start() {
  // Windows uses this id for notifications and taskbar grouping.
  app.setAppUserModelId('com.deskforge.app');

  const isFirstRun = !fs.existsSync(store.settingsFile());
  store.get();

  lockDownWebContents();
  widgets.registerProtocolHandler();
  registerIpcHandlers();
  createTray();
  widgets.reloadWidgets();
  dock.refreshDock();
  themes.startAutoSwitch();
  launcherStatus = launcher.init({
    dockItems: () => dock.getItemsWithIcons(),
    launchDockItem: (index) => dock.launchItem(index),
    themes: () => themes.listThemes(),
    applyTheme: (id) => themes.applyTheme(id).then(updateTrayMenu),
    profiles: () => store.get().profiles,
    applyProfile: (id) => profiles.applyProfile(id),
    undoProfile: () => profiles.undo(),
    setFocusMode: (on) => profiles.setFocusMode(on),
    openSettings: (page) => openSettings(page),
    openMusic: () => music.open(),
    reloadWidgets: () => widgets.reloadWidgets(),
    setWidgetsMinimised: (minimised) => widgets.setAllMinimised(minimised),
    runScene: (id) => runSceneFromMenu(id),
    toggleDock: () => {
      store.update({ dock: { enabled: !store.get().dock.enabled } });
      dock.refreshDock();
      updateTrayMenu();
    },
  });
  // The Music player (YouTube Music, YouTube and Spotify).
  music.init({ changed: () => updateTrayMenu() });
  // Desktop features that work on all of Windows, not just DeskForge.
  snap.init({ accent: () => themes.getActiveTheme()?.accent });
  taskbar.init({ theme: () => themes.getActiveTheme() });
  focusDim.refresh();
  liveWallpaper.init({ theme: () => themes.getActiveTheme() });
  hotCorners.init({
    openLauncher: () => launcher.show(),
    toggleFocusDim: () => {
      focusDim.toggle();
      updateTrayMenu();
      if (settingsWindow) settingsWindow.webContents.send('settings:changed');
    },
    toggleFocusMode: () => profiles.setFocusMode(store.get().activeProfileId !== 'focus').then(updateTrayMenu),
    toggleWidgetsMinimised: () => {
      const options = store.get().widgets.options;
      const anyOpen = store.get().widgets.enabled.some((id) => !options[id]?.minimised);
      return widgets.setAllMinimised(anyOpen);
    },
    openSettings: () => openSettings(),
    accent: () => themes.getActiveTheme()?.accent,
  });

  // In-app updates (Settings > General > Updates). Tell the Settings page
  // whenever something changes, and show "Update ready" in the tray menu.
  let lastTrayStatus = null;
  updates.onChange((state) => {
    if (settingsWindow) settingsWindow.webContents.send('updates:state', state);
    if (state.status !== lastTrayStatus) {
      lastTrayStatus = state.status;
      if (tray) updateTrayMenu();
    }
  });
  updates.startAutoCheck();

  if (!launcherStatus.ok) console.warn(`[DeskForge] Quick launcher shortcut: ${launcherStatus.error}`);

  // When a theme changes, tell every open window so it can restyle itself.
  themes.events.on('theme-applied', ({ id, name, mode, accent }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('theme:changed', { id, name, mode, accent });
    }
    // A tinted taskbar follows the theme colour, and so do live wallpapers.
    taskbar.refresh().catch(() => {});
    liveWallpaper.broadcast();
  });

  // Screens added, removed or resized: move the dock, and bring back any
  // widget that was on a screen that's gone. Wait a moment, because Windows
  // sends several of these events in a row.
  let displayTimer = null;
  const onDisplaysChanged = () => {
    clearTimeout(displayTimer);
    displayTimer = setTimeout(() => {
      dock.refreshDock();
      widgets.rescueOffscreen();
      overlay.pruneDisplays();
      liveWallpaper.refresh();
    }, 800);
  };
  screen.on('display-added', onDisplaysChanged);
  screen.on('display-removed', onDisplaysChanged);
  screen.on('display-metrics-changed', onDisplaysChanged);

  // Open the main window so DeskForge shows on the taskbar, like any app.
  // The one exception: when Windows starts DeskForge at sign-in, it stays
  // quietly in the tray (the tray icon or the dock opens it later).
  if (!startedAtLogin() || isFirstRun || store.getRecoveredBackup()) openSettings();
}

// The extra word Windows passes when it starts DeskForge at sign-in.
const LOGIN_ARGS = ['--hidden'];

// True when Windows (or macOS) started DeskForge at sign-in.
function startedAtLogin() {
  return process.argv.includes('--hidden') || Boolean(app.getLoginItemSettings().wasOpenedAtLogin);
}

// ---------------------------------------------------------------------------
// Safety rules for every window
// ---------------------------------------------------------------------------

function lockDownWebContents() {
  // No DeskForge page may ask for the camera, microphone, location,
  // notifications and so on. Widgets don't need them.
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false)
  );
  session.defaultSession.setPermissionCheckHandler(() => false);

  app.on('web-contents-created', (_event, contents) => {
    // Pages may not navigate away to somewhere else... (except the Music
    // player's YouTube view, which has its own, stricter-about-where rule:
    // see music-manager.js.)
    contents.on('will-navigate', (event) => {
      if (!music.ownsContents(contents)) event.preventDefault();
    });
    // ...or open new windows. Web links open in the normal browser instead.
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    // No <webview> tags.
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

// What every page needs to know about the user's choices.
function getPreferences() {
  const settings = store.get();
  return {
    timeFormat: settings.timeFormat,
    reduceMotion: settings.reduceMotion,
    temperatureUnit: settings.temperatureUnit,
    widgetsLocked: settings.widgets.locked,
  };
}

function broadcastPreferences() {
  const preferences = getPreferences();
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('preferences:changed', preferences);
  }
}

// ---------------------------------------------------------------------------
// Tray icon and menu
// ---------------------------------------------------------------------------

function createTray() {
  tray = new Tray(nativeImage.createFromPath(TRAY_ICON));
  tray.setToolTip('DeskForge');
  tray.on('click', () => openSettings());
  updateTrayMenu();
}

function updateTrayMenu() {
  const settings = store.get();
  const themeItems = themes.listThemes().map((theme) => ({
    label: theme.name,
    type: 'radio',
    checked: theme.id === settings.activeThemeId,
    click: () => themes.applyTheme(theme.id).then(updateTrayMenu),
  }));

  const profileItems = settings.profiles.map((profile) => ({
    label: `${profile.icon}  ${profile.name}`,
    type: 'radio',
    checked: profile.id === settings.activeProfileId,
    click: () => profiles.applyProfile(profile.id).catch(console.error),
  }));
  if (settings.previousDesktop) {
    profileItems.push(
      { type: 'separator' },
      { label: 'Undo: go back to my desktop', click: () => profiles.undo().catch(console.error) }
    );
  }
  const hasFocusProfile = settings.profiles.some((p) => p.id === 'focus');

  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'DeskForge Settings', click: () => openSettings() },
      ...updateTrayItems(),
      { label: 'Quick launcher', click: () => launcher.show() },
      { label: 'Music player', click: () => music.open() },
      ...(music.isOpen() ? [{ label: music.isPlayingHidden() ? 'Stop music (playing in the background)' : 'Close music player', click: () => music.stop() }] : []),
      { type: 'separator' },
      ...(hasFocusProfile
        ? [
            {
              label: 'Focus mode',
              type: 'checkbox',
              checked: settings.activeProfileId === 'focus',
              click: (item) => profiles.setFocusMode(item.checked).catch(console.error),
            },
          ]
        : []),
      ...(windowHelper.isWindows
        ? [
            {
              label: 'Focus dimming',
              type: 'checkbox',
              checked: settings.focusDim.enabled,
              click: (item) => {
                store.update({ focusDim: { enabled: item.checked } });
                focusDim.refresh();
                if (settingsWindow) settingsWindow.webContents.send('settings:changed');
              },
            },
          ]
        : []),
      ...(settings.scenes.length
        ? [
            {
              label: 'Scenes',
              submenu: settings.scenes.map((scene) => ({
                label: scene.name,
                click: () => runSceneFromMenu(scene.id),
              })),
            },
          ]
        : []),
      {
        label: 'Live wallpaper',
        type: 'checkbox',
        checked: settings.liveWallpaper.enabled,
        click: (item) => {
          store.update({ liveWallpaper: { enabled: item.checked } });
          liveWallpaper.refresh();
          if (settingsWindow) settingsWindow.webContents.send('settings:changed');
        },
      },
      {
        label: 'Theme pack',
        submenu: [
          ...packs.listPacks().map((pack) => ({
            label: pack.name,
            type: 'radio',
            checked: pack.id === settings.activePackId,
            click: () => packs.applyPack(pack.id).then(updateTrayMenu).catch(console.error),
          })),
          ...(settings.previousLook
            ? [{ type: 'separator' }, { label: 'Undo: go back to my look', click: () => packs.undo().then(updateTrayMenu).catch(console.error) }]
            : []),
        ],
      },
      { label: 'Profile', submenu: profileItems.length ? profileItems : [{ label: 'No profiles', enabled: false }] },
      { label: 'Theme', submenu: themeItems },
      {
        label: 'Show dock',
        type: 'checkbox',
        checked: settings.dock.enabled,
        click: (item) => {
          store.update({ dock: { enabled: item.checked } });
          dock.refreshDock();
        },
      },
      {
        label: 'Minimise dock',
        type: 'checkbox',
        enabled: settings.dock.enabled,
        checked: settings.dock.minimised,
        click: (item) => dock.setMinimised(item.checked),
      },
      {
        label: 'Minimise all widgets',
        click: () => widgets.setAllMinimised(true),
      },
      {
        label: 'Restore all widgets',
        click: () => widgets.setAllMinimised(false),
      },
      { label: 'Reload widgets', click: () => widgets.reloadWidgets() },
      { type: 'separator' },
      { label: 'Quit DeskForge', click: () => app.quit() },
    ])
  );
}

// A tray menu line when a new version is waiting.
function updateTrayItems() {
  const { status, latest } = updates.getState();
  if (status === 'downloaded') return [{ label: `Restart to update to v${latest}`, click: () => updates.install() }];
  if (status === 'available') return [{ label: `Update available: v${latest}…`, click: () => openSettings('general') }];
  return [];
}

// ---------------------------------------------------------------------------
// Settings window
// ---------------------------------------------------------------------------

// `page` (optional) opens a section, e.g. 'widgets'.
function openSettings(page) {
  if (settingsWindow) {
    settingsWindow.show();
    settingsWindow.focus();
    if (page) settingsWindow.webContents.send('settings:open-page', page);
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 760,
    minHeight: 520,
    title: 'DeskForge',
    icon: ICON,
    backgroundColor: '#14161c',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  settingsWindow.once('ready-to-show', () => {
    settingsWindow.show();
    if (page) settingsWindow.webContents.send('settings:open-page', page);
  });
  settingsWindow.on('closed', () => (settingsWindow = null));
  settingsWindow.loadFile(path.join(__dirname, '..', 'renderer', 'settings', 'index.html'));
}

// ---------------------------------------------------------------------------
// IPC: answering messages from the windows
// ---------------------------------------------------------------------------

// Widgets are web pages that anyone can write and share, so we must not let
// a widget change your settings or start programs. `handle` registers an IPC
// handler that only answers the windows we allow:
//   'any'      -> every DeskForge window, including widgets
//   'widget'   -> only widgets (the handler also gets the event, to know which)
//   'dock'     -> the dock and the Settings window
//   'settings' -> only the Settings window
//   'launcher' -> only the quick launcher
//   'live'     -> only live wallpaper windows (the handler also gets the event)
function handle(channel, allowed, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const sender = event.sender;
    const isSettings = settingsWindow && sender === settingsWindow.webContents;
    const isDock = dock.getWindow() && sender === dock.getWindow().webContents;
    const isWidget = widgets.getWindows().some((win) => win.webContents === sender);
    const isLauncher = launcher.getWindow() && sender === launcher.getWindow().webContents;
    const isLive = liveWallpaper.getWindows().some((win) => win.webContents === sender);
    const isMusic = music.getWindow() && sender === music.getWindow().webContents;
    const ok =
      allowed === 'any' ||
      (allowed === 'live' && isLive) ||
      (allowed === 'music' && isMusic) ||
      (allowed === 'launcher' && isLauncher) ||
      (allowed === 'widget' && isWidget) ||
      (allowed === 'dock' && (isDock || isSettings)) ||
      (allowed === 'settings' && isSettings);
    if (!ok) throw new Error(`DeskForge: "${channel}" is not allowed from this window`);
    return allowed === 'widget' || allowed === 'live' ? handler(event, ...args) : handler(...args);
  });
}

// Run a scene from the tray or launcher, and say if something went wrong.
function runSceneFromMenu(id) {
  return scenes
    .runScene(id)
    .then((result) => {
      if (result.problems.length) console.warn('[DeskForge] Scene:', result.problems.join('; '));
      return result;
    })
    .catch((err) => console.warn('[DeskForge] Scene:', err.message));
}

// Windows accent colour and cursors. Switching an option off puts the
// user's original Windows look back; switching one on applies it now.
async function updateWindowsLook(changes) {
  const before = store.get().windowsLook;
  store.update({ windowsLook: { ...before, ...changes } });
  const after = store.get().windowsLook;
  const problems = [];
  if (before.accent && !after.accent) problems.push(...(await systemLook.restore('accent')));
  if (before.cursor !== 'off' && after.cursor === 'off') problems.push(...(await systemLook.restore('cursor')));
  const turnedOn = (!before.accent && after.accent) || (after.cursor !== 'off' && after.cursor !== before.cursor);
  if (turnedOn) {
    // Only apply the part that changed, so we don't redo the other one.
    problems.push(
      ...(await systemLook.applyForTheme(themes.getActiveTheme(), {
        accent: !before.accent && after.accent,
        cursor: after.cursor !== before.cursor ? after.cursor : 'off',
      }))
    );
  }
  return { windowsLook: after, problems, canRestore: systemLook.hasBackup() };
}

// Copy just the listed keys that are really there, so a change to one
// setting never resets the others. (The settings store checks the values.)
function onlyKeys(changes, keys) {
  const clean = {};
  for (const key of keys) if (changes && changes[key] !== undefined) clean[key] = changes[key];
  return clean;
}

// "Now playing" asks PowerShell, which takes a moment. If several widgets ask
// at once, they share one answer instead of starting PowerShell many times.
let nowPlayingRequest = null;
function getNowPlayingShared() {
  if (!nowPlayingRequest) {
    nowPlayingRequest = desktop
      .getNowPlaying()
      .catch(() => null)
      .finally(() => setTimeout(() => (nowPlayingRequest = null), 1500));
  }
  return nowPlayingRequest;
}

function registerIpcHandlers() {
  // --- Anyone (widgets included) ---
  handle('theme:get-active', 'any', () => {
    // Widgets only need the look of the theme, not where its files are.
    const { id, name, mode, accent } = themes.getActiveTheme();
    return { id, name, mode, accent };
  });
  handle('preferences:get', 'any', () => getPreferences());
  handle('widget:context-menu', 'widget', (event) => widgets.showContextMenu(event.sender, openSettings));
  handle('widget:get-state', 'widget', (event) => widgets.getState(event.sender));
  handle('widget:set-minimised', 'widget', (event, minimised) => widgets.setMinimised(event.sender, minimised));

  // --- Photo widgets (widgets/photos) ---
  // Each widget only ever sees its own photos: the widget id comes from our
  // own list of windows, never from the widget.
  handle('photos:list', 'widget', (event) => {
    const id = widgets.widgetIdFor(event.sender);
    return id ? widgets.getPhotoStore().list(id) : [];
  });
  handle('photos:add', 'widget', async (event) => {
    const id = widgets.widgetIdFor(event.sender);
    if (!id) return { added: 0, skipped: [], photos: [] };
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Choose photos for your widget',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Photos', extensions: PHOTO_TYPES }],
    });
    if (result.canceled || !result.filePaths.length) {
      return { added: 0, skipped: [], photos: widgets.getPhotoStore().list(id) };
    }
    return widgets.getPhotoStore().add(id, result.filePaths);
  });
  handle('photos:remove', 'widget', (event, photoId) => {
    const id = widgets.widgetIdFor(event.sender);
    return id ? widgets.getPhotoStore().remove(id, String(photoId)) : [];
  });
  handle('photos:remove-all', 'widget', (event) => {
    const id = widgets.widgetIdFor(event.sender);
    return id ? widgets.getPhotoStore().removeAll(id) : [];
  });
  handle('data:weather', 'any', () => {
    const { location, temperatureUnit } = store.get();
    return data.getWeather(location, temperatureUnit);
  });
  handle('data:system-stats', 'any', () => data.getSystemStats());
  handle('data:now-playing', 'any', () => getNowPlayingShared());
  handle('data:media-control', 'any', (action) => {
    if (['toggle', 'next', 'previous'].includes(action)) return desktop.mediaControl(action);
  });

  // --- Live wallpaper windows ---
  handle('live:get-config', 'live', (event) => liveWallpaper.getConfigFor(event.sender));
  handle('live:report', 'live', (event, info) => liveWallpaper.report(event.sender, info));

  // --- The dock ---
  handle('dock:get-items', 'dock', () => dock.getItemsWithIcons());
  handle('dock:get-settings', 'dock', () => store.get().dock);
  handle('dock:launch', 'dock', (index) => dock.launchItem(index));
  handle('dock:set-mouse-through', 'dock', (passThrough) => dock.setMouseThrough(passThrough));
  handle('dock:add-files', 'dock', (paths) => dock.addItems(paths));
  handle('app:open-settings', 'dock', () => openSettings());
  handle('dock:set-minimised', 'dock', (minimised) => {
    dock.setMinimised(minimised);
    updateTrayMenu();
  });

  // --- Settings window only ---
  handle('settings:get', 'settings', () => ({
    ...store.get(),
    recoveredBackup: Boolean(store.getRecoveredBackup()),
    launcherStatus,
    startAtLogin: app.getLoginItemSettings({ args: LOGIN_ARGS }).openAtLogin,
    platform: process.platform,
    version: app.getVersion(),
    canRestoreLook: systemLook.hasBackup(),
  }));

  // Snap zones (Settings > Desktop)
  handle('snap:layouts', 'settings', () =>
    Object.entries(LAYOUTS).map(([id, layout]) => ({ id, name: layout.name, zones: layout.zones }))
  );
  handle('snap:update', 'settings', (changes) => {
    store.update({ snapZones: onlyKeys(changes, ['enabled', 'layout', 'gap']) });
    snap.refresh();
    return store.get().snapZones;
  });
  // The real Windows taskbar (Settings > Desktop)
  handle('taskbar:styles', 'settings', () =>
    Object.entries(TASKBAR_STYLES).map(([id, style]) => ({ id, name: style.name }))
  );
  handle('taskbar:update', 'settings', (changes) =>
    taskbar.update(onlyKeys(changes, ['style', 'align']))
  );

  // Hot corners (Settings > Desktop)
  handle('corners:actions', 'settings', () =>
    Object.entries(CORNER_ACTIONS).map(([id, action]) => ({ id, name: action.name, windowsOnly: Boolean(action.windows) }))
  );
  handle('corners:update', 'settings', (changes) => {
    const keys = ['enabled', 'delay', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
    store.update({ hotCorners: onlyKeys(changes, keys) });
    hotCorners.refresh();
    return store.get().hotCorners;
  });
  // "Try": do a corner's action now, without moving the mouse there.
  handle('corners:try', 'settings', (action) => hotCorners.run(String(action)));

  // Focus dimming (Settings > Desktop)
  handle('dim:update', 'settings', (changes) => {
    store.update({ focusDim: onlyKeys(changes, ['enabled', 'strength']) });
    focusDim.refresh();
    updateTrayMenu();
    return store.get().focusDim;
  });

  // Live wallpapers (Settings > Live)
  handle('live:scenes', 'settings', () =>
    Object.entries(LIVE_SCENES).map(([id, scene]) => ({ id, ...scene }))
  );
  handle('live:update', 'settings', (changes) => {
    const keys = ['enabled', 'scene', 'customId', 'speed', 'music', 'fps', 'pauseWhenCovered', 'pauseOnBattery'];
    store.update({ liveWallpaper: onlyKeys(changes, keys) });
    liveWallpaper.refresh();
    updateTrayMenu();
    return store.get().liveWallpaper;
  });
  handle('live:status', 'settings', () => liveWallpaper.getStatus());

  // Theme packs (Settings > Packs)
  handle('packs:list', 'settings', () => packs.listPacks());
  handle('packs:apply', 'settings', async (id) => {
    const result = await packs.applyPack(String(id));
    updateTrayMenu();
    return result;
  });
  handle('packs:undo', 'settings', async () => {
    const result = await packs.undo();
    updateTrayMenu();
    return result;
  });
  handle('packs:export', 'settings', async (details) => {
    const name = String(details?.name || 'My desktop').trim().slice(0, 40) || 'My desktop';
    // `saveTo` is only passed by the smoke test; people use the save dialog.
    const result = typeof details?.saveTo === 'string' && details.saveTo.endsWith('.deskforge-pack')
      ? { canceled: false, filePath: details.saveTo }
      : await dialog.showSaveDialog(settingsWindow, {
          title: 'Share your desktop as a theme pack',
          defaultPath: `${name.replace(/[\\/:*?"<>|]/g, '')}.deskforge-pack`,
          filters: [{ name: 'DeskForge theme pack', extensions: ['deskforge-pack'] }],
        });
    if (result.canceled) return { saved: false };
    const saved = packs.exportTo(result.filePath, { name, author: details?.author, description: details?.description }, themes.getActiveTheme());
    return { saved: true, file: path.basename(result.filePath), ...saved };
  });
  // `file` is only passed by the smoke test; people use the file picker.
  handle('packs:import', 'settings', async (file) => {
    let filePath = typeof file === 'string' ? file : null;
    if (!filePath) {
      const result = await dialog.showOpenDialog(settingsWindow, {
        title: 'Import a theme pack',
        properties: ['openFile'],
        filters: [{ name: 'DeskForge theme pack', extensions: ['deskforge-pack', 'json'] }],
      });
      if (result.canceled) return { imported: false };
      filePath = result.filePaths[0];
    }
    return { imported: true, ...packs.importFrom(filePath) };
  });
  handle('packs:delete', 'settings', (id) => packs.deletePack(String(id)));

  // Your own wallpapers: add a picture, GIF or video and show it straight away.
  // `file` is only passed by the smoke test; people use the file picker.
  handle('live:add-custom', 'settings', async (file) => {
    let files = typeof file === 'string' ? [file] : null;
    if (!files) {
      const result = await dialog.showOpenDialog(settingsWindow, {
        title: 'Choose your own wallpapers',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Pictures and videos', extensions: [...IMAGE_TYPES, ...VIDEO_TYPES] },
          { name: 'Pictures (GIFs move)', extensions: IMAGE_TYPES },
          { name: 'Videos', extensions: VIDEO_TYPES },
        ],
      });
      if (result.canceled || !result.filePaths.length) return { added: 0, liveWallpaper: store.get().liveWallpaper };
      files = result.filePaths;
    }
    const live = store.get().liveWallpaper;
    const added = [];
    for (const [i, filePath] of files.entries()) {
      if (!kindOf(filePath)) throw new Error(`${path.basename(filePath)} isn't a picture or video DeskForge can show`);
      if (!fs.existsSync(filePath)) throw new Error(`${path.basename(filePath)} wasn't found`);
      added.push({
        id: `wall-${Date.now()}-${i}`,
        name: path.basename(filePath).replace(/\.[^.]+$/, ''),
        file: filePath,
        motion: 'drift',
      });
    }
    if (live.custom.length + added.length > MAX_CUSTOM) throw new Error(`You can keep up to ${MAX_CUSTOM} of your own wallpapers`);
    store.update({
      liveWallpaper: { custom: [...live.custom, ...added], scene: 'custom', customId: added[0].id, enabled: true },
    });
    liveWallpaper.refresh();
    updateTrayMenu();
    return { added: added.length, liveWallpaper: store.get().liveWallpaper };
  });
  handle('live:update-custom', 'settings', (id, changes) => {
    const live = store.get().liveWallpaper;
    const clean = onlyKeys(changes, ['name', 'motion']);
    store.update({ liveWallpaper: { custom: live.custom.map((c) => (c.id === id ? { ...c, ...clean } : c)) } });
    liveWallpaper.refresh();
    return store.get().liveWallpaper;
  });
  handle('live:remove-custom', 'settings', (id) => {
    const live = store.get().liveWallpaper;
    const showing = live.scene === 'custom' && live.customId === id;
    store.update({
      liveWallpaper: {
        custom: live.custom.filter((c) => c.id !== id),
        ...(showing && { scene: 'aurora', customId: null }),
      },
    });
    liveWallpaper.refresh();
    return store.get().liveWallpaper;
  });

  // Startup scenes (Settings > Desktop)
  handle('scenes:save', 'settings', (scene) => {
    const saved = scenes.saveScene(scene || {});
    updateTrayMenu();
    return saved;
  });
  handle('scenes:delete', 'settings', (id) => {
    scenes.deleteScene(String(id));
    updateTrayMenu();
  });
  handle('scenes:run', 'settings', (id) => scenes.runScene(String(id)));
  handle('scenes:choose-apps', 'settings', async () => {
    const result = await dialog.showOpenDialog(settingsWindow, {
      title: 'Add apps to the scene',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Apps and shortcuts', extensions: ['exe', 'lnk', 'bat', 'cmd', '*'] }],
    });
    return result.canceled ? [] : result.filePaths.map((file) => ({ name: scenes.nameFor(file), target: file }));
  });

  // Is the window helper working? Settings shows a note if it isn't.
  handle('desktop:status', 'settings', async () => {
    if (!windowHelper.isWindows) return { available: false };
    try {
      const state = await windowHelper.getState();
      return { available: true, working: Boolean(state && state.cursor), state };
    } catch (err) {
      return { available: true, working: false, error: err.message };
    }
  });
  // "Try it": moves the Settings window into the next zone.
  handle('snap:try', 'settings', (step) => snap.tryOnWindow(settingsWindow, Number(step) || 0));

  handle('themes:list', 'settings', () => themes.listThemes());
  handle('themes:apply', 'settings', async (id) => {
    const result = await themes.applyTheme(id);
    updateTrayMenu();
    return result;
  });
  handle('themes:save', 'settings', (theme) => {
    const saved = themes.saveCustomTheme(theme);
    updateTrayMenu();
    return saved;
  });
  handle('themes:delete', 'settings', (id) => {
    themes.deleteCustomTheme(id);
    updateTrayMenu();
  });
  handle('themes:choose-wallpaper', 'settings', async () => {
    const result = await dialog.showOpenDialog(settingsWindow, {
      title: 'Choose a wallpaper',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'bmp'] }],
    });
    return result.canceled ? null : result.filePaths[0];
  });
  handle('themes:sun-times', 'settings', () => themes.getSunTimes());
  // Suggest accent colours (and dark or light mode) from a wallpaper image.
  handle('themes:suggest-colours', 'settings', (file) => {
    if (typeof file !== 'string' || !/\.(jpe?g|png|bmp)$/i.test(file) || !fs.existsSync(file)) {
      throw new Error('Choose a .jpg, .png or .bmp image first');
    }
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) throw new Error("That image couldn't be read");
    // A 64-pixel-wide copy is plenty to find the main colours, and fast.
    const small = image.resize({ width: 64 });
    return extractPalette(small.toBitmap(), { order: 'bgra' });
  });
  handle('themes:set-auto-switch', 'settings', (changes) => {
    store.update({ autoSwitch: changes });
    themes.startAutoSwitch();
  });

  // Windows accent colour and cursors. Switching an option off puts the
  // user's original Windows look back; switching one on applies it now.
  handle('look:update', 'settings', (changes) => updateWindowsLook(onlyKeys(changes, ['accent', 'cursor'])));
  // Pictures of the cursors for the preview in Settings (32 px PNGs).
  handle('look:preview-cursors', 'settings', (style, accent) => {
    const colours = windowsLook.cursorColours(String(style), String(accent));
    if (!colours) return {};
    const result = {};
    for (const role of windowsLook.CURSOR_ROLES) {
      const { size, rgba, hotX, hotY } = windowsLook.drawCursor(role, 32, colours);
      // nativeImage wants blue-green-red-alpha, so swap red and blue.
      const bgra = Buffer.from(rgba);
      for (let i = 0; i < bgra.length; i += 4) [bgra[i], bgra[i + 2]] = [bgra[i + 2], bgra[i]];
      const image = nativeImage.createFromBitmap(bgra, { width: size, height: size });
      result[role] = { url: image.toDataURL(), hotX, hotY };
    }
    return result;
  });
  handle('look:restore', 'settings', async () => {
    const problems = await systemLook.restore('all');
    store.update({ windowsLook: { accent: false, cursor: 'off' }, taskbar: { align: 'unchanged' } });
    return { windowsLook: store.get().windowsLook, problems, canRestore: systemLook.hasBackup() };
  });

  handle('settings:finish-tour', 'settings', () => {
    store.update({ onboarded: true });
  });
  handle('settings:set-location', 'settings', async (cityName) => {
    const location = await data.findCity(cityName);
    store.update({ location });
    themes.startAutoSwitch(); // sunset time depends on where you are
    liveWallpaper.refreshWeather();
    reloadWidgetData();
    return location;
  });
  handle('settings:set-temperature-unit', 'settings', (unit) => {
    store.update({ temperatureUnit: unit === 'fahrenheit' ? 'fahrenheit' : 'celsius' });
    broadcastPreferences();
    reloadWidgetData();
  });
  // { timeFormat, reduceMotion }: the store checks the values.
  handle('settings:set-preferences', 'settings', (changes) => {
    const { timeFormat, reduceMotion } = changes || {};
    store.update({ timeFormat, reduceMotion });
    broadcastPreferences();
    liveWallpaper.broadcast();
  });
  handle('app:set-start-at-login', 'settings', (enabled) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled), args: LOGIN_ARGS });
  });

  handle('widgets:list', 'settings', () =>
    widgets.listWidgets().map(({ folder, ...widget }) => widget)
  );
  handle('widgets:set-enabled', 'settings', (id, enabled) => {
    if (typeof id === 'string') widgets.setWidgetEnabled(id, Boolean(enabled));
  });
  handle('widgets:set-options', 'settings', (id, options) => {
    if (typeof id !== 'string' || !options) return;
    const { scale, opacity, minimised } = options;
    widgets.setWidgetOptions(id, {
      ...(Number.isFinite(scale) && { scale }),
      ...(Number.isFinite(opacity) && { opacity }),
      ...(typeof minimised === 'boolean' && { minimised }),
    });
  });
  handle('widgets:set-locked', 'settings', (locked) => {
    widgets.setLocked(locked);
    broadcastPreferences();
  });
  handle('widgets:set-on-top', 'settings', (onTop) => widgets.setAlwaysOnTop(onTop));
  handle('widgets:reset-positions', 'settings', () => widgets.resetPositions());
  handle('widgets:open-folder', 'settings', () => widgets.openUserWidgetsFolder());

  handle('dock:update-settings', 'settings', (changes) => {
    store.update({ dock: changes });
    dock.refreshDock();
    updateTrayMenu();
  });
  handle('dock:choose-apps', 'settings', async () => {
    const result = await dialog.showOpenDialog(settingsWindow, {
      title: 'Add apps to the dock',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Apps and shortcuts', extensions: ['exe', 'lnk', 'url', 'bat', 'cmd', '*'] }],
    });
    if (!result.canceled) dock.addItems(result.filePaths);
  });
  handle('dock:add-link', 'settings', (name, url) => dock.addLink(String(name || ''), String(url || '')));
  handle('dock:remove-item', 'settings', (index) => dock.removeItem(index));
  handle('dock:move-item', 'settings', (index, direction) => dock.moveItem(index, direction));

  // --- Quick launcher ---
  // --- The Music player window ---
  handle('music:get-state', 'music', () => music.api.getState());
  handle('music:show-source', 'music', (source) => music.api.showSource(source));
  handle('music:navigate', 'music', (action) => music.api.navigate(action));
  handle('music:youtube-control', 'music', (action) => music.api.youtubeControl(action));
  handle('music:set-prefs', 'music', (changes) => music.api.setPrefs(changes));
  handle('music:spotify-status', 'music', () => music.api.spotifyStatus());
  handle('music:spotify-connect', 'music', (clientId) => music.api.spotifyConnect(clientId));
  handle('music:spotify-cancel', 'music', () => music.api.spotifyCancel());
  handle('music:spotify-disconnect', 'music', () => music.api.spotifyDisconnect());
  handle('music:spotify-profile', 'music', () => music.api.spotifyProfile());
  handle('music:spotify-search', 'music', (query) => music.api.spotifySearch(query));
  handle('music:spotify-playlists', 'music', () => music.api.spotifyPlaylists());
  handle('music:spotify-devices', 'music', () => music.api.spotifyDevices());
  handle('music:spotify-player', 'music', () => music.api.spotifyPlayer());
  handle('music:spotify-play', 'music', (uri, deviceId) => music.api.spotifyPlay(uri, deviceId));
  handle('music:spotify-control', 'music', (action, value) => music.api.spotifyControl(action, value));
  handle('music:open-spotify-app', 'music', (query) => music.api.openSpotifyApp(query));
  handle('music:open-in-spotify-app', 'music', (uri) => music.api.openInSpotifyApp(uri));
  handle('music:open-spotify-dashboard', 'music', () => music.api.openDeveloperDashboard());
  // Settings, the dock and widgets can open the Music player.
  handle('music:open', 'any', (source) => music.open(['youtube-music', 'youtube', 'spotify'].includes(source) ? source : undefined));

  handle('launcher:search', 'launcher', (query) => launcher.searchItems(query));
  handle('launcher:run', 'launcher', (id) => launcher.run(id));
  handle('launcher:hide', 'launcher', () => launcher.hide());
  handle('launcher:open', 'settings', () => launcher.show());
  handle('launcher:set-shortcut', 'settings', (shortcut) => {
    store.update({ launcherShortcut: shortcut });
    launcherStatus = launcher.registerShortcut();
    return launcherStatus;
  });

  handle('profiles:apply', 'settings', (id) => profiles.applyProfile(String(id)));
  handle('profiles:undo', 'settings', () => profiles.undo());
  handle('profiles:save-current', 'settings', (name, icon) =>
    profiles.saveCurrentAs(name, typeof icon === 'string' ? icon : undefined)
  );
  handle('profiles:update-from-current', 'settings', (id) => profiles.updateFromCurrent(String(id)));
  handle('profiles:delete', 'settings', (id) => profiles.deleteProfile(String(id)));
  handle('profiles:starters-changed', 'settings', () => profiles.startersChanged());
  handle('profiles:restore-starters', 'settings', () => profiles.restoreStarters());

  // In-app updates
  handle('updates:get', 'settings', () => updates.getState());
  handle('updates:check', 'settings', () => updates.check());
  handle('updates:download', 'settings', () => updates.download());
  handle('updates:install', 'settings', () => updates.install());

  handle('diagnostics:build', 'settings', () =>
    diagnostics.buildReport({
      appVersion: app.getVersion(),
      versions: process.versions,
      settings: store.get(),
      displays: screen.getAllDisplays().map((d) => ({ ...d.size, scaleFactor: d.scaleFactor })),
      widgets: widgets.listWidgets(),
    })
  );
  handle('diagnostics:copy', 'settings', (text) => clipboard.writeText(String(text).slice(0, 20000)));

  handle('backup:export', 'settings', async () => {
    const result = await dialog.showSaveDialog(settingsWindow, {
      title: 'Save a DeskForge backup',
      defaultPath: `DeskForge backup ${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'DeskForge backup', extensions: ['json'] }],
    });
    if (result.canceled) return { saved: false };
    backup.exportTo(result.filePath, store.get(), app.getVersion());
    return { saved: true };
  });
  handle('backup:import', 'settings', async () => {
    const result = await dialog.showOpenDialog(settingsWindow, {
      title: 'Restore a DeskForge backup',
      properties: ['openFile'],
      filters: [{ name: 'DeskForge backup', extensions: ['json'] }],
    });
    if (result.canceled) return { restored: false };
    // Read and check the file first; only then keep a copy of the current
    // settings (so the restore can be undone) and replace them.
    const restoredSettings = backup.readBackup(result.filePath);
    const safetyCopy = backup.saveSafetyCopy(app.getPath('userData'), store.get());
    store.replaceAll(restoredSettings);
    widgets.reloadWidgets();
    dock.refreshDock();
    themes.startAutoSwitch();
    broadcastPreferences();
    updateTrayMenu();
    await themes.applyTheme(store.get().activeThemeId).catch(() => {});
    return { restored: true, safetyCopy: path.basename(safetyCopy) };
  });

  handle('app:open-external', 'settings', (url) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
  });
}

// Weather and units changed: reload widgets so they fetch fresh data.
function reloadWidgetData() {
  for (const win of widgets.getWindows()) win.webContents.reload();
}
