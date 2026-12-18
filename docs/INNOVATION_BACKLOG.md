# Innovation backlog

Ideas for making DeskForge more useful, ranked roughly by value for effort.
Status: **Implemented**, **In progress** (open PR), **Accepted** (planned), **Deferred** or **Rejected**, with a reason.

| # | Idea | User benefit | Effort | Risk | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Widget right-click menu (size, opacity, lock, hide) | Customise a widget without hunting through Settings | S | Low | Implemented (PR 1) |
| 2 | Dock auto-hide | More screen space; dock appears at the edge | S | Low (needs Windows mouse test) | Implemented (PR 1) |
| 3 | 12/24h clock and reduce motion | Personal preference and accessibility | S | Low | Implemented (PR 1) |
| 4 | Backup and restore | Safe experimenting, moving to a new PC | S | Low | Implemented (PR 1) |
| 5 | More widgets: calendar, sticky notes, focus timer | Daily usefulness; shows off per-widget storage | M | Low | In progress (PR 2) |
| 6 | Widget starter template + validator (`npm run new-widget`, `npm run check-widgets`) | Makes "anyone can make a widget" real | S | Low | In progress (PR 2) |
| 7 | Desktop profiles ("Study", "Gaming", "Focus") saving theme + widgets + dock | One click to change the whole desktop for what you're doing | M | Low | In progress (PR 3), with Focus mode and undo |
| 8 | Accent colour suggested from the wallpaper | Custom themes look good with no colour skills | S | Low | In progress (PR 4), with a live preview |
| 9 | Quick launcher / command palette (global shortcut) | Keyboard users open apps, themes, profiles and settings fast | M | Medium (shortcut conflicts) | In progress (PR 5); conflicts are detected and reported |
| 10 | Long-running Now Playing helper | Less CPU than a PowerShell process every 4 s (QA-015) | M | Medium (WinRT in PowerShell) | In progress (PR 6); verified on Windows CI with no music playing, still needs a real song test |
| 11 | Installer and auto-update (electron-builder) | People can install without Node.js | M | Medium; publishing needs Angad's approval | Installer built (Angad asked, 2026-12-12); auto-update and signing still open |
| 12 | Accent colour for Windows itself | Theme reaches the taskbar and Start | M | High: undocumented registry keys, needs Explorer refresh | Built (PR 11) after Angad said yes (2026-12-12): off by default, isolated in `system-look.js`, original values backed up and restorable; checked on Windows CI |
| 13 | Cursor themes | Completes the theme pillar | M | High: registry + `SPI_SETCURSORS`, must back up and restore the user's scheme | Built (PR 11): DeskForge draws its own .cur files (accent, dark, light) for Arrow, Hand and IBeam; backup + restore like 12 |
| 14 | Dock on every monitor / chosen monitor | Multi-monitor users | M | Medium | Deferred: needs hardware to test |
| 15 | Running-app indicators in the dock | Know what's open | L | High: needs native window enumeration | Deferred |
| 16 | Online widget gallery | Share widgets easily | L | High: downloading untrusted code needs signing/permissions | Deferred until local install flow is solid |
| 19 | First-run welcome tour (profile, theme, city, tips) | New users get a nice desktop in under a minute and learn the hidden features | S | Low | In progress (PR 7) |
| 17 | Diagnostics export (redacted) | Easier bug reports | S | Low | In progress (PR 9) |
| 18 | Telemetry / usage tracking | – | – | Privacy | Rejected: not wanted, against product guardrails |
| 20 | Minimise widgets and the dock (Angad's request, 2026-12-12) | Clear the desktop for a moment without switching things off | S | Low | Built (PR 12) |
| 21 | Visual redesign: glass panels, blurred wallpaper backdrop, SVG icons, smooth dock (Angad's request, 2026-12-12) | App feels modern and hand-made, not generated; smoother motion | M | Low | Built (PR 13) |
| 22 | Snap zones: Shift-drag any window into a layout (Angad picked, 2026-12-12) | Tidy multi-window work without dragging edges by hand | M | Medium: needs a helper process to see other windows | Built (PR 15) |
| 23 | Taskbar styling: clear, tinted, blurred; centred or left icons (Angad picked) | The real taskbar matches the theme | M | High: undocumented Windows API, Explorer resets it | Built (PR 16): re-applied every second, handed back on quit; icon position backed up and restorable |
| 24 | Hot corners (Angad picked) | One flick of the mouse to show the desktop, Task View, launcher… | S | Low | Built (PR 18) |
| 25 | Focus dimming (Angad picked) | Everything but the active window fades, to help concentrate | M | Medium: see-through overlay over all apps | Built (PR 19) |
| 26 | Startup scenes (Angad picked) | One click opens your apps and lays them out | M | Medium: matching new windows to apps | Built (PR 20): matched by program name, links not arranged |
| 27 | Floating taskbar (Angad asked for ideas) | Taskbar looks like a floating pill | L | High: Windows has no supported way; would mean hiding the real taskbar | Rejected for now: no safe way; the dock's floating bar style covers it |
| 28 | Live wallpapers that react to music, time of day and weather (Angad asked for bigger, more visible features, 2026-12-12) | The whole desktop comes alive; the most visible change DeskForge can make | L | High: going behind the icons uses the undocumented WorkerW trick (24H2 changed it); loopback audio | Built: falls back to hiding (never covers icons); rests when covered/on battery; music analysed locally only. Needs a real Windows 10/11 PC test |
| 29 | Theme packs: one-click full looks that people can share (Angad picked, 2026-12-12) | A completely different desktop in one click; sharing packs helps DeskForge grow | M | Medium: imported files are untrusted | Built: data-only files, every value checked, pictures checked by their bytes, no file paths accepted; Undo snapshot. Windows sound schemes not included yet |
| 30 | Music player with YouTube and Spotify (Angad asked, 2026-12-12) | Music without leaving DeskForge | L | Medium: Spotify needs Premium + own developer Client ID (2026 rules); Spotify DRM can't play in plain Electron, so Spotify plays in its app | Built: YouTube sites in a locked-down view, Spotify remote control via the official Web API. Ideas next: a mini player widget, Spotify album colours for live wallpapers |
