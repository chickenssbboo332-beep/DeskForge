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

// Links (and programs without an icon) get a simple drawn icon: a white line
// drawing on a dark rounded tile, like an app icon. The drawings are SVG
// paths on a 24 x 24 grid.
const GLYPHS = {
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7h7M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5h.01M8.5 18h.01M12 18h.01M15.5 18h.01"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>',
  app: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 12h6M12 9v6"/>',
};

function glyphIcon(name) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#4a4a52"/><stop offset="1" stop-color="#232328"/></linearGradient></defs>' +
    '<rect x="2" y="2" width="60" height="60" rx="16" fill="url(#g)"/>' +
    '<rect x="2.5" y="2.5" width="59" height="59" rx="15.5" fill="none" stroke="#fff" stroke-opacity=".12"/>' +
    '<g transform="translate(14 14) scale(1.5)" fill="none" stroke="#f5f5f7" stroke-width="1.6" ' +
    `stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name] || GLYPHS.app}</g></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function linkGlyph(target) {
  if (target.startsWith('ms-settings:')) return 'settings';
  if (target.startsWith('calculator:')) return 'calculator';
  if (target.startsWith('mailto:')) return 'mail';
  return 'globe';
}

// Get each item's icon so the dock can draw it. Real programs use their own
// icon from Windows. Links (and anything without an icon) get a drawn icon.
async function getItemsWithIcons() {
  const items = getItems();
  return Promise.all(
    items.map(async (item) => {
      if (item.icon) return { ...item }; // the user chose an emoji
      if (isLink(item.target)) return { ...item, iconUrl: glyphIcon(linkGlyph(item.target)) };
      try {
        const image = await app.getFileIcon(item.target, { size: 'large' });
        return { ...item, iconUrl: image.toDataURL() };
      } catch {
        return { ...item, iconUrl: glyphIcon('app') };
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
