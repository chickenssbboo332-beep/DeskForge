// settings.js
// -----------
// Makes the Settings window work. Every change is sent straight to the main
// process through window.deskforge.settings (see src/preload/preload.js),
// which saves it and updates the desktop. There is no "Apply" button.

const api = window.deskforge.settings;
const $ = (id) => document.getElementById(id);

// Small helper to build an element with a class and text.
function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

// Show a short message at the bottom of the window.
let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2500);
}

// Turn a file path into a URL that an <img> or CSS background can show.
// Windows: C:\Pics\a.jpg -> file:///C:/Pics/a.jpg    Others: /home/a.jpg -> file:///home/a.jpg
function fileUrl(filePath) {
  const forward = filePath.replace(/\\/g, '/');
  return encodeURI(forward.startsWith('/') ? `file://${forward}` : `file:///${forward}`);
}

// ---------------------------------------------------------------------------
// Sidebar tabs
// ---------------------------------------------------------------------------

for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.page').forEach((page) => {
      page.classList.toggle('active', page.id === `page-${tab.dataset.page}`);
    });
  });
}

// ---------------------------------------------------------------------------
// Themes
// ---------------------------------------------------------------------------

async function renderThemes() {
  const [themes, settings] = await Promise.all([api.listThemes(), api.get()]);

  const grid = $('themeGrid');
  grid.replaceChildren();
  for (const theme of themes) {
    const card = el('button', 'theme-card');
    card.classList.toggle('active', theme.id === settings.activeThemeId);

    const preview = el('div', 'preview');
    if (theme.wallpaper) preview.style.backgroundImage = `url("${fileUrl(theme.wallpaper)}")`;
    else preview.style.background = theme.accent;

    const meta = el('div', 'meta');
    const dot = el('span', 'dot');
    dot.style.background = theme.accent;
    meta.append(dot, el('span', '', theme.name), el('span', 'mode', theme.mode));
    card.append(preview, meta);

    card.addEventListener('click', async () => {
      toast(`Applying ${theme.name}…`);
      const { problems } = await api.applyTheme(theme.id);
      toast(problems.length ? `Applied, but: ${problems.join('; ')}` : `${theme.name} applied`);
      renderThemes();
    });

    if (!theme.builtIn) {
      const remove = el('span', 'delete', '✕');
      remove.title = 'Delete this theme';
      remove.addEventListener('click', async (event) => {
        event.stopPropagation(); // don't apply the theme we're deleting
        await api.deleteTheme(theme.id);
        renderThemes();
      });
      card.append(remove);
    }
    grid.append(card);
  }

  // Fill the day/night dropdowns.
  for (const [selectId, selected] of [
    ['dayTheme', settings.autoSwitch.dayThemeId],
    ['nightTheme', settings.autoSwitch.nightThemeId],
  ]) {
    const select = $(selectId);
    select.replaceChildren(...themes.map((theme) => new Option(theme.name, theme.id)));
    select.value = selected;
  }
  $('autoSwitchEnabled').checked = settings.autoSwitch.enabled;
}

async function renderSunTimes() {
  const { sunrise, sunset, isEstimate } = await api.getSunTimes();
  const time = (date) => new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  $('sunTimes').textContent = isEstimate
    ? `Offline, so using ${time(sunrise)} and ${time(sunset)}.`
    : `Today: sunrise ${time(sunrise)}, sunset ${time(sunset)}.`;
}

$('autoSwitchEnabled').addEventListener('change', (e) => {
  api.setAutoSwitch({ enabled: e.target.checked });
  toast(e.target.checked ? 'Day and night switching is on' : 'Day and night switching is off');
});
$('dayTheme').addEventListener('change', (e) => api.setAutoSwitch({ dayThemeId: e.target.value }));
$('nightTheme').addEventListener('change', (e) => api.setAutoSwitch({ nightThemeId: e.target.value }));

// Creating a theme
let chosenWallpaper = null;

$('chooseWallpaper').addEventListener('click', async () => {
  const file = await api.chooseWallpaper();
  if (file) {
    chosenWallpaper = file;
    $('themeWallpaperName').textContent = file;
  }
});

$('themeForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const theme = await api.saveTheme({
    name: $('themeName').value.trim(),
    mode: $('themeMode').value,
    accent: $('themeAccent').value,
    wallpaper: chosenWallpaper,
  });
  event.target.reset();
  chosenWallpaper = null;
  $('themeWallpaperName').textContent = 'No image chosen';
  toast(`Saved "${theme.name}". Click it above to use it.`);
  renderThemes();
});

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

async function renderWidgets() {
  const [widgets, settings] = await Promise.all([api.listWidgets(), api.get()]);
  const list = $('widgetList');
  list.replaceChildren();

  if (!widgets.length) list.append(el('div', 'empty', 'No widgets found.'));

  for (const widget of widgets) {
    const row = el('label', 'row');
    const text = el('span', 'item-text');
    const title = el('span', '', widget.name);
    if (widget.source === 'user') title.append(el('span', 'tag', 'yours'));
    text.append(title, el('small', '', widget.description));

    const toggle = el('input', 'switch');
    toggle.type = 'checkbox';
    toggle.checked = settings.widgets.enabled.includes(widget.id);
    toggle.addEventListener('change', () => api.setWidgetEnabled(widget.id, toggle.checked));

    row.append(text, toggle);
    list.append(row);
  }
  $('widgetsOnTop').checked = settings.widgets.alwaysOnTop;
}

$('widgetsOnTop').addEventListener('change', (e) => api.setWidgetsOnTop(e.target.checked));
$('resetWidgets').addEventListener('click', () => {
  api.resetWidgetPositions();
  toast('Widgets moved back');
});
$('openWidgetsFolder').addEventListener('click', () => api.openWidgetsFolder());

// ---------------------------------------------------------------------------
// Dock
// ---------------------------------------------------------------------------

async function renderDock() {
  const settings = await api.get();
  const { dock } = settings;
  $('dockEnabled').checked = dock.enabled;
  $('dockStyle').value = dock.style;
  $('dockPosition').value = dock.position;
  $('dockIconSize').value = dock.iconSize;
  $('iconSizeValue').textContent = `${dock.iconSize}px`;

  const items = await window.deskforge.dock.getItems();
  const list = $('dockItems');
  list.replaceChildren();
  if (!items.length) list.append(el('div', 'empty', 'The dock is empty. Add some apps below.'));

  items.forEach((item, index) => {
    const row = el('div', 'row');

    const icon = el('span', 'item-icon');
    if (item.iconUrl) {
      const img = el('img');
      img.src = item.iconUrl;
      icon.append(img);
    } else {
      icon.textContent = item.icon || '📦';
    }

    const text = el('span', 'item-text');
    text.append(el('span', '', item.name), el('small', '', item.target));

    const buttons = el('span', 'inline');
    const up = el('button', 'button small', '←');
    up.title = 'Move left';
    up.disabled = index === 0;
    up.addEventListener('click', () => api.moveDockItem(index, -1).then(renderDock));
    const down = el('button', 'button small', '→');
    down.title = 'Move right';
    down.disabled = index === items.length - 1;
    down.addEventListener('click', () => api.moveDockItem(index, 1).then(renderDock));
    const remove = el('button', 'button small', 'Remove');
    remove.addEventListener('click', () => api.removeDockItem(index).then(renderDock));
    buttons.append(up, down, remove);

    row.append(icon, text, buttons);
    list.append(row);
  });
}

$('dockEnabled').addEventListener('change', (e) => api.updateDock({ enabled: e.target.checked }));
$('dockStyle').addEventListener('change', (e) => api.updateDock({ style: e.target.value }));
$('dockPosition').addEventListener('change', (e) => api.updateDock({ position: e.target.value }));
$('dockIconSize').addEventListener('input', (e) => {
  $('iconSizeValue').textContent = `${e.target.value}px`;
});
$('dockIconSize').addEventListener('change', (e) => api.updateDock({ iconSize: Number(e.target.value) }));

$('addDockApps').addEventListener('click', async () => {
  await api.chooseDockApps();
  renderDock();
});

$('dockLinkForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  let url = $('dockLinkUrl').value.trim();
  if (!url) return;
  if (!/^[a-z][a-z0-9+.-]+:/i.test(url)) url = `https://${url}`; // "youtube.com" -> "https://youtube.com"
  await api.addDockLink($('dockLinkName').value.trim(), url);
  event.target.reset();
  renderDock();
});

// ---------------------------------------------------------------------------
// General
// ---------------------------------------------------------------------------

async function renderGeneral() {
  const settings = await api.get();
  $('city').value = settings.location.city;
  $('temperatureUnit').value = settings.temperatureUnit;
  $('startAtLogin').checked = settings.startAtLogin;
  $('version').textContent = `v${settings.version}`;
}

$('locationForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const location = await api.setLocation($('city').value.trim());
    $('city').value = location.city;
    toast(`Location set to ${location.city}`);
    renderSunTimes();
  } catch (err) {
    toast(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
});
$('temperatureUnit').addEventListener('change', (e) => api.setTemperatureUnit(e.target.value));
$('startAtLogin').addEventListener('change', (e) => api.setStartAtLogin(e.target.checked));

// Links marked data-external open in the normal browser.
for (const link of document.querySelectorAll('a[data-external]')) {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    api.openExternal(link.href);
  });
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

renderThemes();
renderSunTimes();
renderWidgets();
renderDock();
renderGeneral();
