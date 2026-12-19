// updates.js
// ----------
// Small helpers for the in-app updater (update-manager.js) that don't need
// Electron, so the tests can check them.

// Turn electron-updater's errors into something a person can act on.
function friendlyUpdateError(err) {
  const text = String((err && err.message) || err || '');
  if (/latest\.yml|404|Cannot find channel/i.test(text)) {
    return "The newest release doesn't have its update files yet. If it was published a few minutes ago, try again soon.";
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::|getaddrinfo|socket/i.test(text)) {
    return "Couldn't reach GitHub. Check your internet connection and try again.";
  }
  if (/sha512|checksum/i.test(text)) {
    return 'The download was damaged on the way, so it was thrown away. Try again.';
  }
  if (/rate limit|403/i.test(text)) {
    return 'GitHub is busy right now. Try again in a few minutes.';
  }
  return `Updating didn't work: ${text.split('\n')[0].slice(0, 200)}`;
}

// Release notes from GitHub are HTML. Keep just the words, short.
function plainNotes(notes) {
  if (!notes) return '';
  const text = Array.isArray(notes) ? notes.map((n) => n.note || '').join('\n') : String(notes);
  return text
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 1200);
}

module.exports = { friendlyUpdateError, plainNotes };
