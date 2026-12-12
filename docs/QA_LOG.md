# QA log

Severity follows the Bug Hunter & QA guide: Blocker, Critical, High, Medium, Low.
"Retest" says how the fix was checked.

| ID | Title | Severity | Status | Fix / retest |
| --- | --- | --- | --- | --- |
| QA-001 | Unreadable settings.json is silently replaced with defaults (user data loss) | High | Fixed | Reproduced with the 0.1 code (file overwritten, original text gone). Now backed up to `settings.broken-<time>.json`; test `store: an unreadable settings file is backed up` |
| QA-002 | Widgets loaded from `file://` could load any local file (images, media) into the widget | Medium | Fixed | `deskforge-widget://` scheme + CSP + path check; smoke test refuses `../package.json` (404) and `file:///etc/hosts` |
| QA-003 | Dock and Settings had no `window.open` handler; no permission handler anywhere | Medium | Fixed | Global `web-contents-created` rules and deny-all permission handler in `main.js` |
| QA-004 | Dock accepted any link scheme, including `javascript:` and `file:` | Medium | Fixed | `isSafeLink`; unit test + smoke test |
| QA-005 | Theme updates sent the wallpaper's full local path to every widget | Low | Fixed | Broadcast only `{id, name, mode, accent}`; smoke test checks widgets get no `wallpaper` |
| QA-006 | Sunrise/sunset wrong when the city's time zone differs from the PC's (times parsed as local) | Medium | Fixed | Open-Meteo `timeformat=unixtime`; test `weather: asks for unix times` |
| QA-007 | Widget saved on a monitor that is later unplugged opens off-screen and can't be reached | High | Fixed (logic) | `isVisibleOnScreens` + display-change listener; unit tests. Needs a real multi-monitor retest |
| QA-008 | Custom theme whose wallpaper file was moved/deleted sets an invalid wallpaper | Medium | Fixed | `applyTheme` checks the file exists and reports a problem instead |
| QA-009 | Weather/city requests had no timeout | Low | Fixed | `AbortSignal.timeout(10000)` |
| QA-010 | Polar day/night (no sunrise/sunset) would compare against invalid dates | Low | Fixed | Falls back to 07:00/19:00; test `sun: missing times` |
| QA-011 | Default widget stacking overlapped widgets of different heights | Low | Fixed | Stack by real heights; visible in screenshots |
| QA-012 | Widgets showed a scrollbar | Low | Fixed | `overflow: hidden`; visible in screenshots |
| QA-013 | Clock wrapped "AM" onto a second line in 12-hour locales | Low | Fixed | `formatToParts` layout; screenshot |
| QA-014 | Theme delete button couldn't be reached with the keyboard | Medium (accessibility) | Fixed | `role="button"`, `tabindex`, Enter/Space |
| QA-015 | Now Playing starts a PowerShell process every 4 s while the widget is on | Medium (performance) | Fixed (PR 6) | One long-running PowerShell helper answers line by line and stops after a minute idle; `test/helper-process.test.js` + Windows smoke check that repeat answers are fast |
| QA-018 | Switching any widget on/off, or changing size/opacity/lock, restarted **every** widget (a running focus timer reset) | Medium | Fixed (PR 8) | Diff-based `syncWidgets()` updates windows in place; smoke check "other widgets keep running" |
| QA-019 | Any display change (even the taskbar moving) restarted all widgets | Medium | Fixed (PR 8) | `rescueOffscreen()` only moves widgets that are off every screen |
| QA-020 | Hidden settings rows still showed ("Colours from your wallpaper" with no image chosen) because `.row` used `display:flex` | Low | Fixed (PR 11) | `.row[hidden]{display:none}`; screenshot `docs/windows-look.jpg` |
| QA-021 | UI felt "AI generated": emoji icons, many competing accent colours, heavy borders, uneven spacing | Medium (look and feel) | Fixed (PR 13) | One design system in `preload.js` variables; SVG icons; accent used only for highlights; before/after in `docs/redesign-*-before-after.jpg` |
| QA-022 | Choppy motion: dock magnify animated width/height (layout every frame), stats bars animated width | Medium (performance) | Fixed (PR 13) | Dock magnify eased in one requestAnimationFrame loop with `transform: scale`; bars use `scaleX`; all transitions limited to transform/opacity; reduced-motion respected |
| QA-023 | Starting DeskForge again showed no window, only widgets: nothing on the taskbar, and the main UI was only reachable through the hidden tray icon (Angad, real Windows PC) | Medium (usability) | Fixed (PR 14) | Every normal start opens the main window; a start at sign-in (`--hidden`) stays in the tray; 2 smoke checks |
| QA-024 | Music player: if YouTube couldn't load, the blank site view covered DeskForge's "couldn't load / Try again" message | Low | Fixed (music PR) | The view hides itself after a failed load and comes back on the next load; checked in the sandbox where YouTube is blocked |
| QA-025 | Music player: Spotify panel reloaded playlists on every YouTube page event | Low | Fixed (music PR) | Panel loads only when you switch to the Spotify tab |
| QA-016 | Win+D (show desktop) hides widgets | Low | Open (Windows behaviour) | Documented in README |
| QA-017 | Dock click-through relies on mouse forwarding that Linux doesn't support | Low | Open (platform limit) | Windows is the target; documented |

## Checks run

Latest (top of the stack, PR 13): `npm run lint` pass, `npm test` 82/82, `npm run test:e2e` 46/46 on Linux, `check-widgets` 7 widgets 0 errors. Smoothness was judged by eye on Linux under Xvfb (software rendering); it still needs a look on a real Windows PC with a GPU.

Latest (top of the stack, PR 11): `npm test` 80/80, `npm run test:e2e` 40/40 on Linux; the packaged app (PR 10) also passes the smoke test on Linux. Windows accent/cursor registry checks run in Windows CI.

PR 8: `npm test` 68/68, `npm run test:e2e` 37/37 on Linux; earlier PRs green on Windows and Linux CI.

Idle performance (Linux, Xvfb with software rendering, 4 default widgets + dock, measured over 30 s after start-up):
about **4% of one CPU core** and 10 processes. Memory summed over processes is ~935 MB RSS, which over-counts shared
memory; each widget is its own Chromium renderer. Real Windows with a GPU should use less CPU, but this needs measuring there.

Earlier runs:

- `npm run lint`: pass (Linux, Windows CI).
- `npm test`: 36/36 pass (Linux, Windows CI).
- `npm run test:e2e`: 20/20 on Linux (Windows-only checks skipped), 25/25 on Windows CI.

## Checks not run, and why

- Real Windows 10/11 desktop: no such machine available overnight. CI runs Windows Server.
- Multi-monitor, high-DPI, sleep/resume, long sessions: no hardware.
- Live weather: Open-Meteo is blocked in the development sandbox (it runs fine in CI's network, but the
  smoke test doesn't call it to stay independent of the internet).
- Playing a real song for Now Playing: no media session on CI.
