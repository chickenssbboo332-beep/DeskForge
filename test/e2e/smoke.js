// smoke.js
// --------
// Starts the real DeskForge app and checks that the main things work:
// windows open, widgets are boxed in, themes apply, settings save.
//
//   npm run test:e2e
//
// On Windows it also checks that applying a theme really changed the
// wallpaper and light/dark mode settings, and that the Now Playing script
// runs. (It changes your wallpaper and dark mode while it runs, then puts
// the Ember theme back on. Run it on a test machine or CI if you mind.)
//
// It uses a temporary settings folder, so your own settings are not touched.

const { _electron: electron } = require('playwright-core');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const isWindows = process.platform === 'win32';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

// Read a value from the Windows registry with reg.exe.
function readRegistry(key, name) {
  const output = execFileSync('reg.exe', ['query', key, '/v', name], { encoding: 'utf8' });
  const line = output.split(/\r?\n/).find((l) => l.trim().startsWith(name));
  return line ? line.trim().split(/\s{2,}/).pop() : null;
}

// Same, but null when the value doesn't exist.
function readRegistryOrNull(key, name) {
  try {
    return readRegistry(key, name);
  } catch {
    return null;
  }
}

async function waitFor(fn, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(250);
  }
  return null;
}

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'deskforge-e2e-'));
  // DESKFORGE_APP_EXE lets CI run this same test against the packaged app
  // (the one the installer puts on your PC) instead of the source folder.
  const packagedExe = process.env.DESKFORGE_APP_EXE;
  const args = packagedExe ? [] : [ROOT];
  // Chromium refuses to run as root on Linux without this flag (CI containers).
  if (process.platform === 'linux' && process.getuid?.() === 0) args.unshift('--no-sandbox');

  const app = await electron.launch({
    executablePath: packagedExe || require('electron'),
    args,
    env: { ...process.env, DESKFORGE_USER_DATA: userData },
  });

  const consoleErrors = [];
  const watch = (page) =>
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`${page.url()}: ${msg.text()}`);
    });
  app.on('window', watch);
  app.windows().forEach(watch);

  try {
    // ---- Windows open ----
    const windows = await waitFor(() => (app.windows().length >= 6 ? app.windows() : null));
    check('settings, dock and 4 widgets open', windows, `${app.windows().length} windows`);
    const find = (part) => app.windows().find((w) => w.url().includes(part));
    const settings = find('settings/index.html');
    const dock = find('dock/index.html');
    let clock = find('deskforge-widget://clock');
    check('first run opens Settings', settings);
    check('dock window opens', dock);
    check('widgets load from deskforge-widget://', clock, clock?.url());
    await sleep(1500);
    check('no console errors while starting', consoleErrors.length === 0, consoleErrors.join(' | '));

    // ---- Widgets are boxed in ----
    // (These checks try forbidden things on purpose, which logs errors.)
    const errorsBeforeProbes = consoleErrors.length;
    const privileged = await clock.evaluate(() =>
      window.deskforge.settings.applyTheme('ember').then(() => 'allowed', (e) => e.message)
    );
    check('a widget cannot change settings', /not allowed/.test(privileged), privileged);

    const dockCall = await clock.evaluate(() =>
      window.deskforge.dock.launch(0).then(() => 'allowed', (e) => e.message)
    );
    check('a widget cannot launch dock apps', /not allowed/.test(dockCall), dockCall);

    const climb = await clock.evaluate(() => fetch('../../package.json').then((r) => r.status, (e) => e.message));
    check('a widget cannot read files outside its folder', climb !== 200, String(climb));

    const fileUrl = await clock.evaluate(() =>
      fetch('file:///' + 'etc/hosts').then((r) => r.status, () => 'blocked')
    );
    check('a widget cannot fetch file:// URLs', fileUrl === 'blocked', String(fileUrl));

    const node = await clock.evaluate(() => typeof require + '/' + typeof process);
    check('widgets have no Node.js', node === 'undefined/undefined', node);
    consoleErrors.splice(errorsBeforeProbes); // forget the errors we caused on purpose

    const theme = await clock.evaluate(() => window.deskforge.getTheme());
    check('widgets get the theme without file paths', theme && !('wallpaper' in theme), JSON.stringify(theme));

    const stats = await clock.evaluate(() => window.deskforge.getSystemStats());
    check('system stats reach widgets', stats && stats.memoryTotalGB > 0);

    const accent = await clock.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--df-accent').trim()
    );
    check('theme colours are applied to widgets', /^#[0-9a-f]{6}$/i.test(accent), accent);

    // ---- Themes ----
    // In-app updates: the Updates panel answers. From source (and in CI's
    // packaged run, where updates are switched off) it explains why it can't.
    const updateState = await settings.evaluate(() => window.deskforge.settings.checkForUpdates());
    check('the Updates panel answers', updateState && updateState.status === 'unsupported', JSON.stringify(updateState));
    const updateWords = await settings.evaluate(() => document.getElementById('updateText').textContent);
    check('the Updates panel explains itself', updateWords.length > 20, updateWords);

    const light = await settings.evaluate(() => window.deskforge.settings.applyTheme('daybreak'));
    check('applying a theme reports no problems', light.problems.length === 0, light.problems.join('; '));
    const newAccent = await waitFor(async () => {
      const value = await clock.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--df-accent').trim()
      );
      return value === '#2f7cf6' ? value : null;
    }, 5000);
    check('widgets restyle when the theme changes', newAccent);

    if (isWindows) {
      const personalize = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
      check('Windows apps switched to light mode', readRegistry(personalize, 'AppsUseLightTheme') === '0x1');
      check('Windows taskbar switched to light mode', readRegistry(personalize, 'SystemUsesLightTheme') === '0x1');
      const wallpaper = readRegistry('HKCU\\Control Panel\\Desktop', 'WallPaper') || '';
      check('Windows wallpaper changed', /daybreak\.jpg$/i.test(wallpaper), wallpaper);

      await settings.evaluate(() => window.deskforge.settings.applyTheme('ember'));
      check('Windows switched back to dark mode', readRegistry(personalize, 'AppsUseLightTheme') === '0x0');

      const playing = await app.evaluate(async (_electron, file) => {
        try {
          const desktop = process.mainModule.require(file);
          const started = Date.now();
          const first = await desktop.getNowPlaying(); // starts the helper
          const firstMs = Date.now() - started;
          const again = Date.now();
          await desktop.getNowPlaying();
          await desktop.getNowPlaying();
          const repeatMs = (Date.now() - again) / 2;
          await desktop.mediaControl('toggle'); // nothing is playing on CI, so this does nothing
          return { ok: true, value: first, firstMs, repeatMs };
        } catch (err) {
          return { ok: false, error: err.message };
        }
      }, path.join(ROOT, 'src', 'main', 'windows-desktop.js'));
      check('Now Playing helper answers on Windows', playing.ok, JSON.stringify(playing).slice(0, 300));
      check('Now Playing repeat questions are fast (helper stays running)', playing.ok && playing.repeatMs < 1000, `${Math.round(playing.repeatMs)} ms`);

      // ---- Windows accent colour and cursors ----
      const dwm = 'HKCU\\Software\\Microsoft\\Windows\\DWM';
      const cursors = 'HKCU\\Control Panel\\Cursors';
      const original = { accent: readRegistryOrNull(dwm, 'AccentColor'), arrow: readRegistryOrNull(cursors, 'Arrow') };
      const on = await settings.evaluate(() =>
        window.deskforge.settings.updateWindowsLook({ accent: true, cursor: 'accent' })
      );
      check('Windows look switches on without problems', on.problems.length === 0 && on.canRestore, on.problems.join('; '));
      check('Windows accent is the theme colour', readRegistry(dwm, 'AccentColor') === '0xff3d7aff', readRegistry(dwm, 'AccentColor'));
      const arrow = readRegistryOrNull(cursors, 'Arrow') || '';
      check('Windows uses the DeskForge arrow cursor', /accent-ff7a3d[\\/]arrow\.cur$/i.test(arrow) && fs.existsSync(arrow), arrow);

      await settings.evaluate(() => window.deskforge.settings.applyTheme('daybreak'));
      check('the Windows accent follows a theme change', readRegistry(dwm, 'AccentColor') === '0xfff67c2f', readRegistry(dwm, 'AccentColor'));
      check('the cursors follow a theme change', /accent-2f7cf6/i.test(readRegistryOrNull(cursors, 'Arrow') || ''));

      const restored = await settings.evaluate(() => window.deskforge.settings.restoreWindowsLook());
      check(
        'restoring puts the original Windows look back',
        restored.problems.length === 0 &&
          !restored.canRestore &&
          readRegistryOrNull(dwm, 'AccentColor') === original.accent &&
          readRegistryOrNull(cursors, 'Arrow') === original.arrow,
        JSON.stringify({ original, now: { accent: readRegistryOrNull(dwm, 'AccentColor'), arrow: readRegistryOrNull(cursors, 'Arrow') } })
      );
      await settings.evaluate(() => window.deskforge.settings.applyTheme('ember'));
    } else {
      console.log('SKIP  Windows wallpaper, dark mode, Now Playing, accent and cursor checks (not on Windows)');
    }

    // ---- Cursor preview (every platform) ----
    const cursorPreview = await settings.evaluate(() => window.deskforge.settings.previewCursors('accent', '#ff7a3d'));
    check(
      'the cursor preview draws all three cursors',
      ['Arrow', 'Hand', 'IBeam'].every((role) => /^data:image\/png;base64,/.test(cursorPreview[role]?.url || ''))
    );

    // ---- Colours from a wallpaper ----
    const wallpapers = path.join(ROOT, 'themes', 'wallpapers');
    const emberColours = await settings.evaluate(
      (file) => window.deskforge.settings.suggestColours(file),
      path.join(wallpapers, 'ember.jpg')
    );
    check('a dark wallpaper gives accent colours and dark mode', emberColours.colours.length > 0 && emberColours.mode === 'dark', JSON.stringify(emberColours));
    const daybreakColours = await settings.evaluate(
      (file) => window.deskforge.settings.suggestColours(file),
      path.join(wallpapers, 'daybreak.jpg')
    );
    check('a bright wallpaper suggests light mode', daybreakColours.mode === 'light', JSON.stringify(daybreakColours));
    const notImage = await settings.evaluate(
      (file) => window.deskforge.settings.suggestColours(file).then(() => 'accepted', (e) => e.message),
      path.join(ROOT, 'package.json')
    );
    check('non-images are refused for colour suggestions', /Choose a/.test(notImage), notImage);

    // ---- Settings save and preferences ----
    await settings.evaluate(() => window.deskforge.settings.setPreferences({ timeFormat: '24h', reduceMotion: true }));
    const motion = await waitFor(() =>
      clock.evaluate(() => document.getElementById('deskforge-preferences')?.textContent.includes('animation: none'))
    , 5000);
    check('reduce motion reaches widgets', motion);
    const time = await clock.evaluate(() => window.deskforge.formatTime(new Date(2026, 0, 1, 15, 30)));
    check('24-hour time format is used', /15/.test(time), time);

    await settings.evaluate(() => window.deskforge.settings.updateDock({ style: 'bar', autoHide: true }));
    const saved = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
    check('settings are saved to disk', saved.dock.style === 'bar' && saved.timeFormat === '24h');

    // ---- Widgets change in place ----
    await clock.evaluate(() => (window.__stillHere = true));
    await settings.evaluate(() => window.deskforge.settings.setWidgetEnabled('calendar', true));
    check('switching on a widget opens it', await waitFor(() => find('deskforge-widget://calendar'), 8000));
    await settings.evaluate(() => window.deskforge.settings.setWidgetOptions('clock', { scale: 1.25 }));
    await sleep(500);
    check('other widgets keep running (not reloaded)', await clock.evaluate(() => window.__stillHere === true));
    const clockWidth = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('//clock/')).getSize()[0]
    );
    check('widget size changes in place', clockWidth === 375, `${clockWidth}px`);
    await settings.evaluate(() => window.deskforge.settings.setWidgetEnabled('calendar', false));
    check('switching off a widget closes it', await waitFor(() => !find('deskforge-widget://calendar'), 8000));

    // ---- Minimising ----
    const clockSize = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('//clock/')).getSize()
      );
    check('widgets get DeskForge\'s minimise button', await clock.evaluate(() => !!document.querySelector('deskforge-frame')));
    await settings.evaluate(() => window.deskforge.settings.setWidgetOptions('clock', { minimised: true }));
    const mini = await waitFor(async () => {
      const [w, h] = await clockSize();
      return w === 168 && h === 44 ? [w, h] : null;
    }, 5000);
    check('a minimised widget shrinks to a small tab', mini, JSON.stringify(await clockSize()));
    check(
      "the widget's own page is hidden while minimised",
      await clock.evaluate(() => getComputedStyle(document.body).visibility === 'hidden')
    );
    await settings.evaluate(() => window.deskforge.settings.setWidgetOptions('clock', { minimised: false }));
    const back = await waitFor(async () => ((await clockSize())[0] === 375 ? true : null), 5000);
    check(
      'restoring brings the widget back without restarting it',
      back &&
        (await clock.evaluate(() => window.__stillHere === true && getComputedStyle(document.body).visibility !== 'hidden'))
    );

    await settings.evaluate(() => window.deskforge.dock.setMinimised(true));
    const dockMini = await waitFor(
      () => dock.evaluate(() => document.getElementById('dock').hidden && !document.getElementById('dockHandle').hidden),
      5000
    );
    check('the dock minimises to a small handle', dockMini);
    await settings.evaluate(() => window.deskforge.dock.setMinimised(false));
    const dockBack = await waitFor(() => dock.evaluate(() => !document.getElementById('dock').hidden), 5000);
    check('the dock comes back from its handle', dockBack);

    // ---- Profiles ----
    await settings.evaluate(() => window.deskforge.settings.applyProfile('study'));
    const calendarOpened = await waitFor(() => find('deskforge-widget://calendar'), 8000);
    check('applying the Study profile opens its widgets', calendarOpened);
    await settings.evaluate(() => window.deskforge.settings.undoProfile());
    const calendarClosed = await waitFor(() => !find('deskforge-widget://calendar'), 8000);
    check('undo puts the old desktop back', calendarClosed);
    // Profiles reopen the widget windows, so find the clock widget again.
    clock = await waitFor(() => find('deskforge-widget://clock'), 8000);
    await sleep(1000);

    // ---- Quick launcher ----
    await settings.evaluate(() => window.deskforge.settings.openLauncher());
    const launcherPage = await waitFor(() => find('launcher/index.html'), 8000);
    check('the quick launcher opens', launcherPage);
    if (launcherPage) {
      const found = await launcherPage.evaluate(() => window.deskforge.launcher.search('midnight'));
      check('the launcher finds themes', found[0]?.id === 'theme:midnight', JSON.stringify(found[0]));
      const focusAction = await launcherPage.evaluate(() => window.deskforge.launcher.search('focus mode'));
      check('the launcher finds Focus mode', focusAction.some((r) => r.id === 'action:focus'));
      await launcherPage.evaluate(() => window.deskforge.launcher.run('theme:aurora'));
      const switched = await waitFor(async () => {
        const t = await clock.evaluate(() => window.deskforge.getTheme());
        return t.id === 'aurora';
      }, 8000);
      check('running a launcher result applies it', switched);
      const fromWidget = await clock.evaluate(() =>
        window.deskforge.launcher.run('app:0').then(() => 'allowed', (e) => e.message)
      );
      check('a widget cannot use the launcher to open apps', /not allowed/.test(fromWidget), fromWidget);
    }

    const badLink = await settings.evaluate(() =>
      window.deskforge.settings.addDockLink('x', 'javascript:alert(1)').then(() => 'allowed', (e) => e.message)
    );
    check('unsafe dock links are refused', /not allowed/.test(badLink), badLink);

    // ---- Music player ----
    // Opens on the Spotify tab, so the test doesn't depend on YouTube loading.
    await settings.evaluate(() => window.deskforge.openMusic('spotify'));
    const musicPage = await waitFor(() => find('music/index.html'), 8000);
    check('the Music player opens', musicPage);
    if (musicPage) {
      const spotifyShown = await waitFor(() => musicPage.evaluate(() => !document.getElementById('spNotConnected').hidden), 5000);
      check('the Music player shows the Spotify panel', spotifyShown);
      const badId = await musicPage.evaluate(() => window.deskforge.music.spotify.connect('not-an-id'));
      check('a wrong Spotify Client ID is explained', !badId.ok && /Client ID/.test(badId.error), badId.error);
      const fromWidget = await clock.evaluate(() =>
        window.deskforge.music.spotify.status().then(() => 'allowed', (e) => e.message)
      );
      check('a widget cannot use the Music player\'s Spotify account', /not allowed/.test(fromWidget), fromWidget);
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'DeskForge Music');
        if (win) win.close();
      });
      check('closing the Music player (nothing playing) closes it', await waitFor(() => !find('music/index.html'), 5000));
    }

    // ---- Diagnostics ----
    const report = await settings.evaluate(() => window.deskforge.settings.buildDiagnostics());
    check('a diagnostics report can be made', /DeskForge diagnostics/.test(report) && /Electron:/.test(report));
    check('the report hides the home folder', !report.includes(os.homedir()), os.homedir());

    // ---- Snap zones (Settings > Desktop) ----
    const layouts = await settings.evaluate(() => window.deskforge.settings.listSnapLayouts());
    check('snap layouts are listed', layouts.length >= 4, `${layouts.length} layouts`);
    const snapOn = await settings.evaluate(() =>
      window.deskforge.settings.updateSnapZones({ enabled: true, layout: 'halves' })
    );
    check('snap zones can be switched on', snapOn.enabled === true && snapOn.layout === 'halves', JSON.stringify(snapOn));
    const tried = await settings.evaluate(() => window.deskforge.settings.trySnapZones(0));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const settingsBounds = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('settings/index.html'))
        .getBounds()
    );
    // Windows counts an invisible resize border as part of the window, so
    // allow a few pixels. The width can't go below the window's minimum.
    check(
      '"Try it" moves the window into the first zone',
      tried.moved && Math.abs(settingsBounds.x - tried.zone.x) <= 10 && Math.abs(settingsBounds.y - tried.zone.y) <= 10,
      JSON.stringify({ zone: tried.zone, window: settingsBounds })
    );
    check('the zones are drawn on screen', Boolean(find('overlay/index.html')));
    const widgetCanSnap = await clock.evaluate(() =>
      window.deskforge.settings.trySnapZones(0).then(() => 'allowed', (e) => e.message)
    );
    check('a widget cannot move windows', widgetCanSnap !== 'allowed', widgetCanSnap);
    if (process.platform === 'win32') {
      const status = await settings.evaluate(() => window.deskforge.settings.getDesktopStatus());
      check('Windows: the window helper answers', status.working === true, status.error || JSON.stringify(status));
      check(
        'Windows: the helper sees the mouse and a window list',
        Number.isFinite(status.state?.cursor?.x) && typeof status.state?.moving === 'boolean',
        JSON.stringify(status.state)
      );
    }
    await settings.evaluate(() => window.deskforge.settings.updateSnapZones({ enabled: false }));

    // ---- Startup scenes (Settings > Desktop) ----
    const notepad = 'C:\\Windows\\System32\\notepad.exe';
    const savedScene = await settings.evaluate(
      (target) => window.deskforge.settings.saveScene({ name: 'Smoke test', layout: 'halves', apps: [{ name: 'Notepad', target, zone: 1 }] }),
      notepad
    );
    check('a scene can be saved', Boolean(savedScene?.id) && savedScene.apps[0].zone === 1, JSON.stringify(savedScene));
    const sceneInList = (await settings.evaluate(() => window.deskforge.settings.get())).scenes.some((s) => s.id === savedScene.id);
    check('the scene is listed', sceneInList);
    if (process.platform === 'win32') {
      const ran = await settings.evaluate((id) => window.deskforge.settings.runScene(id), savedScene.id);
      check(
        'Windows: a scene opens its app and puts it in its zone',
        ran.opened.includes('Notepad') && ran.arranged.includes('Notepad'),
        JSON.stringify(ran)
      );
      try {
        execFileSync('taskkill', ['/IM', 'notepad.exe', '/F'], { stdio: 'ignore' });
      } catch {
        // already closed
      }
    }
    await settings.evaluate((id) => window.deskforge.settings.deleteScene(id), savedScene.id);
    const sceneGone = !(await settings.evaluate(() => window.deskforge.settings.get())).scenes.length;
    check('a scene can be deleted', sceneGone);

    // ---- Focus dimming (Settings > Desktop) ----
    const dimOn = await settings.evaluate(() => window.deskforge.settings.updateFocusDim({ enabled: true, strength: 0.5 }));
    check('focus dimming can be switched on', dimOn.enabled === true && dimOn.strength === 0.5, JSON.stringify(dimOn));
    if (process.platform === 'win32') {
      // Let the snap zones from "Try it" fade away first, so they can't be mistaken for the spotlight.
      await new Promise((resolve) => setTimeout(resolve, 2000));
      // Bring Settings to the front: the spotlight should land on it.
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('settings/index.html'));
        win.show();
        win.focus();
      });
      const dimShown = await waitFor(() =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('overlay/index.html') && w.isVisible())
        ).then((visible) => visible || null),
        5000
      );
      const status = await settings.evaluate(() => window.deskforge.settings.getDesktopStatus());
      check('Windows: the spotlight follows the active window', Boolean(dimShown), JSON.stringify(status.state?.active));
    }
    await settings.evaluate(() => window.deskforge.settings.updateFocusDim({ enabled: false }));

    // ---- Hot corners (Settings > Desktop) ----
    const cornerActions = await settings.evaluate(() => window.deskforge.settings.listCornerActions());
    check('hot corner actions are listed', cornerActions.some((a) => a.id === 'show-desktop'), `${cornerActions.length} actions`);
    const corners = await settings.evaluate(() =>
      window.deskforge.settings.updateHotCorners({ enabled: true, topLeft: 'launcher', delay: 150 })
    );
    check('hot corners can be switched on', corners.enabled && corners.topLeft === 'launcher', JSON.stringify(corners));
    await settings.evaluate(() => window.deskforge.settings.tryCornerAction('launcher'));
    const launcherShown = await waitFor(() =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('launcher/index.html') && w.isVisible())
      ).then((visible) => visible || null)
    );
    check('a hot corner action can open the quick launcher', Boolean(launcherShown));
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('launcher/index.html'))?.hide()
    );
    const cornerFromWidget = await clock.evaluate(() =>
      window.deskforge.settings.tryCornerAction('lock').then(() => 'allowed', (e) => e.message)
    );
    check('a widget cannot run hot corner actions', cornerFromWidget !== 'allowed', cornerFromWidget);
    await settings.evaluate(() => window.deskforge.settings.updateHotCorners({ enabled: false }));

    // ---- Taskbar style (Settings > Desktop) ----
    const tinted = await settings.evaluate(() => window.deskforge.settings.updateTaskbar({ style: 'tinted' }));
    check('the taskbar style can be picked', tinted.taskbar.style === 'tinted', JSON.stringify(tinted));
    if (process.platform === 'win32') {
      check('Windows: the taskbar was restyled', tinted.changed >= 1 && !tinted.problems.length, JSON.stringify(tinted));
      const alKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced';
      const readAl = () => {
        try {
          return execFileSync('reg', ['query', alKey, '/v', 'TaskbarAl'], { encoding: 'utf8' }).match(/0x(\d+)/)?.[1] ?? null;
        } catch {
          return null; // not set
        }
      };
      const originalAl = readAl();
      const movedIcons = await settings.evaluate(() => window.deskforge.settings.updateTaskbar({ align: 'left' }));
      check('Windows: taskbar icons can move', readAl() === '0' && !movedIcons.problems.length, `${readAl()} ${movedIcons.problems}`);
      await settings.evaluate(() => window.deskforge.settings.updateTaskbar({ align: 'unchanged' }));
      check('Windows: "leave as it is" puts the icon setting back', readAl() === originalAl, `${readAl()} vs ${originalAl}`);
    }
    const taskbarOff = await settings.evaluate(() => window.deskforge.settings.updateTaskbar({ style: 'off' }));
    check('the taskbar can go back to Windows\' own', taskbarOff.taskbar.style === 'off');

    // ---- Live wallpaper (Settings > Live) ----
    const liveScenes = await settings.evaluate(() => window.deskforge.settings.listLiveScenes());
    check('live wallpaper scenes are listed', liveScenes.length >= 7, liveScenes.map((s) => s.id).join(','));
    const liveOn = await settings.evaluate(() =>
      window.deskforge.settings.updateLiveWallpaper({ enabled: true, scene: 'pulse' })
    );
    check('the live wallpaper can be switched on', liveOn.enabled && liveOn.scene === 'pulse', JSON.stringify(liveOn));
    const liveWindow = await waitFor(() => find('live-wallpaper/index.html'));
    check('a live wallpaper window opens', liveWindow);
    if (liveWindow) {
      // Reduce motion is still on from earlier: a still picture, no animation.
      await waitFor(() => liveWindow.evaluate(() => window.__live.frames > 0));
      const before = await liveWindow.evaluate(() => window.__live.frames);
      await sleep(1000);
      const after = await liveWindow.evaluate(() => window.__live.frames);
      check('with Reduce motion, the live wallpaper stays still', before > 0 && after - before <= 1, `${before} -> ${after}`);
      await settings.evaluate(() => window.deskforge.settings.setPreferences({ timeFormat: '24h', reduceMotion: false }));
      const animating = await waitFor(() =>
        liveWindow.evaluate(() => window.__live.scene === 'pulse' && window.__live.frames > 10)
      );
      check('the live wallpaper animates', animating, JSON.stringify(await liveWindow.evaluate(() => window.__live)));
      // Every scene draws something (not just a black screen).
      for (const scene of liveScenes) {
        await settings.evaluate((id) => window.deskforge.settings.updateLiveWallpaper({ scene: id }), scene.id);
        await sleep(600); // let the new scene draw a few frames
        const lit = await waitFor(() =>
          liveWindow.evaluate((id) => {
            if (window.__live.scene !== id) return 0;
            const canvas = document.getElementById('scene');
            const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
            let count = 0;
            for (let i = 0; i < data.length; i += 4 * 101) if (data[i] + data[i + 1] + data[i + 2] > 60) count++;
            return count;
          }, scene.id)
        );
        check(`live scene "${scene.name}" draws`, lit > 0, `${lit} lit samples`);
      }
    }
    // Your own wallpapers: a picture and a video.
    if (liveWindow) {
      const picture = path.join(ROOT, 'themes', 'wallpapers', 'aurora.jpg');
      const addedPicture = await settings.evaluate((file) => window.deskforge.settings.addCustomWallpaper(file), picture);
      check('your own picture can be added', addedPicture.added === 1 && addedPicture.liveWallpaper.scene === 'custom');
      const pictureShown = await waitFor(() =>
        liveWindow.evaluate(() => {
          const img = document.querySelector('#media img');
          return window.__live.scene === 'custom' && img && img.naturalWidth > 0 && document.querySelector('#media').classList.contains('drift');
        })
      );
      check('your own picture shows, drifting slowly', pictureShown);
      const video = path.join(ROOT, 'test', 'fixtures', 'tiny-wallpaper.webm');
      const addedVideo = await settings.evaluate((file) => window.deskforge.settings.addCustomWallpaper(file), video);
      check('your own video can be added', addedVideo.liveWallpaper.custom.length === 2);
      const videoPlays = await waitFor(() =>
        liveWindow.evaluate(() => {
          const v = document.querySelector('#media video');
          return v && v.readyState >= 2 && v.muted && v.currentTime > 0;
        })
      );
      check('your own video plays, with no sound', videoPlays);
      const refused = await settings.evaluate(
        (file) => window.deskforge.settings.addCustomWallpaper(file).then(() => 'added', (e) => e.message),
        path.join(ROOT, 'package.json')
      );
      check('other files are refused as wallpapers', /isn't a picture or video/.test(refused), refused);
      // Back to a built-in scene: the canvas comes back.
      await settings.evaluate(() => window.deskforge.settings.updateLiveWallpaper({ scene: 'silk' }));
      const backToScene = await waitFor(() =>
        liveWindow.evaluate(() => window.__live.scene === 'silk' && document.getElementById('media').hidden)
      );
      check('switching back to a scene hides your own wallpaper', backToScene);
    }
    const widgetLive = await find('deskforge-widget://clock').evaluate(() =>
      window.deskforge.settings.updateLiveWallpaper({ enabled: true }).then(() => 'allowed', (e) => e.message)
    );
    check('a widget cannot change the live wallpaper', /not allowed/.test(widgetLive), widgetLive);
    if (process.platform === 'win32') {
      const liveStatus = await waitFor(async () => {
        const status = await settings.evaluate(() => window.deskforge.settings.getLiveStatus());
        return status.screens.every((s) => s.host !== 'pending') ? status : null;
      });
      check('Windows: the live wallpaper went behind the desktop icons', liveStatus?.behindIcons, JSON.stringify(liveStatus));
    }
    await settings.evaluate(() => window.deskforge.settings.updateLiveWallpaper({ enabled: false }));
    const liveClosed = await waitFor(() => !find('live-wallpaper/index.html'));
    check('switching it off closes the live wallpaper', liveClosed);

    // ---- Theme packs (Settings > Packs) ----
    const packList = await settings.evaluate(() => window.deskforge.settings.listPacks());
    check('built-in theme packs are listed', packList.filter((p) => p.builtIn).length >= 8, packList.map((p) => p.name).join(', '));
    const beforePack = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
    const cyberpunk = await settings.evaluate(() => window.deskforge.settings.applyPack('builtin-cyberpunk'));
    const afterPack = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
    check(
      'a pack changes theme, live wallpaper, taskbar, widgets and dock together',
      afterPack.activePackId === 'builtin-cyberpunk' &&
        afterPack.liveWallpaper.enabled && afterPack.liveWallpaper.scene === 'neon' &&
        afterPack.taskbar.style === 'acrylic' && afterPack.dock.style === 'bar' &&
        afterPack.widgets.enabled.includes('system-stats') &&
        afterPack.customThemes.some((t) => t.id === afterPack.activeThemeId && t.accent === '#ff2a6d'),
      JSON.stringify({ problems: cyberpunk.problems, theme: afterPack.activeThemeId, live: afterPack.liveWallpaper.scene })
    );
    check('the pack\'s live wallpaper is showing', await waitFor(() => find('live-wallpaper/index.html')));
    // A second pack, then Undo goes all the way back to before the first.
    await settings.evaluate(() => window.deskforge.settings.applyPack('builtin-blossom'));
    const blossom = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
    check(
      'a picture pack shows its own picture, drifting',
      blossom.liveWallpaper.scene === 'custom' &&
        blossom.liveWallpaper.custom.some((c) => c.id === blossom.liveWallpaper.customId && c.motion === 'drift' && fs.existsSync(c.file)),
      JSON.stringify(blossom.liveWallpaper)
    );
    // Share it and import it again, as a friend would.
    const packFile = path.join(userData, 'My test pack.deskforge-pack');
    const exported = await settings.evaluate(
      (saveTo) => window.deskforge.settings.exportPack({ name: 'My test pack', author: 'Smoke test', saveTo }),
      packFile
    );
    const packData = JSON.parse(fs.readFileSync(packFile, 'utf8'));
    check(
      'your desktop can be saved as a pack file, picture included',
      exported.saved && exported.withPicture && packData.look.wallpaper.startsWith('data:image/') && packData.look.live.scene === 'picture',
      JSON.stringify({ ...exported, scene: packData.look.live.scene })
    );
    const imported = await settings.evaluate((file) => window.deskforge.settings.importPack(file), packFile);
    const packsNow = await settings.evaluate(() => window.deskforge.settings.listPacks());
    const mine = packsNow.find((p) => p.id === imported.id);
    check('a pack file can be imported', mine && mine.author === 'Smoke test' && fs.existsSync(mine.wallpaper), JSON.stringify(imported));
    // A pack file that tries to point at a file on your PC is not trusted.
    const sneaky = path.join(userData, 'sneaky.deskforge-pack');
    fs.writeFileSync(sneaky, JSON.stringify({ app: 'DeskForge', name: 'Sneaky', look: { wallpaper: 'C:\\Windows\\win.ini', live: { scene: 'x' } } }));
    const sneakyPack = await settings.evaluate((file) => window.deskforge.settings.importPack(file), sneaky);
    const sneakyListed = (await settings.evaluate(() => window.deskforge.settings.listPacks())).find((p) => p.id === sneakyPack.id);
    check('a pack can\'t point at files on your PC', sneakyListed && sneakyListed.wallpaper === null && sneakyListed.live.scene === 'aurora');
    const notAPack = await settings.evaluate(
      (file) => window.deskforge.settings.importPack(file).then(() => 'imported', (e) => e.message),
      path.join(ROOT, 'package.json')
    );
    check('other files are refused as packs', /isn't a DeskForge theme pack/.test(notAPack), notAPack);
    await settings.evaluate((id) => window.deskforge.settings.deletePack(id), sneakyPack.id);
    await settings.evaluate(() => window.deskforge.settings.undoPack());
    const undone = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
    check(
      'Undo puts the look from before the packs back',
      undone.activeThemeId === beforePack.activeThemeId && undone.taskbar.style === beforePack.taskbar.style &&
        undone.liveWallpaper.enabled === beforePack.liveWallpaper.enabled &&
        JSON.stringify(undone.widgets.enabled) === JSON.stringify(beforePack.widgets.enabled) && !undone.activePackId,
      JSON.stringify({ theme: undone.activeThemeId, live: undone.liveWallpaper.enabled, taskbar: undone.taskbar.style })
    );
    const widgetPack = await find('deskforge-widget://clock')?.evaluate(() =>
      window.deskforge.settings.applyPack('builtin-cyberpunk').then(() => 'allowed', (e) => e.message)
    );
    check('a widget cannot apply packs', widgetPack !== 'allowed', widgetPack);
    await waitFor(() => !find('live-wallpaper/index.html'));

    // ---- Welcome tour ----
    // It has been open over Settings since the first run; now click through it.
    check('the welcome tour shows on first run', await settings.isVisible('#tour'));
    await settings.click('#tourProfiles .tour-choice >> nth=1'); // Study
    await settings.click('#tourNext');
    await settings.waitForSelector('#tourThemes .tour-choice');
    await settings.click('#tourThemes .tour-choice >> nth=0');
    await settings.click('#tourNext');
    await settings.click('#tourNext');
    await settings.click('#tourNext'); // "Start using DeskForge"
    await settings.waitForSelector('#tour', { state: 'hidden', timeout: 5000 });
    const afterTour = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
    check('finishing the tour is remembered', afterTour.onboarded === true);
    check('the tour applied the chosen profile', afterTour.activeProfileId === 'study', afterTour.activeProfileId);

    check('no other console errors in any window', consoleErrors.length === 0, consoleErrors.join(' | '));
  } catch (err) {
    check('smoke test ran to the end', false, err.stack);
  } finally {
    await app.close().catch(() => {});
  }

  // ---- Starting again (not the first run any more) ----
  // A normal start opens the main window, so DeskForge shows on the taskbar.
  // A start at sign-in (--hidden) stays quietly in the tray.
  const settingsOpenAfterStart = async (extraArgs) => {
    const again = await electron.launch({
      executablePath: packagedExe || require('electron'),
      args: [...args, ...extraArgs],
      env: { ...process.env, DESKFORGE_USER_DATA: userData },
    });
    try {
      // Give every window time to appear (the dock and widgets open too).
      await new Promise((resolve) => setTimeout(resolve, 4000));
      return again.windows().some((w) => w.url().includes('settings'));
    } finally {
      await again.close().catch(() => {});
    }
  };
  try {
    check('a normal start opens the main window', await settingsOpenAfterStart([]));
    check('a start at sign-in stays in the tray', !(await settingsOpenAfterStart(['--hidden'])));
  } catch (err) {
    check('restart checks ran', false, err.stack);
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  process.exit(failed.length ? 1 : 0);
})();
