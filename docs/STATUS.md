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
| Rescue widgets from unplugged monitors | Logic verified, not tested with real monitors | `isVisibleOnScreens` tests |
| **Themes** | | |
| Apply wallpaper + dark mode + accent together | Verified on Windows CI (registry values and wallpaper path checked) | smoke test |
| Custom themes | Implemented, save verified via schema tests | `theme-manager.js` |
| Sunrise/sunset auto switch | Logic verified (time zones via Unix times, polar fallback); not run across a real sunset | `test/validation.test.js` |
| Accent colour applied to Windows itself | Missing (deliberately: needs undocumented registry keys) | see `INNOVATION_BACKLOG.md` |
| Cursor themes | Missing | see backlog |
| **Dock** | | |
| Dock window, click-through, magnify, bounce, bar style | Verified rendering on Linux; click-through forwarding is Windows/macOS-only | screenshots, smoke test |
| Pinned apps, links, reorder, drag-and-drop | Implemented; link safety verified | smoke test |
| Auto-hide | Implemented, needs a real Windows mouse test | `dock.js` |
| Multi-monitor dock | Missing (primary screen only) | backlog |
| **App** | | |
| Settings window, tray, single instance, start at login | Implemented | smoke test opens Settings |
| Settings safety (schema, atomic save, broken-file backup, migration) | Verified | `test/settings.test.js` |
| Backup and restore | Verified (file format); dialogs not automated | `test/backup.test.js` |
| 12/24h clock, reduce motion | Verified | smoke test |
| Installer / packaging | Missing | backlog |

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
