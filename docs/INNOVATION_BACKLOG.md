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
