// dock-manager.js
// ---------------
// Creates the dock window and manages the apps pinned to it.
//
// How the dock window works:
// The window is as wide as the screen and sits along the bottom (or top)
// edge. It is completely transparent, and only the dock itself is drawn in
// the middle. Mouse clicks on the empty, see-through parts "fall through"
// to whatever is behind (see setIgnoreMouseEvents below), so the big window
// never gets in your way.
//
// Each dock item looks like:
//   { name: 'Notepad', target: 'C:\\Windows\\System32\\notepad.exe' }
// `target` can be a program, a shortcut (.lnk), a folder, or a link such as
// "https://github.com" or "ms-settings:" (opens Windows Settings).

const path = require('path');
const { app, BrowserWindow, screen, shell } = require('electron');

const store = require('./settings-store');
const { isLink, isSafeLink } = require('./validation');

const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');

let dockWindow = null;

// ---------------------------------------------------------------------------
// Dock items
// ---------------------------------------------------------------------------

function defaultItems() {
  if (process.platform === 'win32') {
    const windir = process.env.WINDIR || 'C:\\Windows';
    return [
      { name: 'File Explorer', target: path.join(windir, 'explorer.exe') },
      { name: 'Notepad', target: path.join(windir, 'System32', 'notepad.exe') },
      { name: 'Calculator', target: 'calculator:' },
      { name: 'Settings', target: 'ms-settings:' },
      { name: 'GitHub', target: 'https://github.com' },
    ];
  }
  return [
    { name: 'GitHub', target: 'https://github.com' },
    { name: 'Open-Meteo', target: 'https://open-meteo.com' },
  ];
}

function getItems() {
  return store.get().dock.items || defaultItems();
}

function saveItems(items) {
  store.update({ dock: { items } });
  refreshDock();
}

// Emoji used for links, because links don't have a file icon.
function linkEmoji(target) {
  if (target.startsWith('ms-settings:')) return '⚙️';
  if (target.startsWith('calculator:')) return '🧮';
  if (target.startsWith('mailto:')) return '✉️';
  return '🌐';
}

// Get each item's icon so the dock can draw it. Real programs use their own
// icon from Windows. Links (and anything without an icon) get an emoji.
async function getItemsWithIcons() {
  const items = getItems();
  return Promise.all(
    items.map(async (item) => {
      if (item.icon) return { ...item }; // the user chose an emoji
      if (isLink(item.target)) return { ...item, icon: linkEmoji(item.target) };
      try {
        const image = await app.getFileIcon(item.target, { size: 'large' });
        return { ...item, iconUrl: image.toDataURL() };
      } catch {
        return { ...item, icon: '📦' };
      }
    })
  );
}

// Add files or programs (for example dragged onto the dock or picked in
// Settings). The name is the file name without ".exe" or ".lnk".
function addItems(paths) {
  const files = (Array.isArray(paths) ? paths : []).filter(
    (target) => typeof target === 'string' && target.length > 0 && !isLink(target)
  );
  const added = files.map((target) => ({
    name: path.basename(target).replace(/\.(exe|lnk|url|bat|cmd)$/i, ''),
    target,
  }));
  saveItems([...getItems(), ...added]);
}

function addLink(name, target) {
  if (!isSafeLink(target)) throw new Error('That link type is not allowed in the dock');
  saveItems([...getItems(), { name: name || target, target }]);
}

function removeItem(index) {
  if (!Number.isInteger(index)) return;
  saveItems(getItems().filter((_, i) => i !== index));
}

// Move an item left (-1) or right (+1).
function moveItem(index, direction) {
  if (!Number.isInteger(index) || (direction !== 1 && direction !== -1)) return;
  const items = [...getItems()];
  const newIndex = index + direction;
  if (newIndex < 0 || newIndex >= items.length) return;
  [items[index], items[newIndex]] = [items[newIndex], items[index]];
  saveItems(items);
}

async function launchItem(index) {
  const item = Number.isInteger(index) ? getItems()[index] : null;
  if (!item) return;
  if (isLink(item.target)) {
    if (!isSafeLink(item.target)) return console.warn('[DeskForge] Refused to open an unsafe link.');
    await shell.openExternal(item.target);
  } else {
    // openPath returns an error message, or '' when it worked.
    const error = await shell.openPath(item.target);
    if (error) console.warn(`[DeskForge] Could not open ${item.target}: ${error}`);
  }
}

// ---------------------------------------------------------------------------
// The dock window
// ---------------------------------------------------------------------------

// Work out where the window goes. It has room above the icons for the
// magnify animation and the name label.
function dockBounds() {
  const { dock } = store.get();
  const area = screen.getPrimaryDisplay().workArea;
  const height = Math.round(dock.iconSize * 2.4 + 40);
  const y = dock.position === 'top' ? area.y : area.y + area.height - height;
  return { x: area.x, y, width: area.width, height };
}

function createDock() {
  if (dockWindow) return dockWindow;

  dockWindow = new BrowserWindow({
    ...dockBounds(),
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    focusable: false, // clicking the dock doesn't steal focus from your app
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
    },
  });

  // Start with clicks passing through. The dock page switches this off while
  // the mouse is over the actual dock (see src/renderer/dock/dock.js).
  dockWindow.setIgnoreMouseEvents(true, { forward: true });
  dockWindow.setAlwaysOnTop(true, 'screen-saver');

  dockWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  dockWindow.once('ready-to-show', () => dockWindow.showInactive());
  dockWindow.on('closed', () => (dockWindow = null));
  dockWindow.loadFile(path.join(__dirname, '..', 'renderer', 'dock', 'index.html'));
  return dockWindow;
}

function destroyDock() {
  if (dockWindow) dockWindow.destroy();
  dockWindow = null;
}

// Called after any dock setting changes.
function refreshDock() {
  const { dock } = store.get();
  if (!dock.enabled) return destroyDock();
  if (!dockWindow) return createDock();
  dockWindow.setBounds(dockBounds());
  dockWindow.webContents.send('dock:refresh');
}

// Fold the dock into a small handle at the screen edge, or open it again.
function setMinimised(minimised) {
  store.update({ dock: { minimised: Boolean(minimised) } });
  refreshDock();
}

function setMouseThrough(passThrough) {
  if (!dockWindow) return;
  if (passThrough) dockWindow.setIgnoreMouseEvents(true, { forward: true });
  else dockWindow.setIgnoreMouseEvents(false);
}

function getWindow() {
  return dockWindow;
}

module.exports = {
  getItemsWithIcons,
  addItems,
  addLink,
  removeItem,
  moveItem,
  launchItem,
  refreshDock,
  setMinimised,
  setMouseThrough,
  getWindow,
};
