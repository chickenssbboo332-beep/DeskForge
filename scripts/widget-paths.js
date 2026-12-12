// Where DeskForge keeps the user's own widgets, worked out the same way
// Electron does (userData = app data folder + product name), so these
// scripts can run with plain Node.js.
const os = require('os');
const path = require('path');

function userWidgetsDir() {
  const home = os.homedir();
  const appData =
    process.platform === 'win32'
      ? process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
      : process.platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support')
        : process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(process.env.DESKFORGE_USER_DATA || path.join(appData, 'DeskForge'), 'widgets');
}

module.exports = { userWidgetsDir };
