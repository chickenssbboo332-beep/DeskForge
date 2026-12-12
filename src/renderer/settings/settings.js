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
}

for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => showPage(tab.dataset.page));
}

// The tray or quick launcher can ask for a page, e.g. "Manage widgets".
api.onOpenPage(showPage);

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
      try {
        const { problems } = await api.applyTheme(theme.id);
        toast(problems.length ? `Applied, but: ${problems.join('; ')}` : `${theme.name} applied`);
      } catch (err) {
        toast(`Couldn't apply ${theme.name}: ${friendlyError(err)}`);
      }
      renderThemes();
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

async function renderProfiles() {
  const [settings, themes, widgets] = await Promise.all([api.get(), api.listThemes(), api.listWidgets()]);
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
    update.addEventListener('click', async () => {
      await api.updateProfile(profile.id);
      toast(`${profile.name} now matches your desktop`);
      renderProfiles();
    });
    const remove = el('button', 'button small', 'Delete');
    remove.setAttribute('aria-label', `Delete ${profile.name}`);
    remove.addEventListener('click', async () => {
      await api.deleteProfile(profile.id);
      toast(`Deleted ${profile.name}`);
      renderProfiles();
    });
    buttons.append(use, update, remove);

    card.append(title, details, buttons);
    grid.append(card);
  }

  $('undoNotice').hidden = !settings.previousDesktop;
  if (settings.previousDesktop) {
    $('undoText').textContent = `Want your old desktop back? It used the ${themeName(settings.previousDesktop.themeId)} theme.`;
  }
}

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
    const text = el('span', 'item-text');
    const title = el('span', '', widget.name);
    if (widget.source === 'user') title.append(el('span', 'tag', 'yours'));
    text.append(title, el('small', '', widget.description));

    const toggle = el('input', 'switch');
    toggle.type = 'checkbox';
    toggle.checked = settings.widgets.enabled.includes(widget.id);
    toggle.setAttribute('aria-label', `Show ${widget.name}`);
    toggle.addEventListener('change', () => api.setWidgetEnabled(widget.id, toggle.checked));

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

    row.append(text, controls, toggle);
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

$('dockEnabled').addEventListener('change', (e) => api.updateDock({ enabled: e.target.checked }));
$('dockStyle').addEventListener('change', (e) => api.updateDock({ style: e.target.value }));
$('dockPosition').addEventListener('change', (e) => api.updateDock({ position: e.target.value }));
$('dockAutoHide').addEventListener('change', (e) => api.updateDock({ autoHide: e.target.checked }));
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
// Start
// ---------------------------------------------------------------------------

function renderAll() {
  renderThemes();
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
