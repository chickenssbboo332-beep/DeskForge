// focus-dim.js
// ------------
// The decisions behind focus dimming, kept free of Electron so they can be
// tested: which windows count, and where the clear "hole" goes on a screen.

// Windows' own shell windows: the desktop, taskbar, Start, Alt+Tab, menus...
// While one of these is active, nothing is dimmed.
const SHELL_CLASSES = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  'Windows.UI.Core.CoreWindow',
  'XamlExplorerHostIslandWindow',
  'MultitaskingViewFrame',
  'ForegroundStaging',
  'TaskListThumbnailWnd',
  'NotifyIconOverflowWindow',
  'TopLevelWindowForOverflowXamlIsland',
  '#32768', // menus
]);

// What to do for the active window:
//   'dim'  -> dim around it
//   'off'  -> nothing to dim around (the desktop, Start, a minimised window)
//   'keep' -> leave things as they are (one of DeskForge's own little windows)
function decide(active, ownPid) {
  if (!active || active.minimized) return 'off';
  if (SHELL_CLASSES.has(active.className)) return 'off';
  // Clicking a DeskForge widget or the dock shouldn't move the spotlight,
  // but the Settings window is a normal window like any other.
  if (active.pid === ownPid && active.title !== 'DeskForge') return 'keep';
  if (active.bounds.width < 40 || active.bounds.height < 40) return 'keep';
  return 'dim';
}

const intersects = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

// For one screen: where to draw the dim (its work area, so the taskbar is
// left alone) and the hole for the active window, relative to that area.
// Returns null when this screen needs no dimming at all: a full-screen app
// (like a game) fills it.
function planForDisplay(display, windowRect) {
  const area = display.workArea;
  if (windowRect) {
    const b = display.bounds;
    const coversScreen =
      windowRect.x <= b.x && windowRect.y <= b.y &&
      windowRect.x + windowRect.width >= b.x + b.width &&
      windowRect.y + windowRect.height >= b.y + b.height;
    if (coversScreen) return null;
  }
  const hole =
    windowRect && intersects(windowRect, area)
      ? { x: windowRect.x - area.x, y: windowRect.y - area.y, width: windowRect.width, height: windowRect.height }
      : null;
  return { area, hole };
}

module.exports = { SHELL_CLASSES, decide, planForDisplay };
