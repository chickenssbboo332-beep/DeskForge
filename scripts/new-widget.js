// new-widget.js
// -------------
// Makes a new widget folder from a starter template.
//
//   npm run new-widget -- "My Widget"          -> in your DeskForge widgets folder
//   npm run new-widget -- "My Widget" --repo   -> in this project's widgets/ folder
//
// Then open DeskForge Settings > Widgets and switch it on.

const fs = require('fs');
const path = require('path');
const { userWidgetsDir } = require('./widget-paths');
const { validateWidgetManifest } = require('../src/main/validation');

const args = process.argv.slice(2);
const toRepo = args.includes('--repo');
const name = args.filter((a) => !a.startsWith('--')).join(' ').trim();

if (!name) {
  console.log('Usage: npm run new-widget -- "My Widget" [--repo]');
  process.exit(1);
}

// "My Cool Widget!" -> "my-cool-widget"
const folderName = name
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 64);

if (validateWidgetManifest(folderName, {}).error) {
  console.error(`"${name}" doesn't make a usable folder name. Try letters and numbers.`);
  process.exit(1);
}

const baseDir = toRepo ? path.join(__dirname, '..', 'widgets') : userWidgetsDir();
const target = path.join(baseDir, folderName);
if (fs.existsSync(target)) {
  console.error(`There is already a widget folder at ${target}. Pick another name.`);
  process.exit(1);
}

fs.mkdirSync(target, { recursive: true });
const templateDir = path.join(__dirname, 'widget-template');
for (const file of fs.readdirSync(templateDir)) {
  // JSON-escape the name for widget.json, and HTML-escape it for index.html.
  const safeName = file.endsWith('.json')
    ? JSON.stringify(name).slice(1, -1)
    : name.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const text = fs.readFileSync(path.join(templateDir, file), 'utf8').replaceAll('__NAME__', safeName);
  fs.writeFileSync(path.join(target, file), text);
}

console.log(`Made a new widget in ${target}`);
console.log('Open DeskForge Settings > Widgets and switch it on. Edit index.html, then right-click the widget > Reload.');
