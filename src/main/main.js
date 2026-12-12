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
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, nativeImage } = require('electron');

const store = require('./settings-store');
const themes = require('./theme-manager');
const widgets = require('./widget-manager');
const dock = require('./dock-manager');
const data = require('./data-services');
const desktop = require('./windows-desktop');

const ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');
const TRAY_ICON = path.join(__dirname, '..', '..', 'assets', 'tray-icon.png');

let tray = null;
let settingsWindow = null;

// Only allow one copy of DeskForge to run. Opening it again shows Settings.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openSettings());
  app.whenReady().then(start);
}

// DeskForge lives in the tray, so closing every window must not quit it.
app.on('window-all-closed', () => {});

function start() {
  // Windows uses this id for notifications and taskbar grouping.
  app.setAppUserModelId('com.deskforge.app');

  const isFirstRun = !fs.existsSync(store.settingsFile());
  store.get();

  registerIpcHandlers();
  createTray();
  widgets.reloadWidgets();
  dock.refreshDock();
  themes.startAutoSwitch();

  // When a theme changes, tell every open window so it can restyle itself.
  themes.events.on('theme-applied', (theme) => {
    for (const win of BrowserWindow.getAllWindows()) {
      win.webContents.send('theme:changed', theme);
    }
  });

  if (isFirstRun) openSettings();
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

  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'DeskForge Settings', click: () => openSettings() },
      { type: 'separator' },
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
      { label: 'Reload widgets', click: () => widgets.reloadWidgets() },
      { type: 'separator' },
      { label: 'Quit DeskForge', click: () => app.quit() },
    ])
  );
}

// ---------------------------------------------------------------------------
// Settings window
// ---------------------------------------------------------------------------

function openSettings() {
  if (settingsWindow) {
    settingsWindow.show();
    settingsWindow.focus();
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
  settingsWindow.once('ready-to-show', () => settingsWindow.show());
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
//   'dock'     -> the dock and the Settings window
//   'settings' -> only the Settings window
function handle(channel, allowed, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    const sender = event.sender;
    const isSettings = settingsWindow && sender === settingsWindow.webContents;
    const isDock = dock.getWindow() && sender === dock.getWindow().webContents;
    const ok =
      allowed === 'any' ||
      (allowed === 'dock' && (isDock || isSettings)) ||
      (allowed === 'settings' && isSettings);
    if (!ok) throw new Error(`DeskForge: "${channel}" is not allowed from this window`);
    return handler(...args);
  });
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
  handle('theme:get-active', 'any', () => themes.getActiveTheme());
  handle('data:weather', 'any', () => {
    const { location, temperatureUnit } = store.get();
    return data.getWeather(location, temperatureUnit);
  });
  handle('data:system-stats', 'any', () => data.getSystemStats());
  handle('data:now-playing', 'any', () => getNowPlayingShared());
  handle('data:media-control', 'any', (action) => desktop.mediaControl(action));

  // --- The dock ---
  handle('dock:get-items', 'dock', () => dock.getItemsWithIcons());
  handle('dock:get-settings', 'dock', () => store.get().dock);
  handle('dock:launch', 'dock', (index) => dock.launchItem(index));
  handle('dock:set-mouse-through', 'dock', (passThrough) => dock.setMouseThrough(passThrough));
  handle('dock:add-files', 'dock', (paths) => dock.addItems(paths.filter(Boolean)));
  handle('app:open-settings', 'dock', () => openSettings());

  // --- Settings window only ---
  handle('settings:get', 'settings', () => ({
    ...store.get(),
    startAtLogin: app.getLoginItemSettings().openAtLogin,
    platform: process.platform,
    version: app.getVersion(),
  }));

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
  handle('themes:set-auto-switch', 'settings', (changes) => {
    store.update({ autoSwitch: changes });
    themes.startAutoSwitch();
  });

  handle('settings:set-location', 'settings', async (cityName) => {
    const location = await data.findCity(cityName);
    store.update({ location });
    themes.startAutoSwitch(); // sunset time depends on where you are
    reloadWidgetData();
    return location;
  });
  handle('settings:set-temperature-unit', 'settings', (unit) => {
    store.update({ temperatureUnit: unit === 'fahrenheit' ? 'fahrenheit' : 'celsius' });
    reloadWidgetData();
  });
  handle('app:set-start-at-login', 'settings', (enabled) => {
    app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
  });

  handle('widgets:list', 'settings', () =>
    widgets.listWidgets().map(({ htmlPath, ...widget }) => widget)
  );
  handle('widgets:set-enabled', 'settings', (id, enabled) => widgets.setWidgetEnabled(id, enabled));
  handle('widgets:set-on-top', 'settings', (onTop) => {
    store.update({ widgets: { alwaysOnTop: Boolean(onTop) } });
    widgets.reloadWidgets();
  });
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
  handle('dock:add-link', 'settings', (name, url) => dock.addLink(name, url));
  handle('dock:remove-item', 'settings', (index) => dock.removeItem(index));
  handle('dock:move-item', 'settings', (index, direction) => dock.moveItem(index, direction));

  handle('app:open-external', 'settings', (url) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
  });
}

// Weather and units changed: reload widgets so they fetch fresh data.
function reloadWidgetData() {
  for (const win of widgets.getWindows()) win.webContents.reload();
}
