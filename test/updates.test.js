// Tests for the in-app updater's helpers (src/main/updates.js).
const test = require('node:test');
const assert = require('node:assert');
const { friendlyUpdateError, plainNotes } = require('../src/main/updates');

test('a release without latest.yml gets a clear message', () => {
  const message = friendlyUpdateError(new Error('Cannot find latest.yml in the latest release artifacts (HttpError: 404)'));
  assert.match(message, /update files/);
});

test('no internet gets a clear message', () => {
  assert.match(friendlyUpdateError(new Error('net::ERR_INTERNET_DISCONNECTED')), /internet connection/);
  assert.match(friendlyUpdateError(new Error('getaddrinfo ENOTFOUND github.com')), /internet connection/);
});

test('a damaged download says it was thrown away', () => {
  assert.match(friendlyUpdateError(new Error('sha512 checksum mismatch')), /damaged/);
});

test('other errors keep only their first line', () => {
  const message = friendlyUpdateError(new Error('Something odd\n    at stack line'));
  assert.strictEqual(message, "Updating didn't work: Something odd");
});

test('release notes lose their HTML', () => {
  const notes = plainNotes('<h2>Music Update</h2><ul><li>New player &amp; playlists</li><li>Fixes</li></ul>');
  assert.strictEqual(notes, 'Music Update\nNew player & playlists\nFixes');
  assert.strictEqual(plainNotes(null), '');
  assert.strictEqual(plainNotes([{ note: '<p>One</p>' }, { note: 'Two' }]), 'One\n\nTwo');
});
