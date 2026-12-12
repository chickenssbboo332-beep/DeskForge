// profile-manager.js
// ------------------
// Desktop profiles: one click changes the theme, the widgets that are on and
// the dock's look, for whatever you're doing ("Study", "Gaming", "Focus").
//
// Every time a profile is applied, the desktop as it was before is saved in
// `previousDesktop`, so "Undo" can always put things back. Focus mode is
// just the Focus profile plus that undo.
//
// This module only changes settings and then asks the other managers to
// redraw (the `apply` callbacks passed to `createProfileManager`), which
// keeps it easy to test without Electron.

const { normalizeDesktop, STARTER_PROFILES } = require('./settings-schema');

// Take a snapshot of the parts of the desktop a profile controls.
function captureDesktop(settings) {
  return normalizeDesktop({
    themeId: settings.activeThemeId,
    widgetsEnabled: settings.widgets.enabled,
    dock: settings.dock,
  });
}

// `store` is a settings store; `apply` has the functions that make a change
// visible: { theme(id), widgets(), dock(), changed() }.
function createProfileManager(store, apply) {
  function listProfiles() {
    return store.get().profiles;
  }

  // Put a desktop snapshot on screen.
  async function showDesktop(desktop) {
    store.update({
      widgets: { enabled: desktop.widgetsEnabled },
      dock: { ...desktop.dock },
    });
    apply.widgets();
    apply.dock();
    const result = await apply.theme(desktop.themeId);
    apply.changed();
    return result;
  }

  async function applyProfile(id) {
    const profile = listProfiles().find((p) => p.id === id);
    if (!profile) throw new Error('That profile no longer exists');
    const settings = store.get();
    // Remember how things were, unless we're switching between profiles
    // (then keep the original desktop, so Undo goes all the way back).
    const previous = settings.activeProfileId ? settings.previousDesktop : captureDesktop(settings);
    store.update({ previousDesktop: previous, activeProfileId: profile.id });
    return showDesktop(profile);
  }

  // Go back to the desktop from before the first profile was applied.
  async function undo() {
    const { previousDesktop } = store.get();
    if (!previousDesktop) return null;
    store.update({ previousDesktop: null, activeProfileId: null });
    return showDesktop(previousDesktop);
  }

  // Save what's on screen now as a new profile.
  function saveCurrentAs(name, icon) {
    const cleanName = String(name || '').trim().slice(0, 30);
    if (!cleanName) throw new Error('Give the profile a name first');
    const profile = {
      id: `profile-${Date.now()}`,
      name: cleanName,
      icon: icon || '✨',
      ...captureDesktop(store.get()),
    };
    store.update({ profiles: [...listProfiles(), profile] });
    apply.changed();
    return profile;
  }

  // Replace a profile's contents with what's on screen now.
  function updateFromCurrent(id) {
    const desktop = captureDesktop(store.get());
    store.update({ profiles: listProfiles().map((p) => (p.id === id ? { ...p, ...desktop } : p)) });
    apply.changed();
  }

  function deleteProfile(id) {
    const settings = store.get();
    store.update({
      profiles: listProfiles().filter((p) => p.id !== id),
      activeProfileId: settings.activeProfileId === id ? null : settings.activeProfileId,
    });
    apply.changed();
  }

  // Have any of the starter profiles (Focus, Study, Gaming) been changed or
  // deleted? Clicking "Update" on a card copies your current desktop into
  // it, so it's easy to end up with three profiles that look the same.
  function startersChanged() {
    const current = listProfiles();
    return STARTER_PROFILES.some((starter) => {
      const mine = current.find((p) => p.id === starter.id);
      return !mine || JSON.stringify(normalizeDesktop(mine)) !== JSON.stringify(normalizeDesktop(starter));
    });
  }

  // Put the starter profiles back as they first were. Profiles you made
  // yourself are kept; changed starters are reset; deleted ones come back.
  function restoreStarters() {
    const starters = structuredClone(STARTER_PROFILES);
    const starterIds = new Set(starters.map((p) => p.id));
    const own = listProfiles().filter((p) => !starterIds.has(p.id));
    store.update({ profiles: [...starters, ...own] });
    apply.changed();
  }

  // Focus mode on: apply the Focus profile. Off: undo.
  async function setFocusMode(on) {
    if (on) return applyProfile('focus');
    if (store.get().activeProfileId === 'focus') return undo();
    return null;
  }

  return {
    listProfiles,
    applyProfile,
    undo,
    saveCurrentAs,
    updateFromCurrent,
    deleteProfile,
    setFocusMode,
    startersChanged,
    restoreStarters,
  };
}

module.exports = { createProfileManager, captureDesktop };
