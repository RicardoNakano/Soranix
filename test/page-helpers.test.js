// Small pieces of the page (app.js) and the desktop app's own server (main.js): taken from their
// files and run on their own (those files only run in the app's window and Electron).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// a top-level function or constant from a file, by its name
function take(file, re, name, deps = {}) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const m = re.exec(src);
  assert.ok(m, `${name} in ${file}`);
  return new Function(...Object.keys(deps), `${m[0]}\nreturn ${name};`)(...Object.values(deps));
}
const fmt = take('app.js', /^const fmt = ms => \{[\s\S]*?\n\};/m, 'fmt');
const fmtLen = take('app.js', /^const fmtLen = .*;$/m, 'fmtLen', { fmt });
const byteRange = take('main.js', /^function byteRange\(range, total\) \{[\s\S]*?\n\}/m, 'byteRange');

test('a length as the player shows it', () => {
  assert.equal(fmt(0), '0:00');
  assert.equal(fmt(215000), '3:35');
  assert.equal(fmt(3723000), '1:02:03');
  assert.equal(fmt(-5), '0:00');
  assert.equal(fmt(undefined), '0:00');
});

test('a radio station\'s length is "live"; a song\'s is its length', () => {
  assert.equal(fmtLen(0, 'rb:abc'), 'live');
  assert.equal(fmtLen(0, 'ti:s123'), 'live', 'TuneIn too');
  assert.equal(fmtLen(215000, 'rb:abc'), '3:35', 'a station with a length (a podcast episode): its length');
  assert.equal(fmtLen(0, 'spotify:track:x'), '0:00');
  assert.equal(fmtLen(0, undefined), '0:00');
});

test('the local songs\' server: the bytes a Range asks for', () => {
  assert.deepEqual(byteRange('bytes=100-199', 1000), [100, 199]);
  assert.deepEqual(byteRange('bytes=500-', 1000), [500, 999]);
  assert.deepEqual(byteRange('bytes=900-5000', 1000), [900, 999]);
  assert.deepEqual(byteRange('bytes=0-', 1000), [0, 999]);
});

test('the local songs\' server: the last N bytes are the last ones', () => {
  assert.deepEqual(byteRange('bytes=-500', 1000), [500, 999]);
  assert.deepEqual(byteRange('bytes=-5000', 1000), [0, 999], 'more than the file: all of it');
});

test('the local songs\' server: what can\'t be served (416)', () => {
  assert.equal(byteRange('bytes=-0', 1000), null);
  assert.equal(byteRange('bytes=1000-', 1000), null);
  assert.equal(byteRange('bytes=500-100', 1000), null);
});
