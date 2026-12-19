# DeskForge status and work log

This file tracks what works, what's partly done and what's missing, with evidence.
"Verified" means a test or a real run checked it, and the evidence column says which.

Test environments used so far:
- **Linux (Ubuntu), virtual screen (Xvfb):** unit tests + Electron smoke test.
- **Windows, GitHub Actions `windows-latest`** (Windows Server, not a desktop Windows 10/11 PC):
  unit tests + Electron smoke test, including real wallpaper and dark mode changes.
- **Not yet:** a real Windows 10 or Windows 11 desktop PC, multi-monitor setups, high-DPI screens.

## Feature inventory (roadmap pillars)

| Feature | Status | Evidence / files |
| --- | --- | --- |
| **Widgets** | | |
| Widget windows (frameless, transparent, draggable, positions saved) | Verified | smoke test; `src/main/widget-manager.js` |
| Clock, weather, now playing, system stats widgets | Verified (weather with sample data only; live Open-Meteo blocked in the dev sandbox) | smoke test, `test/data-services.test.js` |
| Now Playing on Windows | Partial: script runs on Windows CI (returns "nothing playing"); reading a real song not yet seen | smoke test on `windows-latest` |
| Widget isolation (own `deskforge-widget://` origin, CSP, no Node, IPC allowlist) | Verified | smoke test: settings/dock calls refused, `../` and `file://` refused |
| User widgets folder, override built-ins | Implemented, manual check only | `listWidgets()` |
| Per-widget size/opacity, lock, right-click menu | Implemented; size/opacity/lock saving verified, menu not automated | `test/settings.test.js`, smoke test |
| Photos widget (your own pictures, copied into a private per-widget folder; 4 looks; EXIF dates; shuffle; "On this day") | Verified on Linux (Electron run, screenshots of each look); store and "only its own photos" checks in unit tests; not yet seen on a real Windows PC | `widgets/photos`, `src/main/photo-store.js`, `test/photo-store.test.js` |
| Rescue widgets from unplugged monitors | Logic verified, not tested with real monitors | `isVisibleOnScreens` tests |
| **Themes** | | |
| Apply wallpaper + dark mode + accent together | Verified on Windows CI (registry values and wallpaper path checked) | smoke test |
| Custom themes | Implemented, save verified via schema tests | `theme-manager.js` |
| Sunrise/sunset auto switch | Logic verified (time zones via Unix times, polar fallback); not run across a real sunset | `test/validation.test.js` |
| Accent colour applied to Windows itself | Built, opt-in, with backup/restore; registry values checked on Windows CI; not seen on a real Windows 11 taskbar yet | `claude/windows-accent-cursor` |
| Cursor themes | Built (accent/dark/light .cur files drawn by DeskForge), opt-in, with restore; registry checked on Windows CI; not seen on a real PC yet | `claude/windows-accent-cursor` |
| **Dock** | | |
| Dock window, click-through, magnify, bounce, bar style | Verified rendering on Linux; click-through forwarding is Windows/macOS-only | screenshots, smoke test |
| Pinned apps, links, reorder, drag-and-drop | Implemented; link safety verified | smoke test |
| Auto-hide | Implemented, needs a real Windows mouse test | `dock.js` |
| Multi-monitor dock | Missing (primary screen only) | backlog |
| **Music player** | | |
| Music window with YouTube Music / YouTube (real sites in a locked-down view, own signed-in session) | Built; window, tabs and "couldn't load" message checked on Linux; YouTube itself not loaded in the dev sandbox (network blocked), needs a real PC test | `music-manager.js`, `test/music.test.js` (allowed sites) |
| Spotify without setup (open app, search in app, control what plays via Windows media session) | Built; media controls reuse Now Playing (verified on Windows CI with nothing playing) | `music.js` |
| Spotify account (PKCE sign-in, search, playlists, play/pause/next/shuffle, device choice) | Built; sign-in flow and API calls verified against a pretend Spotify (unit tests + app run with a fake API); not yet run against real Spotify | `spotify.js`, `test/music.test.js` |
| **App** | | |
| Settings window, tray, single instance, start at login | Implemented | smoke test opens Settings |
| Settings safety (schema, atomic save, broken-file backup, migration) | Verified | `test/settings.test.js` |
| Backup and restore | Verified (file format); dialogs not automated | `test/backup.test.js` |
| 12/24h clock, reduce motion | Verified | smoke test |
| Installer / packaging | NSIS .exe built by `npm run dist` and in Windows CI; packaged app passes the smoke test on Linux; not yet installed on a real PC | claude/windows-installer |

## Work log

### 2026-12-12 night shift (Claude)

**Baseline (before changes):** `npm run lint` passed. No tests existed. App started on Linux with no console errors.

1. **Settings safety.** New `settings-schema.js` (validated, versioned schema with migration) and a rewritten
   `settings-store.js` (atomic saves, broken file backed up). Fixed QA-001 (data loss). Tests: `test/settings.test.js`.
2. **Widget isolation.** Widgets now load from `deskforge-widget://<id>/` with a Content Security Policy, and a
   path check stops `../` tricks (QA-002). Global rules block navigation, pop-ups, webviews and permission prompts (QA-003).
3. **IPC validation.** Arguments checked; unsafe dock links refused (QA-004); theme broadcasts no longer send
   file paths to widgets (QA-005).
4. **Time zones.** Sunrise/sunset now use Unix timestamps (QA-006).
5. **Multi-monitor.** Off-screen widgets are moved back; dock and widgets follow display changes (QA-007).
6. **Missing wallpaper** no longer blanks the desktop (QA-008). **Fetch timeouts** added (QA-009).
7. **Features:** widget right-click menu, size, opacity, lock; dock auto-hide; 12/24h clock; reduce motion;
   backup/restore; focus outlines and ARIA labels.
8. **Tests:** 36 unit tests (`npm test`) and a 25-check Electron smoke test (`npm run test:e2e`), both
   passing on Windows and Linux in GitHub Actions (`.github/workflows/ci.yml`).

**Remaining risks:** nothing has been run on a real Windows 10/11 desktop PC yet; the dock's click-through and
auto-hide depend on Windows mouse forwarding; Now Playing starts PowerShell every few seconds while that widget is on.

### 2026-12-12 night shift, part 2: idea PRs (stacked, merge in order)

| PR | Branch | What | Tests added |
| --- | --- | --- | --- |
| #1 | `claude/project-thread-xooq6s` | First version + QA hardening (above) | 36 unit, 25 smoke |
| #2 | `claude/more-widgets` | Calendar, Sticky Notes, Focus Timer widgets; `new-widget` and `check-widgets` tools | 4 unit |
| #3 | `claude/desktop-profiles` | Desktop profiles, Focus mode, undo; schema v2 | 7 unit, 2 smoke |
| #4 | `claude/wallpaper-colours` | Accent colours from wallpaper, live theme preview | 8 unit, 3 smoke |
| #5 | `claude/quick-launcher` | Quick launcher with global shortcut | 6 unit, 5 smoke |
| #6 | `claude/now-playing-helper` | One long-running Now Playing helper (QA-015) | 6 unit, Windows smoke |
| #7 | `claude/welcome-tour` | First-run welcome tour | 1 unit, 3 smoke |
| (new) | `claude/theme-packs` | Theme packs: one click changes colours, live wallpaper, taskbar, cursors, widgets and dock; 8 built-in packs; Undo; share as a `.deskforge-pack` file (picture inside) and import; Settings > Packs with moving previews; tray submenu | 5 unit, 11 smoke |
| (new) | `claude/project-thread-j0w92g` | Live wallpapers: 7 animated scenes behind the desktop icons (Aurora, Living sky with real time and weather, Pulse, Neon drive, Tide, Fireflies, Silk); react to music via Windows sound loopback; rest when covered or on battery; your own pictures (still or slow drift), GIFs and videos; Settings > Live with moving previews | 7 unit, 20 smoke (+1 Windows-only: behind the icons) |
| #20 | `claude/startup-scenes` | Startup scenes: one click opens a set of apps and moves each into its snap zone; already-open apps are arranged, not reopened; tray and launcher entries | 6 unit, 3 smoke (+1 Windows-only, opens Notepad) |
| #19 | `claude/focus-dim` | Focus dimming: everything but the active window fades, spotlight glides between windows; tray and hot-corner toggle; skips the taskbar, shell and full-screen apps | 7 unit, 2 smoke (1 Windows-only) |
| #18 | `claude/hot-corners` | Hot corners: rest the mouse in a screen corner to show the desktop, Task View, Start, search, lock, the launcher, Focus mode or tuck widgets away; ripple feedback | 6 unit, 4 smoke |
| #16 | `claude/taskbar-style` | Taskbar style (clear, tinted, frosted, acrylic) for the real Windows taskbar, re-applied while on and handed back on quit; Windows 11 icon position with backup/restore | 6 unit, 5 smoke (3 Windows-only) |
| #15 | `claude/snap-zones` | Desktop page + snap zones: hold Shift while dragging any window to drop it into a layout zone. Adds the window helper (C# compiled by PowerShell) that later desktop features share | 6 unit, 5 smoke (2 Windows-only) |
| #14 | `claude/open-on-start` | Starting DeskForge opens its main window so it shows on the taskbar; start at sign-in stays in the tray (Angad's request) | 2 smoke |
| #13 | `claude/ui-refresh` | Visual redesign (Angad's request): glass panels over a blurred wallpaper, calm monochrome palette, SVG icons instead of emoji, smooth dock magnify; animations use only transform/opacity | 1 unit |
| #12 | `claude/minimise-bars` | Minimise widgets to small tabs and the dock to a handle (Angad's request), remembered across restarts | 1 unit, 6 smoke |
| #11 | `claude/windows-accent-cursor` | Opt-in Windows accent colour + DeskForge cursors (accent/dark/light) with backup and restore | 8 unit, 6 smoke (5 Windows-only) |
| #10 | `claude/windows-installer` | Windows installer (.exe) via electron-builder, built and smoke-tested in Windows CI | 1 CI job |
| #9 | `claude/diagnostics` | Privacy-safe diagnostics report for bug reports | 4 unit, 2 smoke |
| #8 | `claude/final-qa` | Final QA pass: widgets update in place (QA-018), display changes don't restart widgets (QA-019), perf numbers | 4 smoke |

Each PR's base is the one before it, so GitHub shows only that PR's changes. After #1 is merged into `main`,
GitHub moves #2 onto `main` automatically when the old branch is deleted, and so on down the stack.
