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

// Electron wraps errors from the main process in extra words; keep the useful part.
function friendlyError(err) {
  return String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

// Turn a file path into a URL that an <img> or CSS background can show.
// Windows: C:\Pics\a.jpg -> file:///C:/Pics/a.jpg    Others: /home/a.jpg -> file:///home/a.jpg
function fileUrl(filePath) {
  const forward = filePath.replace(/\\/g, '/');
  return encodeURI(forward.startsWith('/') ? `file://${forward}` : `file:///${forward}`);
}

// ---------------------------------------------------------------------------
// Mini desktops
// ---------------------------------------------------------------------------
// A tiny drawing of a desktop: the wallpaper, a few widget tiles and the
// dock. Theme cards, profile cards and the live preview all use it, so you
// can see what something looks like before you click it.

// Line icons for the built-in widgets (same style as the sidebar icons).
// Widgets you make yourself get the "grid" icon.
const WIDGET_ICONS = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  'focus-timer': '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V10M9.5 2.5h5"/>',
  'now-playing': '<path d="M9 18V5.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  'sticky-notes': '<path d="M5 3.5h14c.8 0 1.5.7 1.5 1.5v9.5l-6 6H5c-.8 0-1.5-.7-1.5-1.5V5c0-.8.7-1.5 1.5-1.5z"/><path d="M14.5 20.5V16c0-.8.7-1.5 1.5-1.5h4.5"/>',
  'system-stats': '<path d="M3.5 20.5h17M6.5 17v-5M11 17V6.5M15.5 17v-8M20 17v-3"/>',
  weather: '<path d="M7 18.5a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 9a4.5 4.5 0 0 1 .5 9.5z"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
};

// The icons above are fixed text in this file (never user input), so
// using innerHTML for them is safe.
function widgetIcon(id) {
  const icon = el('span', 'widget-icon');
  icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WIDGET_ICONS[id] || WIDGET_ICONS.grid}</svg>`;
  return icon;
}

// theme:       the theme to draw ({ wallpaper, accent, mode })
// widgetIds:   which widgets are on
// dock:        { enabled, style, position }
// dockItems:   the real dock apps (optional), to show their icons
// widgetNames: { id: name } to label the tiles (optional, for the big preview)
function miniDesktop({ theme, widgetIds = [], dock, dockItems = [], widgetNames = null }) {
  const root = el('div', 'mini-desktop');
  root.dataset.mode = theme?.mode || 'dark';
  root.style.setProperty('--mini-accent', theme?.accent || '#4f8cff');
  if (theme?.wallpaper) root.style.backgroundImage = `url("${fileUrl(theme.wallpaper)}")`;
  else root.style.backgroundColor = theme?.accent || '#26262b';

  const tiles = el('div', 'mini-widgets');
  for (const id of widgetIds.slice(0, widgetNames ? 6 : 4)) {
    const tile = el('span', 'mini-tile');
    tile.append(widgetIcon(id));
    if (widgetNames) {
      const label = el('b', '', widgetNames[id] || id);
      // The clock tile shows the real time (see tickClock below).
      if (id === 'clock') label.dataset.liveClock = '';
      tile.append(label);
    }
    tiles.append(tile);
  }
  root.append(tiles);

  if (dock?.enabled) {
    const bar = el('div', `mini-dock ${dock.style === 'bar' ? 'bar' : 'dock'}`);
    bar.classList.toggle('top', dock.position === 'top');
    const count = Math.min(Math.max(dockItems.length, 5), 8);
    for (let i = 0; i < count; i++) {
      const app = el('i');
      const item = dockItems[i];
      if (item?.iconUrl) {
        const img = el('img');
        img.src = item.iconUrl;
        img.alt = '';
        app.append(img);
      } else if (item?.icon) {
        app.textContent = item.icon;
      } else if (i === 2) {
        app.className = 'accent';
      }
      bar.append(app);
    }
    root.append(bar);
  }
  return root;
}

// ---------------------------------------------------------------------------
// Sidebar tabs
// ---------------------------------------------------------------------------

function showPage(name) {
  if (!document.getElementById(`page-${name}`)) return;
  document.querySelectorAll('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.page === name);
    t.setAttribute('aria-selected', String(t.dataset.page === name));
  });
  document.querySelectorAll('.page').forEach((page) => {
    page.classList.toggle('active', page.id === `page-${name}`);
  });
  // The Desktop page shows things that can change outside Settings.
  if (name === 'desktop') renderDesktop();
  if (name === 'live') renderLiveWallpaper();
  if (name === 'packs') renderPacks();
}

for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => showPage(tab.dataset.page));
}

// The tray or quick launcher can ask for a page, e.g. "Manage widgets".
api.onOpenPage(showPage);

// "Music player" in the sidebar opens the Music window.
document.getElementById('openMusic').addEventListener('click', () => window.deskforge.openMusic());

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

    // A clock, the weather and a dock on top of the wallpaper, in the
    // theme's own colours, so you can see the whole look.
    const preview = miniDesktop({ theme, widgetIds: ['clock', 'weather'], dock: { enabled: true, style: 'dock' } });
    preview.classList.add('preview');

    const meta = el('div', 'meta');
    const dot = el('span', 'dot');
    dot.style.background = theme.accent;
    meta.append(dot, el('span', '', theme.name), el('span', 'mode', theme.mode));
    card.append(preview, meta);

    card.addEventListener('click', async () => {
      toast(`Applying ${theme.name}…`);
      try {
        const { problems } = await api.applyTheme(theme.id);
        toast(problems.length ? `Applied, but: ${problems.join('; ')}` : `${theme.name} applied`);
      } catch (err) {
        toast(`Couldn't apply ${theme.name}: ${friendlyError(err)}`);
      }
      renderThemes();
      renderLive();
      renderLiveWallpaper();
    });

    if (!theme.builtIn) {
      const remove = el('span', 'delete', '✕');
      remove.title = `Delete ${theme.name}`;
      remove.setAttribute('role', 'button');
      remove.setAttribute('aria-label', `Delete ${theme.name}`);
      remove.tabIndex = 0;
      const deleteTheme = async (event) => {
        event.stopPropagation(); // don't apply the theme we're deleting
        event.preventDefault();
        await api.deleteTheme(theme.id);
        toast(`Deleted ${theme.name}`);
        renderThemes();
      };
      remove.addEventListener('click', deleteTheme);
      remove.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') deleteTheme(event);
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

  const active = themes.find((theme) => theme.id === settings.activeThemeId) || themes[0];
  setBackdrop(active);
  renderWindowsLook(settings, active);
}

// The blurred wallpaper behind the window follows the active theme. It
// fades out, swaps the picture, and fades back in, so it never "jumps".
let backdropUrl = null;
function setBackdrop(theme) {
  const url = theme?.wallpaper ? fileUrl(theme.wallpaper) : null;
  if (url === backdropUrl) return;
  backdropUrl = url;
  const backdrop = $('backdrop');
  const show = () => {
    backdrop.style.backgroundImage = url ? `url("${url}")` : '';
    backdrop.style.backgroundColor = url ? '' : theme?.accent || '';
    requestAnimationFrame(() => backdrop.classList.remove('fading'));
  };
  if (!backdrop.style.backgroundImage) return show();
  backdrop.classList.add('fading');
  // Load the new picture while the old one fades, then swap.
  const img = new Image();
  img.onload = img.onerror = () => setTimeout(show, 250);
  img.src = url || '';
  if (!url) setTimeout(show, 250);
}

// Windows accent colour and cursors
let lookAccent = '#4f8cff'; // the active theme's accent, for the cursor preview

async function renderCursorPreview() {
  const preview = $('cursorPreview');
  const style = $('cursorStyle').value;
  preview.replaceChildren();
  preview.style.cursor = '';
  if (style === 'off') return;
  // The main process draws the same cursors it would give Windows.
  const images = await api.previewCursors(style, lookAccent);
  for (const role of ['Arrow', 'Hand', 'IBeam']) {
    const img = el('img');
    img.src = images[role].url;
    img.alt = '';
    // Hovering each picture shows that cursor for real.
    img.style.cursor = `url("${images[role].url}") ${images[role].hotX} ${images[role].hotY}, auto`;
    preview.append(img);
  }
}

function renderWindowsLook(settings, activeTheme) {
  const onWindows = settings.platform === 'win32';
  lookAccent = activeTheme?.accent || lookAccent;
  $('windowsAccent').checked = settings.windowsLook.accent;
  $('cursorStyle').value = settings.windowsLook.cursor;
  $('restoreLookRow').hidden = !settings.canRestoreLook;
  if (!onWindows) {
    $('windowsLookNote').textContent = 'These options only change anything on Windows. You can still preview the cursors here.';
  }
  renderCursorPreview();
}

async function updateWindowsLook(changes, message) {
  try {
    const { windowsLook, problems, canRestore } = await api.updateWindowsLook(changes);
    $('windowsAccent').checked = windowsLook.accent;
    $('cursorStyle').value = windowsLook.cursor;
    $('restoreLookRow').hidden = !canRestore;
    toast(problems.length ? `Done, but: ${problems.join('; ')}` : message);
  } catch (err) {
    toast(`Couldn't change the Windows look: ${friendlyError(err)}`);
  }
  renderCursorPreview();
}

$('windowsAccent').addEventListener('change', (e) =>
  updateWindowsLook(
    { accent: e.target.checked },
    e.target.checked ? 'Windows now uses the theme colour' : 'Your Windows accent colour is back'
  )
);
$('cursorStyle').addEventListener('change', (e) =>
  updateWindowsLook(
    { cursor: e.target.value },
    e.target.value === 'off' ? "Windows' own cursors are back" : 'Cursors changed'
  )
);
$('restoreLook').addEventListener('click', async () => {
  try {
    const { windowsLook, problems, canRestore } = await api.restoreWindowsLook();
    $('windowsAccent').checked = windowsLook.accent;
    $('cursorStyle').value = windowsLook.cursor;
    $('restoreLookRow').hidden = !canRestore;
    toast(problems.length ? `Restored, but: ${problems.join('; ')}` : 'Your Windows look is restored');
  } catch (err) {
    toast(`Couldn't restore: ${friendlyError(err)}`);
  }
  renderCursorPreview();
});

async function renderSunTimes() {
  const { sunrise, sunset, isEstimate } = await api.getSunTimes();
  const time = (date) => window.deskforge.formatTime(date);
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

// Draw the preview with the form's current choices. The preview has its own
// copies of the theme variables, so the rest of the window doesn't change.
function updatePreview() {
  const preview = $('themePreview');
  const accent = $('themeAccent').value;
  const dark = $('themeMode').value === 'dark';
  const r = parseInt(accent.slice(1, 3), 16);
  const g = parseInt(accent.slice(3, 5), 16);
  const b = parseInt(accent.slice(5, 7), 16);
  preview.style.setProperty('--df-accent', accent);
  preview.style.setProperty('--df-accent-soft', `rgba(${r}, ${g}, ${b}, 0.2)`);
  preview.style.setProperty('--df-surface', dark ? 'rgba(14, 14, 16, 0.46)' : 'rgba(255, 255, 255, 0.58)');
  preview.style.setProperty('--df-text', dark ? '#f5f5f7' : '#111114');
  preview.style.setProperty('--df-text-muted', dark ? 'rgba(245, 245, 247, 0.56)' : 'rgba(17, 17, 20, 0.55)');
  preview.style.backgroundImage = chosenWallpaper ? `url("${fileUrl(chosenWallpaper)}")` : '';
}

function showSuggestions(colours) {
  const swatches = $('swatches');
  swatches.replaceChildren();
  for (const colour of colours) {
    const swatch = el('button', 'swatch');
    swatch.type = 'button';
    swatch.style.background = colour;
    swatch.title = colour;
    swatch.setAttribute('aria-label', `Use accent colour ${colour}`);
    swatch.addEventListener('click', () => {
      $('themeAccent').value = colour;
      updatePreview();
    });
    swatches.append(swatch);
  }
  $('suggestionRow').hidden = colours.length === 0;
}

$('chooseWallpaper').addEventListener('click', async () => {
  const file = await api.chooseWallpaper();
  if (!file) return;
  chosenWallpaper = file;
  $('themeWallpaperName').textContent = file;
  try {
    // Pick the wallpaper's best colour and a matching mode to start with.
    const { colours, mode } = await api.suggestColours(file);
    showSuggestions(colours);
    if (colours[0]) $('themeAccent').value = colours[0];
    $('themeMode').value = mode;
  } catch (err) {
    showSuggestions([]);
    toast(friendlyError(err));
  }
  updatePreview();
});

$('themeAccent').addEventListener('input', updatePreview);
$('themeMode').addEventListener('change', updatePreview);
updatePreview();

$('themeForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  let theme;
  try {
    theme = await api.saveTheme({
      name: $('themeName').value.trim(),
      mode: $('themeMode').value,
      accent: $('themeAccent').value,
      wallpaper: chosenWallpaper,
    });
  } catch (err) {
    return toast(friendlyError(err));
  }
  event.target.reset();
  chosenWallpaper = null;
  $('themeWallpaperName').textContent = 'No image chosen';
  showSuggestions([]);
  updatePreview();
  toast(`Saved "${theme.name}". Click it above to use it.`);
  renderThemes();
});

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

// One line on a profile card: a small grey label, then the value.
function detail(label, value) {
  const item = el('li');
  item.append(el('span', 'detail-label', label), document.createTextNode(value));
  return item;
}

// A button that needs two clicks, for things that are hard to undo: the
// first click asks "Sure?", the second does it. (No pop-up dialog.)
function confirmButton(button, question, action) {
  const label = button.textContent;
  let timer;
  button.addEventListener('click', () => {
    if (!button.classList.contains('confirm')) {
      button.classList.add('confirm');
      button.textContent = question;
      timer = setTimeout(() => {
        button.classList.remove('confirm');
        button.textContent = label;
      }, 3500);
      return;
    }
    clearTimeout(timer);
    action();
  });
}

async function renderProfiles() {
  const [settings, themes, widgets, startersChanged] = await Promise.all([
    api.get(),
    api.listThemes(),
    api.listWidgets(),
    api.startersChanged(),
  ]);
  const themeName = (id) => themes.find((t) => t.id === id)?.name || 'missing theme';
  const widgetName = (id) => widgets.find((w) => w.id === id)?.name || id;

  const grid = $('profileGrid');
  grid.replaceChildren();
  if (!settings.profiles.length) grid.append(el('div', 'empty', 'No profiles yet. Save one below.'));

  for (const profile of settings.profiles) {
    const card = el('div', 'profile-card');
    card.classList.toggle('active', profile.id === settings.activeProfileId);

    const title = el('div', 'profile-title');
    title.append(el('span', 'profile-icon', profile.icon), el('strong', '', profile.name));
    if (profile.id === settings.activeProfileId) title.append(el('span', 'tag', 'on'));

    // What this profile's desktop looks like.
    const preview = miniDesktop({
      theme: themes.find((t) => t.id === profile.themeId),
      widgetIds: profile.widgetsEnabled,
      dock: profile.dock,
    });

    const details = el('ul', 'profile-details');
    details.append(
      detail('Theme', themeName(profile.themeId)),
      detail('Widgets', profile.widgetsEnabled.map(widgetName).join(', ') || 'None'),
      detail(
        'Dock',
        profile.dock.enabled
          ? `${profile.dock.style === 'bar' ? 'Floating bar' : 'Dock'}${profile.dock.autoHide ? ', auto-hide' : ''}`
          : 'Hidden'
      )
    );

    const buttons = el('div', 'inline');
    const use = el('button', 'button primary small', 'Use');
    use.addEventListener('click', async () => {
      try {
        await api.applyProfile(profile.id);
        toast(`${profile.name} is on`);
      } catch (err) {
        toast(friendlyError(err));
      }
      renderAll();
    });
    const update = el('button', 'button small', 'Update');
    update.title = 'Replace this profile with your current desktop';
    update.setAttribute('aria-label', `Update ${profile.name} with your current desktop`);
    // "Update" replaces the profile with whatever is on screen now, so it
    // asks first: clicking it by mistake made every profile the same.
    confirmButton(update, 'Replace it?', async () => {
      await api.updateProfile(profile.id);
      toast(`${profile.name} now matches your desktop`);
      renderProfiles();
    });
    const remove = el('button', 'button small', 'Delete');
    remove.setAttribute('aria-label', `Delete ${profile.name}`);
    confirmButton(remove, 'Delete it?', async () => {
      await api.deleteProfile(profile.id);
      toast(`Deleted ${profile.name}`);
      renderProfiles();
    });
    buttons.append(use, update, remove);

    card.append(preview, title, details, buttons);
    grid.append(card);
  }

  $('startersNotice').hidden = !startersChanged;

  $('undoNotice').hidden = !settings.previousDesktop;
  if (settings.previousDesktop) {
    $('undoText').textContent = `Want your old desktop back? It used the ${themeName(settings.previousDesktop.themeId)} theme.`;
  }
}

$('restoreStarters').addEventListener('click', async () => {
  await api.restoreStarters();
  toast('Focus, Study and Gaming are back');
  renderProfiles();
});

$('undoProfile').addEventListener('click', async () => {
  await api.undoProfile();
  toast('Your desktop is back');
  renderAll();
});

$('profileForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const profile = await api.saveProfile($('profileName').value, $('profileIcon').value);
    toast(`Saved ${profile.name}`);
    $('profileName').value = '';
    renderProfiles();
  } catch (err) {
    toast(friendlyError(err));
  }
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
    const icon = el('span', 'item-icon');
    icon.append(widgetIcon(widget.id));
    const text = el('span', 'item-text');
    const title = el('span', '', widget.name);
    if (widget.source === 'user') title.append(el('span', 'tag', 'yours'));
    text.append(title, el('small', '', widget.description));

    const toggle = el('input', 'switch');
    toggle.type = 'checkbox';
    toggle.checked = settings.widgets.enabled.includes(widget.id);
    toggle.setAttribute('aria-label', `Show ${widget.name}`);
    toggle.addEventListener('change', async () => {
      await api.setWidgetEnabled(widget.id, toggle.checked);
      renderLive();
    });

    // Size and opacity for this widget.
    const options = { scale: 1, opacity: 1, ...settings.widgets.options[widget.id] };
    const size = optionSelect(`${widget.name} size`, options.scale, [
      [0.75, '75%'], [1, '100%'], [1.25, '125%'], [1.5, '150%'],
    ]);
    size.addEventListener('change', () => api.setWidgetOptions(widget.id, { scale: Number(size.value) }));
    const opacity = optionSelect(`${widget.name} opacity`, options.opacity, [
      [1, 'Solid'], [0.85, '85%'], [0.7, '70%'], [0.5, '50%'],
    ]);
    opacity.addEventListener('change', () =>
      api.setWidgetOptions(widget.id, { opacity: Number(opacity.value) })
    );

    // Clicking the selects shouldn't flip the switch (they're inside the label).
    const controls = el('span', 'inline');
    controls.addEventListener('click', (event) => event.preventDefault());
    controls.append(size, opacity);

    row.append(icon, text, controls, toggle);
    list.append(row);
  }
  $('widgetsOnTop').checked = settings.widgets.alwaysOnTop;
  $('widgetsLocked').checked = settings.widgets.locked;
}

// A small dropdown for widget size/opacity. `choices` is [[value, label], ...].
function optionSelect(label, current, choices) {
  const select = el('select', 'compact');
  select.setAttribute('aria-label', label);
  for (const [value, text] of choices) select.append(new Option(text, value));
  // Pick the closest choice, in case the saved value is in between.
  const closest = choices.reduce((a, b) => (Math.abs(b[0] - current) < Math.abs(a[0] - current) ? b : a));
  select.value = String(closest[0]);
  return select;
}

$('widgetsOnTop').addEventListener('change', (e) => api.setWidgetsOnTop(e.target.checked));
$('widgetsLocked').addEventListener('change', (e) => {
  api.setWidgetsLocked(e.target.checked);
  toast(e.target.checked ? 'Widgets locked in place' : 'Widgets can be moved again');
});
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
  $('dockAutoHide').checked = dock.autoHide;

  const [items, themes] = await Promise.all([window.deskforge.dock.getItems(), api.listThemes()]);
  dockSampleItems = items;
  const theme = themes.find((t) => t.id === settings.activeThemeId);
  $('dockStage').style.backgroundImage = theme?.wallpaper ? `url("${fileUrl(theme.wallpaper)}")` : '';
  renderDockSample(dock);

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
    up.setAttribute('aria-label', `Move ${item.name} left`);
    up.disabled = index === 0;
    up.addEventListener('click', () => api.moveDockItem(index, -1).then(renderDock));
    const down = el('button', 'button small', '→');
    down.title = 'Move right';
    down.setAttribute('aria-label', `Move ${item.name} right`);
    down.disabled = index === items.length - 1;
    down.addEventListener('click', () => api.moveDockItem(index, 1).then(renderDock));
    const remove = el('button', 'button small', 'Remove');
    remove.setAttribute('aria-label', `Remove ${item.name}`);
    remove.addEventListener('click', () => api.removeDockItem(index).then(renderDock));
    buttons.append(up, down, remove);

    row.append(icon, text, buttons);
    list.append(row);
  });
}

// The live copy of the dock at the top of the Dock page.
let dockSampleItems = [];
function renderDockSample(dock) {
  const sample = $('dockSample');
  sample.className = `dock-sample ${dock.style === 'bar' ? 'bar' : 'dock'}`;
  sample.classList.toggle('off', !dock.enabled);
  sample.style.setProperty('--size', `${dock.iconSize}px`);
  sample.replaceChildren();
  // Show your real apps, or a few blank ones while the dock is empty.
  const items = dockSampleItems.length ? dockSampleItems.slice(0, 12) : Array(5).fill(null);
  for (const item of items) {
    const app = el('span', 'dock-app');
    if (item?.iconUrl) {
      const img = el('img');
      img.src = item.iconUrl;
      img.alt = '';
      app.append(img);
    } else if (item) {
      app.textContent = item.icon || '📦';
    }
    if (item) app.title = item.name;
    sample.append(app);
  }
}

// Read the dock options from the form (used while you change them).
function dockFormValues() {
  return {
    enabled: $('dockEnabled').checked,
    style: $('dockStyle').value,
    iconSize: Number($('dockIconSize').value),
  };
}

// Save one dock option, then redraw both previews.
async function changeDock(changes) {
  renderDockSample(dockFormValues());
  await api.updateDock(changes);
  renderLive();
}

$('dockEnabled').addEventListener('change', (e) => changeDock({ enabled: e.target.checked }));
$('dockStyle').addEventListener('change', (e) => changeDock({ style: e.target.value }));
$('dockPosition').addEventListener('change', (e) => changeDock({ position: e.target.value }));
$('dockAutoHide').addEventListener('change', (e) => changeDock({ autoHide: e.target.checked }));
$('dockIconSize').addEventListener('input', (e) => {
  $('iconSizeValue').textContent = `${e.target.value}px`;
  renderDockSample(dockFormValues()); // the sample grows as you drag
});
$('dockIconSize').addEventListener('change', (e) => changeDock({ iconSize: Number(e.target.value) }));

$('addDockApps').addEventListener('click', async () => {
  await api.chooseDockApps();
  renderDock();
});

$('dockLinkForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  let url = $('dockLinkUrl').value.trim();
  if (!url) return;
  if (!/^[a-z][a-z0-9+.-]+:/i.test(url)) url = `https://${url}`; // "youtube.com" -> "https://youtube.com"
  try {
    await api.addDockLink($('dockLinkName').value.trim(), url);
  } catch (err) {
    return toast(friendlyError(err));
  }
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
  $('timeFormat').value = settings.timeFormat;
  $('launcherShortcut').value = settings.launcherShortcut;
  showLauncherStatus(settings.launcherStatus);
  $('reduceMotion').checked = settings.reduceMotion;
  $('version').textContent = `v${settings.version}`;
  $('recoveredNotice').hidden = !settings.recoveredBackup;
}

$('locationForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const location = await api.setLocation($('city').value.trim());
    $('city').value = location.city;
    toast(`Location set to ${location.city}`);
    renderSunTimes();
  } catch (err) {
    toast(friendlyError(err));
  }
});
$('temperatureUnit').addEventListener('change', (e) => api.setTemperatureUnit(e.target.value));
$('startAtLogin').addEventListener('change', (e) => api.setStartAtLogin(e.target.checked));
function showLauncherStatus(status) {
  const text = $('launcherStatus');
  text.classList.toggle('error', Boolean(status && !status.ok));
  if (status && !status.ok) text.textContent = status.error;
  else if (!$('launcherShortcut').value) text.textContent = 'Off. You can still open it from the tray menu.';
  else text.textContent = 'Press it anywhere to search apps, themes, profiles and actions.';
}

$('launcherShortcut').addEventListener('change', async (e) => {
  const status = await api.setLauncherShortcut(e.target.value);
  showLauncherStatus(status);
  if (status.ok && status.shortcut) toast('Shortcut saved');
});
$('tryLauncher').addEventListener('click', () => api.openLauncher());

$('timeFormat').addEventListener('change', (e) => api.setPreferences({ timeFormat: e.target.value }));
$('reduceMotion').addEventListener('change', (e) => api.setPreferences({ reduceMotion: e.target.checked }));

$('exportBackup').addEventListener('click', async () => {
  try {
    const { saved } = await api.exportBackup();
    if (saved) toast('Backup saved');
  } catch (err) {
    toast(`Couldn't save the backup: ${friendlyError(err)}`);
  }
});
$('importBackup').addEventListener('click', async () => {
  try {
    const { restored } = await api.importBackup();
    if (!restored) return;
    toast('Backup restored');
    renderAll();
  } catch (err) {
    toast(friendlyError(err));
  }
});

// Keep the sunrise/sunset text in the chosen clock style.
window.deskforge.onPreferencesChange(() => renderSunTimes());

// Diagnostics report for bug reports.
$('showDiagnostics').addEventListener('click', async () => {
  $('diagnosticsText').value = await api.buildDiagnostics();
  $('diagnosticsBox').hidden = false;
});
$('copyDiagnostics').addEventListener('click', async () => {
  await api.copyText($('diagnosticsText').value);
  toast('Report copied. Paste it into your GitHub issue.');
});
$('reportBug').addEventListener('click', () =>
  api.openExternal('https://github.com/chickenssbboo332-beep/deskforge/issues/new')
);

// ---------------------------------------------------------------------------
// Updates (General page): check GitHub for a newer DeskForge and install it
// without downloading the installer by hand. The main process does the work
// (src/main/update-manager.js); this only draws what it tells us.
// ---------------------------------------------------------------------------

const UPDATE_WORDS = {
  idle: () => 'Get new versions here, without downloading the installer again.',
  checking: () => 'Looking for a new version…',
  'up-to-date': () => "You're up to date. DeskForge also checks by itself every few hours.",
  available: (s) => `Version ${s.latest} is ready to download. Your themes, widgets and settings are kept.`,
  downloading: (s) => `Downloading version ${s.latest}…`,
  downloaded: (s) =>
    `Version ${s.latest} is downloaded. DeskForge will close for a few seconds, update, and open again.`,
  error: (s) => s.error,
  unsupported: (s) =>
    s.reason === 'source'
      ? "You're running DeskForge from its source code, so update it with git pull instead. This button works in the installed app."
      : s.reason === 'platform'
        ? 'In-app updates are for the Windows app. On Linux, update your copy with git pull.'
        : 'Updates are switched off for this copy.',
};

function renderUpdates(state) {
  if (!state) return;
  const busy = state.status === 'checking' || state.status === 'downloading';
  $('updateCurrent').textContent = `v${state.current}`;
  const text = $('updateText');
  text.textContent = (UPDATE_WORDS[state.status] || UPDATE_WORDS.idle)(state);
  text.classList.toggle('error', state.status === 'error');
  $('checkUpdates').hidden = ['available', 'downloading', 'downloaded', 'unsupported'].includes(state.status);
  $('checkUpdates').disabled = busy;
  $('checkUpdates').textContent = state.status === 'checking' ? 'Checking…' : 'Check for updates';
  $('downloadUpdate').hidden = state.status !== 'available';
  $('installUpdate').hidden = state.status !== 'downloaded';
  $('updateProgress').hidden = state.status !== 'downloading';
  $('updatePercent').textContent = `${state.percent || 0}%`;
  $('updateBar').style.transform = `scaleX(${(state.percent || 0) / 100})`;
  const showNotes = Boolean(state.notes) && ['available', 'downloading', 'downloaded'].includes(state.status);
  $('updateNotesBox').hidden = !showNotes;
  $('updateNotes').textContent = state.notes || ''; // textContent: notes come from the internet
}

$('checkUpdates').addEventListener('click', async () => renderUpdates(await api.checkForUpdates()));
$('downloadUpdate').addEventListener('click', async () => renderUpdates(await api.downloadUpdate()));
$('installUpdate').addEventListener('click', () => api.installUpdate());
api.onUpdateState(renderUpdates);
api.getUpdateState().then(renderUpdates);

// Links marked data-external open in the normal browser.
for (const link of document.querySelectorAll('a[data-external]')) {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    api.openExternal(link.href);
  });
}

// ---------------------------------------------------------------------------
// Welcome tour (shown once, on first run)
// ---------------------------------------------------------------------------

let tourStep = 1;
const TOUR_STEPS = 4;

function showTourStep(step) {
  tourStep = step;
  document.querySelectorAll('.tour-step').forEach((section) => {
    section.hidden = Number(section.dataset.step) !== step;
  });
  document.querySelectorAll('.tour-progress span').forEach((dot, i) => dot.classList.toggle('done', i < step));
  $('tourBack').hidden = step === 1;
  $('tourNext').textContent = step === TOUR_STEPS ? 'Start using DeskForge' : 'Next';
  // Move keyboard focus into the new step, for keyboard and screen reader users.
  document.querySelector(`.tour-step[data-step="${step}"] h1`).focus();
}

// A row of big choice buttons; only one can be picked.
function choiceButton(container, { label, detail, icon, background }, onPick) {
  const button = el('button', 'tour-choice');
  button.type = 'button';
  if (background) {
    const preview = el('span', 'tour-choice-preview');
    preview.style.backgroundImage = background;
    button.append(preview);
  }
  if (icon && !background) button.append(el('span', 'tour-choice-icon', icon));
  const text = el('span', 'tour-choice-text');
  text.append(el('strong', '', label));
  if (detail) text.append(el('small', '', detail));
  button.append(text);
  button.addEventListener('click', async () => {
    container.querySelectorAll('.tour-choice').forEach((b) => b.classList.toggle('picked', b === button));
    await onPick();
  });
  container.append(button);
  return button;
}

// Draw the theme choices (again when step 2 opens, since a profile may
// have changed the theme in step 1).
async function renderTourThemes() {
  const [themes, settings] = await Promise.all([api.listThemes(), api.get()]);
  const themeBox = $('tourThemes');
  themeBox.replaceChildren();
  for (const theme of themes.filter((t) => t.builtIn)) {
    const button = choiceButton(
      themeBox,
      { label: theme.name, detail: theme.mode === 'dark' ? 'Dark' : 'Light', background: theme.wallpaper ? `url("${fileUrl(theme.wallpaper)}")` : '' },
      () => api.applyTheme(theme.id)
    );
    button.classList.toggle('picked', theme.id === settings.activeThemeId);
  }
}

async function openTour() {
  const settings = await api.get();
  const profileBox = $('tourProfiles');
  profileBox.replaceChildren();
  for (const profile of settings.profiles) {
    choiceButton(
      profileBox,
      { label: profile.name, icon: profile.icon, detail: `${profile.widgetsEnabled.length} widgets, ${profile.dock.enabled ? (profile.dock.style === 'bar' ? 'floating bar' : 'dock') : 'no dock'}` },
      async () => {
        await api.applyProfile(profile.id);
      }
    );
  }
  choiceButton(profileBox, { label: 'Just the basics', icon: '🧩', detail: 'Clock, weather, music and system stats' }, () =>
    api.undoProfile()
  ).classList.add('picked');

  $('tourCity').value = settings.location.city;
  $('tourAutoSwitch').checked = settings.autoSwitch.enabled;
  $('tour').hidden = false;
  showTourStep(1);
}

async function closeTour() {
  $('tour').hidden = true;
  await api.finishTour();
  renderAll();
}

$('tourNext').addEventListener('click', async () => {
  if (tourStep === TOUR_STEPS) return closeTour();
  if (tourStep === 1) await renderTourThemes();
  showTourStep(tourStep + 1);
});
$('tourBack').addEventListener('click', () => showTourStep(Math.max(1, tourStep - 1)));
$('tourSkip').addEventListener('click', closeTour);
$('tour').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeTour();
});

$('tourCityForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const location = await api.setLocation($('tourCity').value.trim());
    $('tourCityResult').textContent = `✓ ${location.city}`;
  } catch (err) {
    $('tourCityResult').textContent = friendlyError(err);
  }
});
$('tourAutoSwitch').addEventListener('change', (e) =>
  api.setAutoSwitch({ enabled: e.target.checked, dayThemeId: 'daybreak', nightThemeId: 'midnight' })
);

// ---------------------------------------------------------------------------
// Desktop: features that work on all of Windows
// ---------------------------------------------------------------------------

let snapLayouts = [];
let snapStep = 0;

// A little picture of each layout: a screen with its zones drawn in.
function layoutPicture(layout) {
  const screenBox = el('span', 'layout-screen');
  for (const [x, y, w, h] of layout.zones) {
    const zone = el('span', 'layout-zone');
    Object.assign(zone.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });
    screenBox.append(zone);
  }
  return screenBox;
}

async function renderDesktop() {
  const settings = await api.get();
  if (settings.platform !== 'win32') {
    $('desktopNote').textContent =
      'These features change how Windows itself works, so they only do something on Windows. You can still look around.';
  }
  if (!snapLayouts.length) snapLayouts = await api.listSnapLayouts();
  if (!taskbarStyles.length) taskbarStyles = await api.listTaskbarStyles();
  if (!cornerActions.length) cornerActions = await api.listCornerActions();
  renderScenes(settings);
  renderFocusDim(settings);
  renderCorners(settings);
  renderTaskbar(settings);
  if (settings.platform === 'win32' && (settings.snapZones.enabled || settings.focusDim.enabled || settings.taskbar.style !== 'off')) {
    api.getDesktopStatus().then((status) => {
      if (status.available && !status.working) {
        $('desktopNote').textContent = `DeskForge couldn't start its Windows helper, so these features may not work: ${status.error || 'no answer'}`;
      }
    });
  }
  const snapSettings = settings.snapZones;
  $('snapEnabled').checked = snapSettings.enabled;
  $('snapGap').value = String(snapSettings.gap);
  const picker = $('snapLayouts');
  picker.replaceChildren(
    ...snapLayouts.map((layout) => {
      const choice = el('button', 'layout-choice');
      choice.type = 'button';
      choice.setAttribute('role', 'radio');
      choice.setAttribute('aria-checked', String(layout.id === snapSettings.layout));
      choice.title = layout.name;
      choice.append(layoutPicture(layout), el('span', 'layout-name', layout.name));
      choice.addEventListener('click', async () => {
        await api.updateSnapZones({ layout: layout.id });
        snapStep = 0;
        renderDesktop();
      });
      return choice;
    })
  );
}

// Startup scenes
let sceneDraft = null; // the scene being edited, or null

// A little picture of the layout with each app's name in its zone.
function scenePicture(scene) {
  const layout = snapLayouts.find((l) => l.id === scene.layout) || snapLayouts[0];
  const picture = layoutPicture(layout);
  picture.classList.add('scene-picture');
  [...picture.children].forEach((zone, index) => {
    const names = scene.apps.filter((app) => app.zone === index).map((app) => app.name);
    zone.append(el('span', 'scene-zone-label', names.join(', ')));
  });
  return picture;
}

function renderScenes(settings) {
  const list = $('sceneList');
  list.replaceChildren(
    ...settings.scenes.map((scene) => {
      const card = el('div', 'scene-card');
      const text = el('div', 'scene-text');
      text.append(
        el('strong', '', scene.name),
        el('small', '', scene.apps.length ? scene.apps.map((a) => a.name).join(' · ') : 'No apps yet')
      );
      const run = el('button', 'button primary', 'Open');
      run.type = 'button';
      run.addEventListener('click', async () => {
        run.disabled = true;
        toast(`Opening ${scene.name}…`);
        try {
          const result = await api.runScene(scene.id);
          const notes = [];
          if (result.notFound.length) notes.push(`couldn't find the window for ${result.notFound.join(', ')}`);
          if (result.problems.length) notes.push(result.problems.join('; '));
          toast(notes.length ? `${scene.name} is open, but ${notes.join('; ')}` : `${scene.name} is ready`);
        } catch (err) {
          toast(`Couldn't open the scene: ${friendlyError(err)}`);
        }
        run.disabled = false;
      });
      const edit = el('button', 'button', 'Edit');
      edit.type = 'button';
      edit.addEventListener('click', () => openSceneEditor(structuredClone(scene)));
      const remove = confirmDelete(scene);
      const buttons = el('div', 'inline');
      buttons.append(run, edit, remove);
      card.append(scenePicture(scene), text, buttons);
      return card;
    })
  );
  if (!settings.scenes.length && !sceneDraft) list.append(el('p', 'scene-empty', 'No scenes yet.'));
}

// Delete needs a second click, so a slip of the mouse can't lose a scene.
function confirmDelete(scene) {
  const button = el('button', 'button', 'Delete');
  button.type = 'button';
  let armed = false;
  button.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      button.textContent = 'Sure?';
      setTimeout(() => {
        armed = false;
        button.textContent = 'Delete';
      }, 3000);
      return;
    }
    await api.deleteScene(scene.id);
    toast(`Deleted ${scene.name}`);
    renderDesktop();
  });
  return button;
}

function openSceneEditor(scene) {
  sceneDraft = scene;
  $('sceneEditor').hidden = false;
  $('sceneNewRow').hidden = true;
  $('sceneName').value = scene.name || '';
  $('sceneLayout').replaceChildren(...snapLayouts.map((l) => new Option(l.name, l.id)));
  $('sceneLayout').value = scene.layout;
  renderSceneApps();
  $('sceneName').focus();
}

function closeSceneEditor() {
  sceneDraft = null;
  $('sceneEditor').hidden = true;
  $('sceneNewRow').hidden = false;
}

function renderSceneApps() {
  const layout = snapLayouts.find((l) => l.id === sceneDraft.layout) || snapLayouts[0];
  const rows = sceneDraft.apps.map((app, index) => {
    const row = el('div', 'row');
    const zone = el('select');
    zone.setAttribute('aria-label', `Where ${app.name} goes`);
    zone.append(new Option("Don't move it", '-1'), ...layout.zones.map((_z, i) => new Option(`Zone ${i + 1}`, String(i))));
    zone.value = String(app.zone < layout.zones.length ? app.zone : -1);
    zone.addEventListener('change', () => (app.zone = Number(zone.value)));
    const remove = el('button', 'button', 'Remove');
    remove.type = 'button';
    remove.addEventListener('click', () => {
      sceneDraft.apps.splice(index, 1);
      renderSceneApps();
    });
    const controls = el('span', 'inline');
    controls.append(zone, remove);
    row.append(el('span', '', app.name), controls);
    return row;
  });
  if (!rows.length) rows.push(el('p', 'scene-empty', 'Add the apps this scene should open.'));
  $('sceneApps').replaceChildren(...rows);
}

$('sceneNew').addEventListener('click', () =>
  openSceneEditor({ name: '', layout: snapLayouts[0]?.id || 'halves', apps: [] })
);
$('sceneCancel').addEventListener('click', closeSceneEditor);
$('sceneLayout').addEventListener('change', (e) => {
  sceneDraft.layout = e.target.value;
  renderSceneApps();
});
$('sceneAddApps').addEventListener('click', async () => {
  const picked = await api.chooseSceneApps();
  // Fill the zones in order: first app in zone 1, and so on.
  for (const app of picked) {
    if (sceneDraft.apps.length >= 8) break;
    sceneDraft.apps.push({ ...app, zone: sceneDraft.apps.length });
  }
  renderSceneApps();
});
$('sceneEditor').addEventListener('submit', async (e) => {
  e.preventDefault();
  sceneDraft.name = $('sceneName').value.trim() || 'My scene';
  try {
    await api.saveScene(sceneDraft);
    toast(`Saved ${sceneDraft.name}`);
    closeSceneEditor();
    renderDesktop();
  } catch (err) {
    toast(`Couldn't save the scene: ${friendlyError(err)}`);
  }
});

// Focus dimming
const dimLabel = (strength) => (strength < 0.35 ? 'A little' : strength < 0.55 ? 'Medium' : 'A lot');
function renderFocusDim(settings) {
  $('dimEnabled').checked = settings.focusDim.enabled;
  $('dimStrength').value = String(settings.focusDim.strength);
  $('dimValue').textContent = dimLabel(settings.focusDim.strength);
}
$('dimEnabled').addEventListener('change', async (e) => {
  await api.updateFocusDim({ enabled: e.target.checked });
  toast(e.target.checked ? 'Focus dimming is on: click another window to move the spotlight' : 'Focus dimming is off');
});
$('dimStrength').addEventListener('input', (e) => ($('dimValue').textContent = dimLabel(Number(e.target.value))));
$('dimStrength').addEventListener('change', (e) => api.updateFocusDim({ strength: Number(e.target.value) }));

// Hot corners: four dropdowns sitting in the corners of a little screen.
let cornerActions = [];
function renderCorners(settings) {
  const onWindows = settings.platform === 'win32';
  $('cornersEnabled').checked = settings.hotCorners.enabled;
  $('cornersDelay').value = String(settings.hotCorners.delay);
  $('cornersScreen').classList.toggle('on', settings.hotCorners.enabled);
  for (const select of document.querySelectorAll('select.corner')) {
    if (!select.options.length) {
      select.append(
        ...cornerActions.map((action) => {
          const option = new Option(action.name, action.id);
          // Windows shortcuts can't do anything on other systems.
          option.disabled = action.windowsOnly && !onWindows;
          return option;
        })
      );
      select.addEventListener('change', () => {
        api.updateHotCorners({ [select.dataset.corner]: select.value });
        toast(`${select.getAttribute('aria-label')}: ${select.selectedOptions[0].text}`);
      });
    }
    select.value = settings.hotCorners[select.dataset.corner];
  }
}
$('cornersEnabled').addEventListener('change', async (e) => {
  await api.updateHotCorners({ enabled: e.target.checked });
  $('cornersScreen').classList.toggle('on', e.target.checked);
  toast(e.target.checked ? 'Hot corners are on' : 'Hot corners are off');
});
$('cornersDelay').addEventListener('change', (e) => api.updateHotCorners({ delay: Number(e.target.value) }));

// The taskbar style pictures: a strip of "desktop" with a taskbar drawn in
// each style, so you can see the difference before picking.
let taskbarStyles = [];
function renderTaskbar(settings) {
  const picker = $('taskbarStyles');
  picker.replaceChildren(
    ...taskbarStyles.map((style) => {
      const choice = el('button', 'layout-choice');
      choice.type = 'button';
      choice.setAttribute('role', 'radio');
      choice.setAttribute('aria-checked', String(style.id === settings.taskbar.style));
      const preview = el('span', 'taskbar-preview');
      preview.dataset.style = style.id;
      preview.style.setProperty('--tint', lookAccent);
      preview.append(el('span', 'taskbar-preview-bar'));
      choice.append(preview, el('span', 'layout-name', style.name));
      choice.addEventListener('click', () => updateTaskbar({ style: style.id }));
      return choice;
    })
  );
  $('taskbarAlign').value = settings.taskbar.align;
}

async function updateTaskbar(changes) {
  try {
    const { problems } = await api.updateTaskbar(changes);
    if (problems.length) toast(`Done, but: ${problems.join('; ')}`);
    else if (changes.style) toast(changes.style === 'off' ? "Windows' own taskbar is back" : 'Taskbar restyled');
    else toast('Taskbar icons moved');
  } catch (err) {
    toast(`Couldn't change the taskbar: ${friendlyError(err)}`);
  }
  renderDesktop();
}
$('taskbarAlign').addEventListener('change', (e) => updateTaskbar({ align: e.target.value }));

$('snapEnabled').addEventListener('change', async (e) => {
  await api.updateSnapZones({ enabled: e.target.checked });
  toast(e.target.checked ? 'Snap zones are on: hold Shift while dragging a window' : 'Snap zones are off');
});
$('snapGap').addEventListener('change', (e) => api.updateSnapZones({ gap: Number(e.target.value) }));
$('snapTry').addEventListener('click', async () => {
  try {
    const { moved } = await api.trySnapZones(snapStep++);
    if (!moved) toast("Windows didn't let DeskForge move this window");
  } catch (err) {
    toast(`Couldn't move the window: ${friendlyError(err)}`);
  }
});

// ---------------------------------------------------------------------------
// Live preview (the panel on the right, on big screens)
// ---------------------------------------------------------------------------
// Shows your desktop as it is right now, a ticking clock and live CPU and
// memory use. CSS hides it in a small window; then the timers below skip
// the work, so it costs nothing.

const bigScreen = window.matchMedia('(min-width: 1180px)');

async function renderLive() {
  const [settings, themes, widgets, dockItems] = await Promise.all([
    api.get(),
    api.listThemes(),
    api.listWidgets(),
    window.deskforge.dock.getItems(),
  ]);
  const theme = themes.find((t) => t.id === settings.activeThemeId) || themes[0];
  const widgetNames = Object.fromEntries(widgets.map((w) => [w.id, w.name]));
  const enabled = settings.widgets.enabled.filter((id) => widgetNames[id]);

  $('liveDesktop').replaceChildren(
    miniDesktop({ theme, widgetIds: enabled, dock: settings.dock, dockItems, widgetNames })
  );

  const dot = el('span', 'dot');
  dot.style.background = theme?.accent || '';
  $('liveTheme').replaceChildren(dot, document.createTextNode(theme?.name || 'None'));
  const profile = settings.profiles.find((p) => p.id === settings.activeProfileId);
  $('liveProfile').textContent = profile ? `${profile.icon} ${profile.name}` : 'None';
  $('liveWidgets').textContent = `${enabled.length} on`;
  $('liveDock').textContent = settings.dock.enabled
    ? `${dockItems.length} app${dockItems.length === 1 ? '' : 's'}`
    : 'Hidden';
  tickClock();
}

function tickClock() {
  const now = new Date();
  const time = window.deskforge.formatTime(now);
  $('liveTime').textContent = time;
  $('liveDate').textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  for (const label of document.querySelectorAll('[data-live-clock]')) label.textContent = time;
}

// The bars grow with transform (smooth), not width.
function showMeter(valueId, barId, percent) {
  const ok = Number.isFinite(percent);
  $(valueId).textContent = ok ? `${Math.round(percent)}%` : '–';
  $(barId).style.transform = `scaleX(${ok ? Math.min(1, Math.max(0, percent / 100)) : 0})`;
}

async function tickStats() {
  if (!bigScreen.matches || document.hidden) return;
  try {
    const stats = await window.deskforge.getSystemStats();
    showMeter('liveCpu', 'liveCpuBar', stats.cpuPercent);
    showMeter('liveMem', 'liveMemBar', stats.memoryPercent);
  } catch {
    // Stats are a nice extra; if they fail, the bars just stay as they are.
  }
}

setInterval(() => bigScreen.matches && !document.hidden && tickClock(), 1000);
setInterval(tickStats, 2000);
bigScreen.addEventListener('change', tickStats);
tickStats();

// The small cards under the preview open their page.
for (const fact of document.querySelectorAll('.fact')) {
  fact.addEventListener('click', () => showPage(fact.dataset.go));
}


// ---------------------------------------------------------------------------
// Live wallpaper
// ---------------------------------------------------------------------------
// Every scene card has a small moving preview, drawn by the very same code
// as the real wallpaper (../live-wallpaper/scenes.js). Music scenes get a
// pretend beat, and Living sky races through a whole day, so you can see
// what they do. The previews only run while this page is open.

const REACT_LABELS = { music: 'Music', time: 'Time of day', weather: 'Weather', accent: 'Theme colour' };
let liveScenes = [];
let livePreviews = []; // { id, canvas, scene }
let liveAccent = '#4f8cff';
let liveMode = 'dark';
let liveWeather = null;

function liveSettingsFrom(settings) {
  return settings.liveWallpaper;
}

async function renderLiveWallpaper() {
  const [settings, themes] = await Promise.all([api.get(), api.listThemes()]);
  if (!liveScenes.length) liveScenes = await api.listLiveScenes();
  const theme = themes.find((t) => t.id === settings.activeThemeId) || themes[0];
  liveAccent = theme?.accent || '#4f8cff';
  liveMode = theme?.mode || 'dark';
  const live = liveSettingsFrom(settings);

  $('liveEnabled').checked = live.enabled;
  $('liveMusic').checked = live.music;
  $('liveSpeed').value = String(live.speed);
  $('liveFps').value = String(live.fps);
  $('livePauseCovered').checked = live.pauseWhenCovered;
  $('livePauseBattery').checked = live.pauseOnBattery;

  const grid = $('liveGrid');
  // Build the cards once; after that only the "chosen" mark changes, so
  // the previews keep running smoothly.
  if (grid.children.length !== liveScenes.length) {
    grid.replaceChildren();
    livePreviews = [];
    for (const info of liveScenes) {
      const card = el('button', 'live-card');
      card.type = 'button';
      card.dataset.scene = info.id;
      card.setAttribute('role', 'radio');
      const canvas = el('canvas', 'live-preview');
      canvas.setAttribute('aria-hidden', 'true');
      const meta = el('div', 'live-meta');
      const title = el('div', 'live-title', info.name);
      const chips = el('div', 'live-chips');
      for (const reaction of info.reacts) chips.append(el('span', `chip ${reaction}`, REACT_LABELS[reaction] || reaction));
      meta.append(title, el('p', 'live-description', info.description), chips);
      card.append(canvas, meta);
      card.addEventListener('click', async () => {
        await updateLive({ scene: info.id, enabled: true }, `${info.name} is on your desktop`);
      });
      grid.append(card);
      livePreviews.push({ id: info.id, canvas, scene: window.DeskForgeScenes.create(info.id), width: 0 });
    }
  }
  renderCustomWallpapers(live);
  for (const card of grid.children) {
    const chosen = card.dataset.scene === live.scene;
    card.classList.toggle('active', chosen && live.enabled);
    card.classList.toggle('chosen', chosen);
    card.setAttribute('aria-checked', String(chosen));
  }
  showLiveStatus();
}

// Your own pictures and videos, as cards like the scenes. A video preview
// plays while the mouse is over it (playing them all at once would be heavy).
function renderCustomWallpapers(live) {
  const grid = $('customGrid');
  $('customEmpty').hidden = live.custom.length > 0;
  const key = JSON.stringify(live.custom);
  if (grid.dataset.key !== key) {
    grid.dataset.key = key;
    grid.replaceChildren();
    for (const item of live.custom) {
      const card = el('div', 'live-card custom-card');
      card.dataset.custom = item.id;
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', `Show ${item.name} on the desktop`);
      let preview;
      if (item.kind === 'video') {
        preview = el('video', 'live-preview');
        preview.muted = true;
        preview.loop = true;
        preview.preload = 'metadata';
        preview.src = fileUrl(item.file);
        card.addEventListener('mouseenter', () => preview.play().catch(() => {}));
        card.addEventListener('mouseleave', () => preview.pause());
      } else {
        preview = el('img', 'live-preview');
        preview.alt = '';
        preview.src = fileUrl(item.file);
      }
      const meta = el('div', 'live-meta');
      const chips = el('div', 'live-chips');
      const gif = /\.gif$/i.test(item.file);
      chips.append(el('span', 'chip', item.kind === 'video' ? 'Video' : gif ? 'Animated GIF' : 'Picture'));
      meta.append(el('div', 'live-title', item.name), chips);
      if (item.kind === 'image' && !gif) {
        const motion = el('select', 'motion');
        motion.setAttribute('aria-label', `Motion for ${item.name}`);
        motion.append(new Option('Slow drift', 'drift'), new Option('Still', 'still'));
        motion.value = item.motion;
        motion.addEventListener('click', (event) => event.stopPropagation());
        motion.addEventListener('change', async () => {
          await api.updateCustomWallpaper(item.id, { motion: motion.value });
          toast(motion.value === 'drift' ? `${item.name} drifts slowly` : `${item.name} stays still`);
          renderLiveWallpaper();
        });
        meta.append(motion);
      }
      const remove = el('button', 'delete', '✕');
      remove.type = 'button';
      remove.title = `Remove ${item.name}`;
      remove.setAttribute('aria-label', `Remove ${item.name}`);
      remove.addEventListener('click', async (event) => {
        event.stopPropagation();
        await api.removeCustomWallpaper(item.id);
        toast(`Removed ${item.name} (the file itself is untouched)`);
        renderLiveWallpaper();
      });
      const show = () => updateLive({ scene: 'custom', customId: item.id, enabled: true }, `${item.name} is on your desktop`);
      card.addEventListener('click', show);
      card.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          show();
        }
      });
      card.append(preview, meta, remove);
      grid.append(card);
    }
  }
  for (const card of grid.children) {
    const chosen = live.scene === 'custom' && card.dataset.custom === live.customId;
    card.classList.toggle('chosen', chosen);
    card.classList.toggle('active', chosen && live.enabled);
  }
}

$('addCustomWallpaper').addEventListener('click', async () => {
  try {
    const { added } = await api.addCustomWallpaper();
    if (added) toast(added === 1 ? 'Added, and it’s on your desktop now' : `Added ${added}; the first is on your desktop now`);
  } catch (err) {
    toast(friendlyError(err));
  }
  renderLiveWallpaper();
  setTimeout(showLiveStatus, 2500);
});

async function updateLive(changes, message) {
  try {
    await api.updateLiveWallpaper(changes);
    if (message) toast(message);
  } catch (err) {
    toast(`Couldn't change the live wallpaper: ${friendlyError(err)}`);
  }
  renderLiveWallpaper();
  // The status (behind the icons? listening?) settles a moment later.
  setTimeout(showLiveStatus, 2500);
}

async function showLiveStatus() {
  const status = await api.getLiveStatus();
  const settings = await api.get();
  const live = settings.liveWallpaper;
  const name =
    live.scene === 'custom'
      ? live.custom.find((c) => c.id === live.customId)?.name || 'Your wallpaper'
      : liveScenes.find((s) => s.id === live.scene)?.name || 'Live wallpaper';
  let text;
  if (!status.on) text = 'Off. Your normal wallpaper is showing.';
  else if (status.failed)
    text = "DeskForge couldn't get behind your desktop icons on this PC, so the live wallpaper is hidden rather than covering them. Switch it off and on again, or restart Explorer, to try again." +
      (status.screens.find((x) => x.why)?.why ? ` (Windows said: ${status.screens.find((x) => x.why).why})` : '');
  else if (status.customMissing)
    text = "Your wallpaper's file was moved or deleted, so Aurora is showing instead. Add it again from its new place.";
  else if (status.screens.some((s) => s.paused))
    text = `${name} is resting while an app fills the screen${status.screens.some((s) => s.reason === 'battery') ? ' or the PC is on battery' : ''}.`;
  else text = `${name} is playing on ${status.screens.length} screen${status.screens.length === 1 ? '' : 's'}.`;
  $('liveStatus').textContent = text;

  let music = 'Scenes move with whatever your PC is playing. The sound is only measured on your PC, never recorded or sent anywhere.';
  if (live.music && status.on && status.music.music === 'listening') music = 'Listening: play some music and watch the scene move. The sound never leaves your PC.';
  if (live.music && status.on && status.music.music === 'unavailable')
    music = settings.platform === 'win32'
      ? `Couldn't hear your PC's sound (${status.music.detail || 'no sound device'}). The scene still animates without it.`
      : 'Reacting to music works on Windows. The scene still animates here without it.';
  $('liveMusicNote').textContent = music;
}

$('liveEnabled').addEventListener('change', (event) =>
  updateLive({ enabled: event.target.checked }, event.target.checked ? 'Live wallpaper on' : 'Live wallpaper off, normal wallpaper back')
);
$('liveMusic').addEventListener('change', (event) => updateLive({ music: event.target.checked }));
$('liveSpeed').addEventListener('change', (event) => updateLive({ speed: Number(event.target.value) }));
$('liveFps').addEventListener('change', (event) => updateLive({ fps: Number(event.target.value) }));
$('livePauseCovered').addEventListener('change', (event) => updateLive({ pauseWhenCovered: event.target.checked }));
$('livePauseBattery').addEventListener('change', (event) => updateLive({ pauseOnBattery: event.target.checked }));

// A pretend song for the previews: a beat twice a second, with a melody.
function demoAudio(t) {
  const beatPhase = (t * 2) % 1;
  const bass = Math.max(0, 1 - beatPhase * 3) * 0.8 + 0.1;
  const spectrum = new Float32Array(64);
  for (let i = 0; i < 64; i++) {
    spectrum[i] = Math.max(0, (1 - i / 64) * (0.35 + 0.3 * Math.sin(t * 3 + i * 0.4)) + (i < 8 ? bass * 0.6 : 0));
  }
  return { level: 0.35 + bass * 0.3, bass, mid: 0.4, high: 0.3, beat: beatPhase < 0.05 ? 1 : 0, spectrum };
}

let liveStart = performance.now();
let liveLast = 0;
function drawLivePreviews(now) {
  requestAnimationFrame(drawLivePreviews);
  const onLive = $('page-live').classList.contains('active');
  const onPacks = $('page-packs').classList.contains('active');
  if ((!onLive && !onPacks) || document.hidden) return;
  if (now - liveLast < 1000 / 30 - 2) return;
  const dt = liveLast ? Math.min(0.1, (now - liveLast) / 1000) : 1 / 30;
  liveLast = now;
  const t = 30 + (now - liveStart) / 1000;
  const reduce = document.documentElement.dataset.reduceMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const preview of onLive ? livePreviews : packPreviews) {
    const width = Math.round(preview.canvas.clientWidth);
    const height = Math.round(preview.canvas.clientHeight);
    if (!width || !height) continue;
    if (preview.width !== width || preview.height !== height) {
      preview.canvas.width = width;
      preview.canvas.height = height;
      preview.scene?.resize(width, height);
      preview.width = width;
      preview.height = height;
      preview.drawn = false;
    }
    if (reduce && preview.drawn) continue;
    preview.drawn = true;
    // Living sky and Tide race through a day: one hour every second.
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    const timeLapse = ['sky', 'tide'].includes(preview.id);
    const context = preview.canvas.getContext('2d');
    // A pack showing its own picture: draw it with a slow drift.
    if (preview.picture) {
      drawDriftingPicture(context, preview, t);
      continue;
    }
    preview.scene.draw(context, {
      t,
      dt,
      accent: preview.accent || liveAccent,
      mode: preview.mode || liveMode,
      audio: demoAudio(t),
      // The sky preview also cycles through the weather.
      weather: preview.id === 'sky' ? { sky: ['clear', 'partly-cloudy', 'rain', 'snow', 'storm', 'fog'][Math.floor(t / 8) % 6] } : liveWeather,
      sun: { sunrise: day.getTime() + 7 * 3600e3, sunset: day.getTime() + 19 * 3600e3 },
      now: timeLapse ? day.getTime() + ((t * 3600e3) % 86400e3) : Date.now(),
    });
  }
}
requestAnimationFrame(drawLivePreviews);

function drawDriftingPicture(context, preview, t) {
  const img = preview.picture;
  const { width, height } = preview;
  context.fillStyle = '#000';
  context.fillRect(0, 0, width, height);
  if (!img.complete || !img.naturalWidth) return;
  const k = (Math.sin(t * 0.15) + 1) / 2; // 0..1..0, slowly
  const zoom = 1.04 + 0.12 * k;
  const cover = Math.max(width / img.naturalWidth, height / img.naturalHeight) * zoom;
  const w = img.naturalWidth * cover;
  const h = img.naturalHeight * cover;
  context.drawImage(img, (width - w) / 2 - k * width * 0.025, (height - h) / 2 - k * height * 0.015, w, h);
}

// ---------------------------------------------------------------------------
// Theme packs
// ---------------------------------------------------------------------------
// A pack card shows the pack's live wallpaper moving, in the pack's colours,
// with its widgets and dock drawn on top, and lists what it will change.

const TASKBAR_NAMES = { off: null, clear: 'Clear taskbar', tinted: 'Tinted taskbar', blur: 'Frosted taskbar', acrylic: 'Acrylic taskbar' };
const CURSOR_NAMES = { off: null, accent: 'Colour cursors', dark: 'Dark cursors', light: 'Light cursors' };
let packPreviews = [];

async function renderPacks() {
  const [packs, settings] = await Promise.all([api.listPacks(), api.get()]);
  if (!liveScenes.length) liveScenes = await api.listLiveScenes();
  const sceneName = (id) => (id === 'picture' ? 'Drifting picture' : liveScenes.find((s) => s.id === id)?.name || id);
  const grid = $('packGrid');
  grid.replaceChildren();
  packPreviews = [];
  for (const pack of packs) {
    const card = el('div', 'pack-card');
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Use the ${pack.name} pack`);
    card.classList.toggle('active', pack.id === settings.activePackId);
    card.dataset.pack = pack.id;

    // Same look as the mini desktops elsewhere, with the moving wallpaper behind.
    const stage = el('div', 'mini-desktop pack-stage');
    stage.dataset.mode = pack.mode;
    stage.style.setProperty('--mini-accent', pack.accent);
    const canvas = el('canvas', 'pack-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    stage.append(canvas);
    const tiles = el('div', 'mini-widgets');
    for (const id of pack.widgets.slice(0, 4)) {
      const tile = el('span', 'mini-tile');
      tile.append(widgetIcon(id));
      tiles.append(tile);
    }
    stage.append(tiles);
    if (pack.dock.enabled) {
      const bar = el('div', `mini-dock ${pack.dock.style === 'bar' ? 'bar' : 'dock'}`);
      for (let i = 0; i < 5; i++) bar.append(el('i', i === 2 ? 'accent' : ''));
      stage.append(bar);
    }
    const preview = { id: pack.live.scene, canvas, accent: pack.accent, mode: pack.mode, width: 0 };
    if (pack.live.enabled && pack.live.scene !== 'picture') {
      preview.scene = window.DeskForgeScenes.create(pack.live.scene);
    } else if (pack.wallpaper) {
      preview.picture = new Image();
      preview.picture.src = fileUrl(pack.wallpaper);
    } else {
      preview.scene = window.DeskForgeScenes.create('silk');
    }
    packPreviews.push(preview);

    const meta = el('div', 'live-meta');
    const title = el('div', 'pack-title');
    const dot = el('span', 'dot');
    dot.style.background = pack.accent;
    title.append(dot, el('span', '', pack.name), el('span', 'pack-author', pack.builtIn ? pack.mode : `by ${pack.author}`));
    const chips = el('div', 'live-chips');
    const changes = [
      pack.live.enabled ? `Live: ${sceneName(pack.live.scene)}` : 'Still wallpaper',
      TASKBAR_NAMES[pack.taskbar],
      CURSOR_NAMES[pack.cursor],
      `${pack.widgets.length} widget${pack.widgets.length === 1 ? '' : 's'}`,
      pack.dock.enabled ? (pack.dock.style === 'bar' ? 'Bar dock' : 'Dock') : 'No dock',
    ].filter(Boolean);
    for (const change of changes) chips.append(el('span', 'chip', change));
    meta.append(title, el('p', 'live-description', pack.description), chips);
    card.append(stage, meta);

    const use = async () => {
      toast(`Putting on ${pack.name}…`);
      try {
        const { problems } = await api.applyPack(pack.id);
        toast(problems.length ? `${pack.name} is on, but: ${problems.join('; ')}` : `${pack.name} is on. Undo is at the top if you change your mind.`);
      } catch (err) {
        toast(`Couldn't use ${pack.name}: ${friendlyError(err)}`);
      }
      renderAll();
    };
    card.addEventListener('click', use);
    card.addEventListener('keydown', (event) => {
      if (event.target === card && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        use();
      }
    });
    if (!pack.builtIn) {
      const remove = el('button', 'delete', '✕');
      remove.type = 'button';
      remove.title = `Delete ${pack.name}`;
      remove.setAttribute('aria-label', `Delete ${pack.name}`);
      remove.addEventListener('click', async (event) => {
        event.stopPropagation();
        await api.deletePack(pack.id);
        toast(`Deleted ${pack.name}`);
        renderPacks();
      });
      card.append(remove);
    }
    grid.append(card);
  }
  $('packUndo').hidden = !settings.previousLook;
}

$('packUndo').addEventListener('click', async () => {
  await api.undoPack();
  toast('Your look from before is back');
  renderAll();
});

$('packShare').addEventListener('click', () => {
  $('packShareForm').hidden = !$('packShareForm').hidden;
  if (!$('packShareForm').hidden) $('packShareName').focus();
});
$('packShareForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const result = await api.exportPack({
      name: $('packShareName').value,
      author: $('packShareAuthor').value,
      description: $('packShareDescription').value,
    });
    if (result.saved) {
      toast(`Saved ${result.file}. Send it to a friend: they click Import a pack.`);
      $('packShareForm').hidden = true;
    }
  } catch (err) {
    toast(`Couldn't save the pack: ${friendlyError(err)}`);
  }
});

$('packImport').addEventListener('click', async () => {
  try {
    const result = await api.importPack();
    if (result.imported) toast(`Imported ${result.name}. Click it to put it on.`);
  } catch (err) {
    toast(`Couldn't import that pack: ${friendlyError(err)}`);
  }
  renderPacks();
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

function renderAll() {
  renderLive();
  renderThemes();
  renderLiveWallpaper();
  renderPacks();
  renderProfiles();
  renderWidgets();
  renderDock();
  renderDesktop();
  renderGeneral();
}

// The tray menu can change things too (for example Focus mode); redraw then.
api.onChanged(renderAll);

renderAll();
renderSunTimes();
api.get().then((settings) => {
  if (!settings.onboarded) openTour();
});
