// Tests for photo-store.js: the pictures you add to a Photos widget.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createPhotoStore, readTakenDate } = require('../src/main/photo-store');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'deskforge-photos-'));
}

// A tiny fake JPEG with an EXIF-style date inside it.
function fakePhoto(dir, name, date = '') {
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), Buffer.from(`Exif\0\0${date}\0`)]));
  return file;
}

test('the date a photo was taken is read from its EXIF text', () => {
  const buffer = Buffer.from('xx2024:07:14 19:15:02\0yy2025:01:02 10:00:00\0');
  const date = readTakenDate(buffer);
  assert.equal(date.getFullYear(), 2024);
  assert.equal(date.getMonth(), 6); // July
  assert.equal(date.getDate(), 14);
});

test('no date in the photo gives null', () => {
  assert.equal(readTakenDate(Buffer.from('nothing here 2024:13:40 99:00:00')), null);
});

test('photos are copied in, listed without disk paths, and removed', () => {
  const root = tempDir();
  const source = tempDir();
  const store = createPhotoStore(root);
  const a = fakePhoto(source, 'Beach.jpg', '2023:08:01 12:00:00');
  const b = fakePhoto(source, 'Snow.PNG');

  const result = store.add('photos', [a, b], 1_000);
  assert.equal(result.added, 2);
  assert.deepEqual(result.skipped, []);
  assert.equal(result.photos[0].name, 'Beach');
  assert.equal(new Date(result.photos[0].takenAt).getFullYear(), 2023);
  assert.match(result.photos[1].url, /^__photos\/p-[a-z0-9]+-1\.png$/);
  for (const photo of result.photos) assert.ok(!JSON.stringify(photo).includes(source), 'no disk paths');

  // The copy keeps working after the original is deleted.
  fs.rmSync(a);
  const file = store.resolve('photos', result.photos[0].url.replace('__photos/', ''));
  assert.ok(fs.existsSync(file));

  const left = store.remove('photos', result.photos[0].id);
  assert.equal(left.length, 1);
  assert.ok(!fs.existsSync(file));
  assert.deepEqual(store.removeAll('photos'), []);
  assert.deepEqual(store.list('photos'), []);
});

test('files that are not pictures are skipped with a reason', () => {
  const store = createPhotoStore(tempDir());
  const source = tempDir();
  const text = path.join(source, 'notes.txt');
  fs.writeFileSync(text, 'hi');
  const heic = fakePhoto(source, 'IMG_0001.HEIC');
  const result = store.add('photos', [text, heic, path.join(source, 'missing.jpg')]);
  assert.equal(result.added, 0);
  assert.equal(result.skipped.length, 3);
  assert.match(result.skipped[1], /HEIC/);
});

test('each widget only gets its own photos, and odd names are refused', () => {
  const store = createPhotoStore(tempDir());
  const source = tempDir();
  const { photos } = store.add('photos', [fakePhoto(source, 'a.jpg')]);
  const name = photos[0].url.replace('__photos/', '');
  assert.ok(store.resolve('photos', name));
  assert.equal(store.resolve('other-widget', name), null);
  assert.equal(store.resolve('photos', '../settings.json'), null);
  assert.equal(store.resolve('photos', 'photos.json'), null);
  assert.throws(() => store.list('../evil'), /Bad widget id/);
});
