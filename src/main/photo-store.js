// photo-store.js
// --------------
// Keeps the pictures you add to a photo widget (widgets/photos).
//
// Widgets are boxed in: they can't read files from your disk. So when you
// click "Add photos" in the widget, DeskForge (not the widget) shows the
// file picker and COPIES the pictures you chose into a private folder for
// that widget:
//
//   %APPDATA%\DeskForge\widget-photos\<widget id>\
//     photos.json        <- the list: names, dates, order
//     p-xxxxx.jpg ...    <- the copied pictures
//
// The widget then shows them from its own address,
//   deskforge-widget://<widget id>/__photos/p-xxxxx.jpg
// so it still can't see anything else on your computer. Copying also means
// your photos keep showing even if you move or delete the originals.
//
// This file has no Electron code in it, so the tests can run it directly.

const fs = require('fs');
const path = require('path');

// Picture types Chromium (the browser inside Electron) can draw. iPhone
// HEIC photos are not on the list: Windows can't show them without an
// extra add-on, so export them as JPEG first.
const PHOTO_TYPES = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif'];
const MAX_PHOTOS = 200;
const MAX_PHOTO_BYTES = 40 * 1024 * 1024; // 40 MB per picture is plenty

// The only file names the store makes, e.g. "p-lq3x9k2a-0.jpg".
const SAFE_NAME = /^p-[a-z0-9]+-[0-9]+\.[a-z0-9]+$/;

function extensionOf(filePath) {
  return path.extname(filePath).slice(1).toLowerCase();
}

function isPhoto(filePath) {
  return PHOTO_TYPES.includes(extensionOf(filePath));
}

// ---------------------------------------------------------------------------
// When was the photo taken?
// ---------------------------------------------------------------------------
//
// Cameras and phones write the date into the JPEG's "EXIF" data as text
// like "2024:07:14 19:15:02". Rather than decode the whole EXIF format we
// look for that pattern near the start of the file. A photo can hold more
// than one date (taken, edited), so we keep the earliest: that is when it
// was taken. Returns a Date, or null if there is none.
function readTakenDate(buffer) {
  const text = buffer.toString('latin1');
  const pattern = /((?:19|20)\d\d):([01]\d):([0-3]\d) ([0-2]\d):([0-5]\d):([0-5]\d)/g;
  let earliest = null;
  for (const m of text.matchAll(pattern)) {
    const [, y, mo, d, h, mi, s] = m.map(Number);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23) continue;
    const date = new Date(y, mo - 1, d, h, mi, s); // local time, like the camera's clock
    if (Number.isNaN(date.getTime())) continue;
    if (!earliest || date < earliest) earliest = date;
  }
  return earliest;
}

// Read just the first part of a file (EXIF lives at the start).
function readHead(filePath, bytes = 256 * 1024) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const read = fs.readSync(fd, buffer, 0, bytes, 0);
    return buffer.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

// `rootDir` is the "widget-photos" folder. Each widget gets its own folder
// inside it, named after the widget's id (in lower case, like its address).
function createPhotoStore(rootDir) {
  function folderFor(widgetId) {
    const id = String(widgetId).toLowerCase();
    // Widget ids are folder names checked by validation.js, but be careful anyway.
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(id) || id.includes('..')) throw new Error('Bad widget id');
    return path.join(rootDir, id);
  }

  function indexFile(widgetId) {
    return path.join(folderFor(widgetId), 'photos.json');
  }

  function readIndex(widgetId) {
    const file = indexFile(widgetId); // outside the try, so a bad id is an error
    try {
      const list = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(list) ? list.filter((p) => p && SAFE_NAME.test(p.file)) : [];
    } catch {
      return []; // no photos yet (or a damaged list: start again)
    }
  }

  function writeIndex(widgetId, list) {
    fs.mkdirSync(folderFor(widgetId), { recursive: true });
    const file = indexFile(widgetId);
    // Write to a spare file first, then swap it in, so a crash can't leave half a list.
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  }

  // What the widget gets: no paths on your disk, just names and dates.
  function list(widgetId) {
    return readIndex(widgetId).map(({ id, file, name, takenAt, addedAt }) => ({
      id,
      url: `__photos/${file}`,
      name,
      takenAt,
      addedAt,
    }));
  }

  // Copy pictures into the widget's folder. Returns { added, skipped, photos }.
  // Files that can't be used are skipped with a reason, not a crash.
  function add(widgetId, filePaths, now = Date.now()) {
    const photos = readIndex(widgetId);
    const added = [];
    const skipped = [];
    fs.mkdirSync(folderFor(widgetId), { recursive: true });

    for (const [i, filePath] of filePaths.entries()) {
      const label = path.basename(filePath);
      try {
        if (photos.length + added.length >= MAX_PHOTOS) throw new Error(`you can keep up to ${MAX_PHOTOS} photos`);
        if (extensionOf(filePath) === 'heic' || extensionOf(filePath) === 'heif') {
          throw new Error('HEIC photos need converting to JPEG first');
        }
        if (!isPhoto(filePath)) throw new Error("it isn't a picture DeskForge can show");
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) throw new Error("it isn't a file");
        if (stat.size > MAX_PHOTO_BYTES) throw new Error('it is bigger than 40 MB');

        const id = `p-${now.toString(36)}-${i}`;
        const file = `${id}.${extensionOf(filePath)}`;
        fs.copyFileSync(filePath, path.join(folderFor(widgetId), file));
        // The date inside the photo if it has one, otherwise the file's date.
        const taken = readTakenDate(readHead(filePath)) || stat.mtime;
        added.push({
          id,
          file,
          name: label.replace(/\.[^.]+$/, ''),
          takenAt: taken.toISOString(),
          addedAt: new Date(now).toISOString(),
        });
      } catch (err) {
        skipped.push(`${label}: ${err.message}`);
      }
    }

    writeIndex(widgetId, [...photos, ...added]);
    return { added: added.length, skipped, photos: list(widgetId) };
  }

  function remove(widgetId, photoId) {
    const photos = readIndex(widgetId);
    const gone = photos.find((p) => p.id === photoId);
    if (gone) {
      fs.rmSync(path.join(folderFor(widgetId), gone.file), { force: true });
      writeIndex(widgetId, photos.filter((p) => p !== gone));
    }
    return list(widgetId);
  }

  function removeAll(widgetId) {
    for (const photo of readIndex(widgetId)) {
      fs.rmSync(path.join(folderFor(widgetId), photo.file), { force: true });
    }
    writeIndex(widgetId, []);
    return [];
  }

  // Turn "__photos/p-xxx.jpg" from a widget's address into the file on
  // disk, or null if it isn't one of that widget's photos.
  function resolve(widgetId, name) {
    if (!SAFE_NAME.test(name)) return null;
    if (!readIndex(widgetId).some((p) => p.file === name)) return null;
    return path.join(folderFor(widgetId), name);
  }

  return { list, add, remove, removeAll, resolve };
}

module.exports = { createPhotoStore, readTakenDate, isPhoto, PHOTO_TYPES, MAX_PHOTOS };
