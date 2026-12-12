// Tests for profile-manager.js: applying, undoing and saving desktop profiles.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createStore } = require('../src/main/settings-store');
const { createProfileManager } = require('../src/main/profile-manager');
const { normalizeSettings } = require('../src/main/settings-schema');

// A store in a temp folder and a manager whose "apply" steps just record calls.
function setup(initial = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'deskforge-profiles-')), 'settings.json');
  const store = createStore(() => file);
  store.replaceAll({ ...initial });
  const calls = [];
  const manager = createProfileManager(store, {
    theme: async (id) => {
      calls.push(`theme:${id}`);
      store.update({ activeThemeId: id }); // like the real applyTheme
      return { problems: [] };
    },
    widgets: () => calls.push('widgets'),
    dock: () => calls.push('dock'),
    changed: () => calls.push('changed'),
  });
  return { store, manager, calls };
}

test('new settings come with the starter profiles', () => {
  const ids = normalizeSettings({}).profiles.map((p) => p.id);
  assert.deepEqual(ids, ['focus', 'study', 'gaming']);
});

test('applying a profile changes theme, widgets and dock, and redraws them', async () => {
  const { store, manager, calls } = setup({ activeThemeId: 'ember' });
  await manager.applyProfile('study');
  const settings = store.get();
  assert.equal(settings.activeThemeId, 'daybreak');
  assert.deepEqual(settings.widgets.enabled, ['clock', 'calendar', 'sticky-notes', 'focus-timer']);
  assert.equal(settings.dock.style, 'dock');
  assert.equal(settings.activeProfileId, 'study');
  assert.deepEqual(calls, ['widgets', 'dock', 'theme:daybreak', 'changed']);
});

test('undo brings back the desktop from before the first profile', async () => {
  const { store, manager } = setup({
    activeThemeId: 'sakura',
    widgets: { enabled: ['weather'] },
    dock: { style: 'bar', autoHide: false, enabled: true },
  });
  await manager.applyProfile('study');
  await manager.applyProfile('gaming'); // switching between profiles...
  await manager.undo(); // ...still undoes all the way back
  const settings = store.get();
  assert.equal(settings.activeThemeId, 'sakura');
  assert.deepEqual(settings.widgets.enabled, ['weather']);
  assert.equal(settings.dock.style, 'bar');
  assert.equal(settings.activeProfileId, null);
  assert.equal(settings.previousDesktop, null);
  assert.equal(await manager.undo(), null, 'nothing more to undo');
});

test('focus mode turns on the Focus profile and off again', async () => {
  const { store, manager } = setup({ activeThemeId: 'ember' });
  await manager.setFocusMode(true);
  assert.equal(store.get().activeProfileId, 'focus');
  assert.equal(store.get().dock.autoHide, true);
  await manager.setFocusMode(false);
  assert.equal(store.get().activeThemeId, 'ember');
  assert.equal(store.get().activeProfileId, null);
});

test('the current desktop can be saved as a profile and updated later', async () => {
  const { store, manager } = setup({ activeThemeId: 'aurora', widgets: { enabled: ['clock'] } });
  const profile = manager.saveCurrentAs('  Coding  ', '💻');
  assert.equal(profile.name, 'Coding');
  assert.equal(profile.themeId, 'aurora');
  assert.deepEqual(profile.widgetsEnabled, ['clock']);
  assert.ok(store.get().profiles.some((p) => p.id === profile.id));

  store.update({ activeThemeId: 'midnight' });
  manager.updateFromCurrent(profile.id);
  assert.equal(store.get().profiles.find((p) => p.id === profile.id).themeId, 'midnight');

  assert.throws(() => manager.saveCurrentAs('   '), /name/);
});

test('deleting the active profile clears it; unknown profiles give a clear error', async () => {
  const { store, manager } = setup();
  await manager.applyProfile('gaming');
  manager.deleteProfile('gaming');
  assert.equal(store.get().activeProfileId, null);
  assert.ok(!store.get().profiles.some((p) => p.id === 'gaming'));
  await assert.rejects(manager.applyProfile('gaming'), /no longer exists/);
});

test('settings from version 1 are upgraded to include profiles', () => {
  const settings = normalizeSettings({ schemaVersion: 1, activeThemeId: 'aurora' });
  assert.equal(settings.schemaVersion, 2);
  assert.equal(settings.profiles.length, 3);
  assert.equal(settings.activeThemeId, 'aurora');
});

test('starter profiles can be put back after "Update" made them all the same', () => {
  const { store, manager } = setup({ activeThemeId: 'aurora' });
  assert.equal(manager.startersChanged(), false);
  // Clicking "Update" on every card copies the current desktop into each one.
  for (const id of ['focus', 'study', 'gaming']) manager.updateFromCurrent(id);
  manager.saveCurrentAs('Coding', '💻');
  assert.equal(manager.startersChanged(), true);
  assert.equal(new Set(store.get().profiles.map((p) => p.themeId)).size, 1);

  manager.restoreStarters();
  const profiles = store.get().profiles;
  assert.equal(manager.startersChanged(), false);
  assert.deepEqual(profiles.map((p) => p.themeId), ['midnight', 'daybreak', 'aurora', 'aurora']);
  assert.equal(profiles[3].name, 'Coding', 'your own profiles are kept');
});

test('a deleted starter profile counts as changed and comes back', () => {
  const { manager } = setup();
  manager.deleteProfile('study');
  assert.equal(manager.startersChanged(), true);
  manager.restoreStarters();
  assert.deepEqual(manager.listProfiles().map((p) => p.id), ['focus', 'study', 'gaming']);
});
