// Tests for the widget author tools in /scripts.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const { checkWidget } = require('../scripts/check-widgets');

function makeWidget(files) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'deskforge-widget-')), 'test-widget');
  fs.mkdirSync(dir);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

test('check-widgets: a good widget passes', () => {
  const dir = makeWidget({
    'widget.json': JSON.stringify({ name: 'Good', description: 'ok', width: 200, height: 100 }),
    'index.html': '<style>body{background: transparent}</style>',
  });
  assert.deepEqual(checkWidget(dir), { errors: [], warnings: [] });
});

test('check-widgets: missing files and broken JSON are errors', () => {
  assert.match(checkWidget(makeWidget({ 'index.html': '' })).errors[0], /widget.json is missing/);
  assert.match(checkWidget(makeWidget({ 'widget.json': '{oops', 'index.html': '' })).errors[0], /not valid JSON/);
});

test('check-widgets: common mistakes are warned about', () => {
  const dir = makeWidget({
    'widget.json': JSON.stringify({ width: 50000 }),
    'index.html': `<script>require('fs'); setInterval(tick, 10)</script><img src="../secret.png"><a href="file:///C:/">`,
  });
  const { errors, warnings } = checkWidget(dir);
  assert.deepEqual(errors, []);
  const all = warnings.join('\n');
  for (const expected of [/limited to 1200/, /no "name"/, /Node\.js/, /file:\/\//, /outside its folder/, /transparent/, /every 10 ms/]) {
    assert.match(all, expected);
  }
});

test('new-widget: makes a widget that passes the checks, with the name safely escaped', () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'deskforge-new-'));
  execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'new-widget.js'), 'My <b>"Quote"</b>'], {
    env: { ...process.env, DESKFORGE_USER_DATA: userData },
  });
  const folder = path.join(userData, 'widgets', 'my-b-quote-b');
  assert.deepEqual(checkWidget(folder).errors, []);
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'widget.json'), 'utf8'));
  assert.equal(manifest.name, 'My <b>"Quote"</b>');
  assert.ok(!fs.readFileSync(path.join(folder, 'index.html'), 'utf8').includes('<b>'), 'HTML is escaped');
});
