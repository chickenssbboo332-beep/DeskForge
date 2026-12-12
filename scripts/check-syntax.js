// A tiny "linter": runs `node --check` on every JavaScript file so that
// syntax errors are caught before you start the app.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const skip = new Set(['node_modules', '.git', 'dist']);
let failed = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.js')) {
      try {
        execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
      } catch (err) {
        failed++;
        console.error(err.stderr.toString());
      }
    }
  }
}

walk(root);
if (failed) {
  console.error(`${failed} file(s) have syntax errors.`);
  process.exit(1);
}
console.log('All JavaScript files look fine.');
