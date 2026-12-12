// check-widgets.js
// ----------------
// Checks widget folders for common mistakes before you share them.
//
//   npm run check-widgets                  -> checks this project's widgets/
//   npm run check-widgets -- path/to/folder -> checks one widget, or a folder of widgets

const fs = require('fs');
const path = require('path');
const { validateWidgetManifest } = require('../src/main/validation');

const MAX_FOLDER_BYTES = 5 * 1024 * 1024;

function folderSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? folderSize(full) : fs.statSync(full).size;
  }
  return total;
}

// Returns { errors: [], warnings: [] } for one widget folder.
function checkWidget(folder) {
  const errors = [];
  const warnings = [];
  const id = path.basename(folder);
  const manifestPath = path.join(folder, 'widget.json');
  const htmlPath = path.join(folder, 'index.html');

  if (!fs.existsSync(manifestPath)) errors.push('widget.json is missing');
  if (!fs.existsSync(htmlPath)) errors.push('index.html is missing');
  if (errors.length) return { errors, warnings };

  let data;
  try {
    data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return { errors: [`widget.json is not valid JSON: ${err.message}`], warnings };
  }
  const result = validateWidgetManifest(id, data);
  if (result.error) errors.push(result.error);
  warnings.push(...(result.warnings || []));
  if (!data.name) warnings.push('widget.json has no "name"');
  if (!data.description) warnings.push('widget.json has no "description"');

  const html = fs.readFileSync(htmlPath, 'utf8');
  if (/\brequire\s*\(|\bprocess\.|\bnodeIntegration\b/.test(html)) {
    warnings.push('uses Node.js (require/process), which widgets do not have');
  }
  if (/file:\/\//i.test(html)) warnings.push('mentions file:// URLs, which widgets cannot load');
  if (/src=["']\.\.\//i.test(html) || /href=["']\.\.\//i.test(html)) {
    warnings.push('loads files from outside its folder ("../"), which DeskForge blocks');
  }
  if (!/background:\s*transparent/i.test(html)) {
    warnings.push('no "background: transparent" found; the window may show a white box');
  }
  if (/setInterval\([^,]+,\s*(\d+)\s*\)/.test(html)) {
    const fastest = Math.min(...[...html.matchAll(/setInterval\([^,]+,\s*(\d+)\s*\)/g)].map((m) => Number(m[1])));
    if (fastest < 250) warnings.push(`updates every ${fastest} ms, which can waste CPU and battery`);
  }
  if (folderSize(folder) > MAX_FOLDER_BYTES) warnings.push('folder is bigger than 5 MB');

  return { errors, warnings };
}

function isWidgetFolder(dir) {
  return fs.existsSync(path.join(dir, 'widget.json')) || fs.existsSync(path.join(dir, 'index.html'));
}

function main() {
  const target = path.resolve(process.argv[2] || path.join(__dirname, '..', 'widgets'));
  if (!fs.existsSync(target)) {
    console.error(`Not found: ${target}`);
    process.exit(1);
  }
  const folders = isWidgetFolder(target)
    ? [target]
    : fs
        .readdirSync(target, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => path.join(target, e.name));

  let errorCount = 0;
  for (const folder of folders) {
    const { errors, warnings } = checkWidget(folder);
    errorCount += errors.length;
    const status = errors.length ? '✗' : warnings.length ? '!' : '✓';
    console.log(`${status} ${path.basename(folder)}`);
    errors.forEach((e) => console.log(`    error:   ${e}`));
    warnings.forEach((w) => console.log(`    warning: ${w}`));
  }
  console.log(`\nChecked ${folders.length} widget(s): ${errorCount} error(s).`);
  process.exit(errorCount ? 1 : 0);
}

if (require.main === module) main();
module.exports = { checkWidget };
