# DeskForge

[![Join our Discord](https://img.shields.io/badge/Discord-Join%20our%20server-5865F2?logo=discord&logoColor=white)](https://discord.gg/qTa77dAfV)

**Forge your own desktop.** DeskForge is a free, open source app that lets you customise your Windows desktop in one place:

- 🧩 **Widgets**: a clock, the weather, what's playing and live system stats, sitting right on your desktop. Every widget is a plain HTML/CSS page, so anyone can make one and share it.
- 🎨 **Themes**: change your wallpaper, light/dark mode and accent colour together with one click, and switch automatically at sunrise and sunset.
- 🚀 **A dock**: a macOS-style dock (icons grow as your mouse passes over them) or a slim floating bar, for your favourite apps, folders and links.
- 🌌 **Live wallpapers**: animated scenes that sit behind your desktop icons and can move with your music, or your own pictures, GIFs and videos.
- 📦 **Theme packs**: one click changes the whole desktop at once, and you can share your own pack as a file.
- 🪟 **Windows-wide extras**: snap zones, hot corners, focus dimming, startup scenes, taskbar styles, and Windows accent colour and cursor themes (always undoable).
- 💬 **Join the community:** come and chat, share your setups and theme packs, and get help on the [DeskForge Discord](https://discord.gg/gpprUWe7Z6).

## Download

**[Download the latest DeskForge installer](https://github.com/chickenssbboo332-beep/deskforge/releases/latest)** (Windows 10 and 11, 64-bit). Get `DeskForge-Setup-x.y.z.exe` under *Assets*. The installer isn't code-signed, so Windows SmartScreen may say *"Windows protected your PC"*: click **More info**, then **Run anyway**.

![DeskForge on a dark theme](docs/desktop-dark.jpg)

| Light theme | Floating bar style |
| --- | --- |
| ![Light theme](docs/desktop-light.jpg) | ![Floating bar dock](docs/desktop-bar.jpg) |

![The Settings window](docs/settings.jpg)

| Live wallpapers | Theme packs |
| --- | --- |
| ![Live wallpaper scenes](docs/live-wallpapers.jpg) | ![Theme packs](docs/theme-packs.jpg) |

| Profiles on a big screen | Snap zones |
| --- | --- |
| ![Profiles with live preview](docs/fullscreen-profiles-before-after.jpg) | ![Snap zones](docs/snap-zones.jpg) |

> **Status: version 1.0, first public release.** Windows 10 and 11 are the main target. The automated checks run on Windows (GitHub Actions) and Linux, but DeskForge hasn't yet been tried on many real Windows PCs, so expect some rough edges and please [report problems](https://github.com/chickenssbboo332-beep/deskforge/issues). It also starts on macOS and Linux for development, but there it can't change your wallpaper or dark mode, and Now Playing only works on Windows.

---

## Getting started

You need [Node.js](https://nodejs.org) (version 20 or newer) and [Git](https://git-scm.com).

```bash
git clone https://github.com/chickenssbboo332-beep/deskforge.git
cd deskforge
npm install
npm start
```

### Or build the Windows installer

```bash
npm run dist
```

This makes `dist/DeskForge-Setup-<version>.exe`. Run it to install DeskForge like any other app: it asks where to install, adds Start menu and desktop shortcuts, and appears in *Settings > Apps* so you can uninstall it. Uninstalling keeps your settings and custom themes.

You can also download a ready-made installer without building anything from the [Releases page](https://github.com/chickenssbboo332-beep/deskforge/releases/latest). Every green run of the **CI** workflow also has one under *Artifacts* (you need to be signed in to GitHub).

The installer isn't code-signed (a signing certificate costs money), so Windows SmartScreen will say *"Windows protected your PC"*. Click **More info** then **Run anyway**. Only do this for an installer you built yourself or downloaded from this repository.

### Updating

Once DeskForge is installed, you don't need to download the installer again. Open **Settings > General > Updates** and click **Check for updates**, then **Download update**, then **Restart and update**. DeskForge closes for a few seconds, installs the new version in the same folder and opens again, keeping your themes, widgets and settings. It also checks by itself shortly after it starts and every few hours, and the tray menu says when a new version is ready.

This works from the first version that has the Updates panel onwards (v1.2.0). If you run DeskForge from the source code instead, update it with `git pull`.

The first time, a short **welcome tour** helps you pick how you'll use your desktop, a theme and your city (all optional; *Skip setup* is always there). After that, starting DeskForge opens its main window, so it shows on your **taskbar** like any other app. Close the window and DeskForge keeps running in the **tray** (the little icons by the clock, bottom-right of the taskbar): click its icon to open the window again, or right-click it to change theme, hide the dock or quit. If you turn on *Start with Windows*, DeskForge starts quietly in the tray instead of opening the window every time you sign in.

## Using DeskForge

### Themes

Open **Settings > Themes** and click a theme. Your wallpaper, Windows light/dark mode and DeskForge's accent colour all change at once.

- **Make your own:** choose any image as wallpaper and DeskForge suggests accent colours taken from the picture, and picks dark or light mode to suit it. Click a colour to use it, watch the live preview, name it and click **Save theme**.

  ![Making a theme with colours from the wallpaper](docs/theme-maker.jpg)
- **Windows accent colour and cursors (Windows only, off until you switch them on):** under *Windows accent colour and cursors*, turn on **Use the theme's accent colour in Windows** to colour the taskbar, Start menu, title bars and highlights with the theme's accent. Pick a **Cursors** style to give Windows DeskForge's own pointer, link hand and text cursor: in the theme's colour (they change with every theme), dark or light. Hover over the preview to try them. Before changing anything, DeskForge saves your current Windows colours and cursors. Switching an option off, or clicking **Restore my Windows look**, puts back exactly what you had. Some parts of Windows (such as Start on Windows 11) may only update after you sign out and back in.

  ![Windows accent colour and cursor options](docs/windows-look.jpg)
- **Day and night:** turn on *Switch themes at sunrise and sunset* and pick a daytime and a night-time theme. DeskForge looks up sunrise and sunset for your city (set it in **Settings > General**). If you pick a different theme by hand, DeskForge leaves it alone until the next sunrise or sunset.

### Live wallpaper

Open **Settings > Live** and click a scene. It plays where your wallpaper is, behind your desktop icons, on every screen, so icons, right-click and everything else on the desktop work as normal. Each card shows a small moving preview.

| Scene | What it does |
| --- | --- |
| **Aurora** | Ribbons of light ripple over snowy mountains, in your theme's colours |
| **Living sky** | The real sky where you live: the sun (or moon and stars) crosses it through the day, and rain, snow, fog and thunderstorms follow your real weather |
| **Pulse** | A ring of light that dances to your music |
| **Neon drive** | A glowing grid road towards a striped sunset; the grid beats with your music |
| **Tide** | Layers of waves under the moon; louder music makes bigger waves, and the sky follows the time of day |
| **Fireflies** | Warm lights drift and blink over a dark forest |
| **Silk** | Soft colours slowly flowing into each other; the lightest on your PC |

- **Your own wallpapers:** under *Your own wallpapers*, click **Add a picture or video…** and choose any picture (JPG, PNG, WebP, BMP), animated GIF or video (MP4, WebM, MOV). Pictures can stay **Still** or **Slow drift** (a gentle zoom and pan); GIFs and videos play on a loop with no sound. With *React to music* on, they gently pulse with the bass. DeskForge shows the file from where it is, so if you move or delete it, Aurora shows instead and Settings tells you.
- **React to music (Windows):** scenes move with whatever your PC is playing (Spotify, YouTube, games). DeskForge measures the sound right there on your PC to move the picture; nothing is recorded, saved or sent anywhere. Switch it off under *Options* if you prefer.
- **Saving power:** the animation rests while a maximised or full-screen app hides the desktop, and (if you like) while a laptop is on battery. *Smoothness* picks 30 or 60 frames a second. With *Reduce motion* on, you get a still picture that is redrawn once a minute.
- **Switching it off** (also in the tray menu) puts your normal wallpaper straight back.

![Live wallpaper scenes](docs/live-wallpapers.jpg)

![Settings > Live](docs/live-settings.jpg)

### Theme packs

Open **Settings > Packs** and click a pack. One click changes everything together: the colours and light or dark mode, the live wallpaper, the Windows taskbar style, the cursors, which widgets are on and how the dock looks. Each card shows the pack's live wallpaper moving, with its widgets and dock on top, and lists exactly what it changes. **Undo: back to my look** puts your own desktop back (even after trying several packs); it is in the tray menu too.

Built-in packs: **Cyberpunk**, **Cosy cabin**, **Minimal**, **Northern lights**, **Window seat** (the real sky and weather), **Night tide**, **Bass drop** and **Blossom**.

- **Share your look:** *Share my desktop as a pack…* saves what you see (colours, the wallpaper picture, live scene, taskbar, cursors, widgets and dock) in one `.deskforge-pack` file to send to a friend. Your apps, notes and other settings are not included. A video wallpaper can't go in a pack; the theme's picture goes instead.
- **Use someone else's:** *Import a pack…* and pick the file. Packs are only data (no code). DeskForge checks every value, only accepts real JPG, PNG, BMP or WebP pictures inside them, and never follows file paths from a pack.
- **Make a built-in pack:** add a JSON file to the [`packs`](packs) folder (copy one that's there).

![Settings > Packs](docs/theme-packs.jpg)

### Profiles and Focus mode

A **profile** changes your theme, the widgets that are on and the dock style all at once. DeskForge comes with three:

| Profile | Theme | Widgets | Dock |
| --- | --- | --- | --- |
| 🎯 Focus | Midnight | Clock, Focus Timer | Floating bar, auto-hide |
| 📚 Study | Daybreak | Clock, Calendar, Sticky Notes, Focus Timer | Dock |
| 🎮 Gaming | Aurora | System Stats, Now Playing | Hidden |

Use them from **Settings > Profiles** or the tray menu. **Focus mode** in the tray menu turns the Focus profile on and off. Whenever you use a profile, DeskForge remembers your desktop from before, so **Undo** always takes you back. Set your desktop up how you like and click **Save** to make your own profile, or **Update** to change one.

![Profiles in Settings](docs/profiles.jpg)

### Quick launcher

Press **Ctrl + Alt + Space** anywhere in Windows, type a few letters and press **Enter**. It finds your dock apps, themes, profiles and DeskForge actions such as Focus mode, Hide the dock or Manage widgets. Letters don't have to be next to each other: `ntpd` finds Notepad. Change the shortcut (or turn it off) in **Settings > General**. If another app already uses that shortcut, Settings tells you, so you can pick a different one. The tray menu has **Quick launcher** too.

![Quick launcher](docs/launcher.jpg)

### Music player

Open it from the sidebar in Settings (**Music player**), the tray menu or the quick launcher (type `music`). It has three tabs:

- **YouTube Music** and **YouTube**: the real websites, inside DeskForge. Search, play, make playlists and sign in like in a browser (you stay signed in). The bar on top shows the song with play/pause and skip buttons. (YouTube should also appear in Windows' own media controls and the Now Playing widget; that hasn't been checked on a real PC yet.) Links to other websites open in your normal browser. Nothing is downloaded or copied: it is YouTube's own player.
- **Spotify**: Spotify's songs are copy-protected, so they always play in the Spotify app (on this PC, your phone or a speaker) and DeskForge is the remote control.
  - With no setup: search opens in the Spotify app, and the panel shows and controls what Spotify (or any music app) is playing.
  - **Connect your Spotify account** for search, your playlists, shuffle and "play on" device choice right inside DeskForge. Spotify only allows this with **Spotify Premium** and your own free developer "app" (Spotify's rules since 2026, so DeskForge can't ship one shared key). The panel walks you through it: create an app on developer.spotify.com, add the Redirect URI `http://127.0.0.1:43821/callback`, tick Web API and paste the Client ID. You sign in on Spotify's own page in your browser; DeskForge never sees your password, and the sign-in key is stored encrypted with your Windows account.

Closing the window while music plays only hides it, so the music keeps going (untick **Keep playing when closed** to change that). The tray menu's **Stop music** closes it for real.

![Music player, Spotify tab](docs/music-spotify.png)

### Widgets

Switch widgets on and off in **Settings > Widgets**. Drag a widget anywhere with the mouse and DeskForge remembers where you put it.

**Right-click any widget** to change its size or opacity, lock all widgets in place (so clicks don't move them), reload it or hide it. Size and opacity are also in **Settings > Widgets**.

**Minimise a widget** by hovering over it and clicking the small **–** button in its corner (or right-click > *Minimise this widget*). It folds into a little tab showing its name. Drag the tab by its ⋮⋮ grip and click it to bring the widget back. A minimised widget keeps running, so a focus timer carries on counting. The tray menu and the quick launcher also have **Minimise all widgets** and **Restore all widgets**.

![Minimised widgets and the minimised dock](docs/minimise.jpg)

| Widget | What it shows |
| --- | --- |
| Clock | Time, date and a greeting |
| Weather | Temperature, sky, today's high/low, sunrise and sunset ([Open-Meteo](https://open-meteo.com), no account needed) |
| Now Playing | The song in Spotify, your browser or any app with Windows media controls, with play/pause and skip |
| System Stats | CPU, memory and disk usage |
| Calendar | This month, with today highlighted |
| Sticky Notes | A note that saves itself as you type |
| Focus Timer | A Pomodoro timer: 25 minutes focus, 5 minutes break, with a soft chime |
| Photos | Your own pictures, like a phone's photo widget: rounded, with the date the photo was taken, a new photo every so often and "On this day" memories. Four looks: Soft, Fluent (Windows 11), Adwaita (Linux) and Polaroid. Hover it for ‹ › and ⚙ |

![Calendar, focus timer and sticky notes widgets](docs/new-widgets.jpg)

![The Photos widget in its four looks: Soft, Fluent, Adwaita and Polaroid](docs/photos-widget.jpg)

### Dock

In **Settings > Dock** you can:

- choose the **Dock** style (icons grow on hover) or the **Floating bar** style
- put it at the bottom or top of the screen and change the icon size
- add programs and shortcuts with **Add apps…**, or drag files straight onto the dock
- add links such as `https://youtube.com` or `ms-settings:` (Windows Settings)
- reorder and remove items
- turn on **Hide automatically**: the dock slides away and comes back when your mouse touches the screen edge

To get the dock out of the way for a while, click the **▾** button at its end. It folds into a small handle at the screen edge, and clicking the handle brings it back. You can also use **Minimise dock** in the tray menu. DeskForge remembers minimised widgets and the minimised dock after a restart.

Tip: if you want the DeskForge dock to replace the taskbar, set the Windows taskbar to hide automatically (right-click the taskbar > Taskbar settings > *Automatically hide the taskbar*).

---

### Desktop: features for all of Windows

**Settings > Desktop** has features that change how Windows itself works, not just DeskForge. Each one is off until you switch it on.

**Snap zones.** Pick a layout (two halves, three columns, big left with two on the right, a wide centre for ultrawide screens, or four corners). Then hold **Shift** while you drag any window: the zones appear on that screen, and when you let go over one, the window fills it exactly. Let go of Shift first to cancel and drop the window normally. *Try it on this window* shows the zones and moves Settings into the next one.

![Snap zones in Settings](docs/snap-zones.jpg)

**Startup scenes.** Make a scene like *Study* (browser on the left, notes and music on the right) or *Gaming* (Steam and Discord side by side): pick a layout, add apps, and choose each app's zone. *Open* starts the apps and moves each window into its zone as it appears; apps that are already open are just moved into place, not opened twice. Scenes are also in the tray menu and the quick launcher (type *scene*). Web links open in your browser but stay where the browser puts them, because DeskForge can't tell which browser window is theirs.

![Startup scenes](docs/startup-scenes.jpg)

**Focus dimming.** Everything except the window you're using fades back, like a spotlight, and the spotlight glides to whichever window you click. Dimmed windows still work normally (clicks go straight through). The taskbar is never dimmed, and nothing is dimmed while the desktop, Start or Alt+Tab is in front, or while a full-screen game fills the screen. Pick how dark in Settings, or switch it from the tray menu or a hot corner.

![Focus dimming (illustration)](docs/focus-dim.jpg)

**Hot corners.** Push the mouse into a corner of the screen and rest it there for a moment to show the desktop, open Task View, Start, Windows search, quick settings or notifications, lock the PC, open the DeskForge quick launcher, switch Focus mode, or tuck the widgets away. Each corner does its own thing; pick how long to wait. Nothing happens while a mouse button is held, so dragging into a corner is safe, and a small ripple shows when a corner fires.

![Hot corners](docs/hot-corners.jpg)

**Taskbar style.** Make the real Windows taskbar *clear*, *tinted* with the theme colour, *frosted* or *acrylic*. This only changes how Windows draws it right now: pick *Windows' own taskbar*, or quit DeskForge, and it's back to normal. Explorer sometimes redraws the taskbar by itself (for example when Start opens), so DeskForge applies the style again every second while it's on. **Taskbar icons** (Windows 11) puts the icons in the centre or on the left. DeskForge saves your own setting first, so *Leave as it is* (or *Restore my Windows look*) puts it back.

![Taskbar styles](docs/taskbar-style.jpg)

How it works: DeskForge keeps one small PowerShell helper running while a Desktop feature is on. It asks Windows a few times a second where the mouse is and which window is being dragged (`src/main/native/window-helper.cs`). It never reads what's inside your windows, only their position, title and app name.

---

### General

In **Settings > General** you can set your city (for weather and sunset times), °C or °F, a 12- or 24-hour clock, **Reduce motion** (DeskForge also follows the Windows *Animation effects* setting), and starting DeskForge when you sign in.

**Backup:** save all your settings (themes you made, widget layout, dock apps) to a file and restore them later or on another PC. Before restoring, DeskForge keeps a copy of your current settings in its `backups` folder.

**Something not working?** In **Settings > General > Help**, *Make a report* writes a short summary (versions, screens, which features are on, recent warnings) to paste into a GitHub issue. It leaves out your city, user name, folders and dock apps, and you see the whole report before copying it.

If your `settings.json` ever gets damaged, DeskForge starts fresh but keeps the old file as `settings.broken-<time>.json`, so nothing is lost.

---

## Make your own widget

The quickest start:

```bash
npm run new-widget -- "My Widget"
```

That makes a ready-to-edit widget in your DeskForge widgets folder. Switch it on in **Settings > Widgets**, edit its `index.html`, then right-click the widget and choose **Reload** to see your change. (Add `--repo` to put it in this project's `widgets/` folder instead, if you want to contribute it.)

Before sharing a widget, check it for common mistakes:

```bash
npm run check-widgets                       # all widgets in this project
npm run check-widgets -- path/to/my-widget  # one widget
```

A widget is just a folder with two files:

```
my-widget/
  widget.json
  index.html
```

**widget.json** describes it:

```json
{
  "name": "My Widget",
  "description": "What it does, shown in Settings.",
  "author": "Your name",
  "width": 300,
  "height": 160
}
```

**index.html** is the widget itself. Here is a complete one that shows a random quote:

```html
<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8" />
    <style>
      html, body {
        margin: 0;
        height: 100%;
        overflow: hidden;
        background: transparent;      /* keep the window see-through */
        -webkit-app-region: drag;     /* lets you drag the widget around */
        font-family: var(--df-font);
        color: var(--df-text);
      }
      .card {
        margin: 8px;
        height: calc(100% - 16px);
        box-sizing: border-box;
        padding: 18px;
        border-radius: var(--df-radius);
        background: var(--df-surface);
        border: 1px solid var(--df-border);
        backdrop-filter: var(--df-blur);
        font-size: 18px;
        font-weight: 500;
      }
    </style>
  </head>
  <body>
    <div class="card" id="quote"></div>
    <script>
      const quotes = ['Stay curious.', 'Ship it, then improve it.', 'Small steps add up.'];
      document.getElementById('quote').textContent =
        quotes[Math.floor(Math.random() * quotes.length)];
    </script>
  </body>
</html>
```

To try it, open **Settings > Widgets > Open my widgets folder** (that's `%APPDATA%\DeskForge\widgets` on Windows), put your folder there, then close and reopen Settings and switch it on. If your folder has the same name as a built-in widget, yours replaces it, so a nice way to start is to copy one of the folders in [`widgets/`](widgets) and change it.

### Theme colours for widgets

DeskForge sets these CSS variables in every widget, and updates them when the theme changes:

| Variable | Use |
| --- | --- |
| `--df-accent` | the theme's accent colour |
| `--df-accent-soft` | the accent colour, see-through (good for backgrounds) |
| `--df-surface` | a frosted card background that suits light or dark mode |
| `--df-border` | a subtle border |
| `--df-text` / `--df-text-muted` | main and secondary text |
| `--df-font` | DeskForge's font |
| `--df-fill` / `--df-fill-hover` | a soft see-through fill for buttons, chips and bar tracks |
| `--df-strong` / `--df-on-strong` | the strongest colour (white in dark mode) and the text to put on it, for a main button |
| `--df-radius`, `--df-blur`, `--df-shadow`, `--df-ease` | DeskForge's corner radius, glass blur, soft shadow and animation curve |

**Design tip:** the built-in widgets are mostly white, grey and glass, and each uses the accent colour for just one thing (today's date, the timer ring). That keeps a desktop full of widgets calm. Move things with `transform` and `opacity` in animations, because they stay smooth, unlike changing `width` or `height`.

`<html>` also gets `data-mode="dark"` or `data-mode="light"`, so you can write `[data-mode='light'] .card { ... }`.

### Data for widgets: `window.deskforge`

Widgets can't use Node.js (for your safety, a widget can't read your files or start programs). Instead they can ask DeskForge for data:

| Call | Returns |
| --- | --- |
| `await deskforge.getWeather()` | `{ city, temperature, feelsLike, high, low, unit, description, icon, windSpeed, sunrise, sunset }` |
| `await deskforge.getSystemStats()` | `{ cpuPercent, memoryPercent, memoryUsedGB, memoryTotalGB, disk: { drive, usedPercent, freeGB }, uptimeHours, ... }` |
| `await deskforge.getNowPlaying()` | `{ title, artist, album, status, app }` or `null` (Windows only) |
| `deskforge.mediaControl('toggle' / 'next' / 'previous')` | controls the music |
| `await deskforge.getTheme()` | `{ name, mode, accent, ... }` |
| `deskforge.onThemeChange(theme => { ... })` | runs your function when the theme changes |
| `deskforge.formatTime(date)` | a time string in the user's 12h/24h choice |
| `await deskforge.getPreferences()` / `deskforge.onPreferencesChange(fn)` | `{ timeFormat, reduceMotion, temperatureUnit, widgetsLocked }` |

Each widget also gets its own `localStorage`, separate from every other widget, so it can remember things (like notes) between restarts.

### What widgets can and can't do

Widgets can be written by anyone, so DeskForge keeps each one in a box:

- A widget loads from its own address, `deskforge-widget://<folder-name>/`, and can only load files from its own folder.
- It can load images, fonts and data from `https://` websites, but not files from your computer.
- It has no Node.js, can't change settings, can't open programs, and can't ask for the camera, microphone or location.

Made a widget you're proud of? Open a pull request that adds it to the `widgets/` folder.

## Add a built-in theme

Put a wallpaper image in `themes/wallpapers/` and add a JSON file in `themes/`:

```json
{
  "name": "Ocean",
  "mode": "dark",
  "accent": "#2bb3c0",
  "wallpaper": "wallpapers/ocean.jpg"
}
```

The file name (without `.json`) is the theme's id.

---

## How the code is organised

DeskForge is built with [Electron](https://www.electronjs.org), which lets you make desktop apps with HTML, CSS and JavaScript. There are no frameworks and no build step, so you can open any file and read it.

```
src/
  main/                  runs in Node.js ("main process"), can touch the computer
    main.js              starts everything: tray icon, windows, and IPC messages
    settings-schema.js   what settings look like, and how to repair bad values
    settings-store.js    loads and saves settings.json safely
    validation.js        checks for theme files, widget manifests, links, screens
    backup.js            save and restore settings backups
    palette.js           picks accent colours out of a wallpaper
    profile-manager.js   desktop profiles, Focus mode and undo
    launcher-manager.js  the quick launcher window and its keyboard shortcut
    launcher-search.js   scores search matches for the launcher
    helper-process.js    talks to a long-running helper (used by Now Playing)
    diagnostics.js       privacy-safe report for bug reports
    theme-manager.js     applies themes and runs the sunrise/sunset switch
    widget-manager.js    finds widgets and opens a window for each one
    dock-manager.js      the dock window and its list of apps
    data-services.js     weather, city search and system stats
    windows-desktop.js   talks to Windows: wallpaper, dark mode, now playing
    window-helper.js     sees and moves other apps' windows (uses native/window-helper.cs)
    desktop-watcher.js   asks the window helper what's happening, while a feature needs it
    overlay-manager.js   the see-through layer over each screen (snap zones)
    snap-layouts.js      snap zone layouts and maths
    snap-manager.js      Shift-drag a window into a zone
    scenes.js            checks saved scenes and matches windows to apps
    scene-manager.js     opens a scene's apps and moves them into their zones
    focus-dim.js         which windows count for focus dimming, and where the spotlight goes
    focus-dim-manager.js moves the focus dimming spotlight to the active window
    hot-corners.js       which corner the mouse is in, and when to fire
    hot-corner-manager.js  watches the mouse and runs each corner's action
    taskbar-style.js     the colours and modes for each taskbar style
    taskbar-manager.js   restyles the real taskbar and moves its icons
    live-wallpaper.js    live wallpaper scenes, options, and when to rest
    live-wallpaper-manager.js  opens a live wallpaper window behind the icons on each screen
    packs.js             theme pack files: checking, sharing, undo snapshots
    pack-manager.js      applies, undoes, exports and imports theme packs
    music-manager.js     the Music player window (YouTube view + Spotify panel)
    music-sites.js       where the YouTube view may go, and reading what it plays
    spotify.js           Spotify sign-in (PKCE) and Web API calls
  preload/
    preload.js           the safe bridge (window.deskforge) between pages and main
  renderer/              web pages ("renderer processes")
    dock/                the dock
    settings/            the Settings window
    launcher/            the quick launcher
    overlay/             the see-through screen overlay
    live-wallpaper/      live wallpapers: scenes.js draws every scene (also used for previews)
    music/               the Music player's bar and Spotify panel
test/                    unit tests, and e2e/smoke.js which drives the real app
widgets/                 built-in widgets (one folder each)
themes/                  built-in themes and their wallpapers
packs/                   built-in theme packs
assets/                  app and tray icons
```

A few ideas that are worth knowing if you're new to Electron:

- **Main vs renderer.** Pages (widgets, the dock, Settings) can't touch your computer. They send a message (IPC) to the main process, which does the work. See `registerIpcHandlers()` in `src/main/main.js`.
- **Security.** Widgets are written by anyone, so in `main.js` every IPC message says which windows may send it. A widget can read the weather but can't change your settings or open programs. Widgets also load from their own `deskforge-widget://` address (see `widget-manager.js`).
- **See-through windows.** Widgets and the dock are frameless, transparent windows. The dock window is as wide as the screen, but clicks on its empty parts pass through to whatever is behind it (`setIgnoreMouseEvents`).
- **Talking to Windows.** Electron can't change the wallpaper or dark mode itself, so `windows-desktop.js` uses built-in Windows tools (`reg.exe` and PowerShell).

### Checks

```bash
npm run lint       # syntax check for every JavaScript file
npm test           # unit tests (settings, validation, weather parsing, backups)
npm run test:e2e   # starts the real app and checks windows, widget isolation, themes and settings
```

`test:e2e` uses a temporary settings folder. On Windows it really changes your wallpaper and dark mode while it runs (it switches back to the Ember theme at the end). GitHub Actions runs all three on Windows and Linux for every pull request.

Project notes: [status and work log](docs/STATUS.md), [QA log](docs/QA_LOG.md), [ideas backlog](docs/INNOVATION_BACKLOG.md).

## Known limitations

- The **Windows accent colour** uses registry settings that Windows reads but doesn't officially document, so a future Windows update could change how they behave. **Restore my Windows look** always puts your own values back. Click it *before* you uninstall DeskForge, because the uninstaller doesn't change Windows settings.
- DeskForge cursors replace the pointer, link hand and text cursor. The busy, resize and other cursors stay as they were.
- **Now Playing** keeps one small PowerShell helper running while the widget is on (it stops a minute after the widget closes).
- Pressing **Win + D** (show desktop) hides the widgets, because Windows treats them as normal windows.
- The dock only appears on your **main screen**.
- The **taskbar style** uses a Windows function that isn't officially documented (the same one TranslucentTB uses). Some Windows 11 updates draw parts of the taskbar themselves and may ignore it, and a "floating" taskbar isn't possible this way; the dock's *Floating bar* style is the closest.
- **Focus dimming** follows the active window a few times a second, so it lags a moment behind very fast window switching. Menus and pop-ups that reach outside their window are dimmed too.
- **Snap zones** don't move windows of apps running as administrator (Windows doesn't let a normal app move them), and very small zones can't shrink a window below the smallest size that app allows.
- **Auto-hide** and clicking "through" the empty parts of the dock rely on Windows (or macOS) mouse forwarding; on Linux the dock window blocks clicks along the bottom of the screen.
- **Live wallpapers** go behind the desktop icons using the same undocumented Windows trick other live wallpaper apps use (the "WorkerW" layer). If Windows doesn't allow it, DeskForge hides the live wallpaper rather than cover your icons, and Settings says so. Reacting to music needs Windows; the scenes still animate without it.
- The installer isn't code-signed yet, so SmartScreen warns about it.
- Each widget runs in its own Chromium process (that's what keeps them apart), so many widgets use a fair amount of memory. Switch off the ones you don't use.

## Roadmap ideas

- [x] Windows installer (electron-builder)
- [ ] Code signing and automatic updates
- [x] Apply the accent colour to Windows too
- [x] Cursor themes
- [ ] Widget gallery to browse and install widgets other people made
- [ ] Resizable widgets and per-widget settings
- [ ] Running-app indicators in the dock
- [ ] Multi-monitor support
- [ ] More widgets: calendar, to-do list, battery, notes, countdown

Want to help? Pick something from the list, open an issue to say you're on it, and send a pull request.

## Community

Come and chat, share your setups and theme packs, ask for help or suggest ideas on the **[DeskForge Discord](https://discord.gg/qTa77dAfV)**.

## Licence

[MIT](LICENSE). Weather data by [Open-Meteo](https://open-meteo.com) (CC BY 4.0).
