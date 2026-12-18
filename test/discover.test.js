// Spotify's Discover (app.js discoverFromArtists): artists like your top artists (Deezer's related
// artists), your own left out, a few songs each, no artist twice in a row.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const norm = new Function(/^const norm = .*;$/m.exec(APP)[0] + '\nreturn norm;')();
const discoverFromArtists = new Function('norm', /^async function discoverFromArtists\([\s\S]*?\n\}/m.exec(APP)[0] + '\nreturn discoverFromArtists;')(norm);
const keep = a => a;   // (no shuffling: the test sees the order)
const song = (artist, name, album = '') => ({ name, album, artist, artists: [{ name: artist }] });

test('artists related to a few of yours, not yours; a few songs each; karaoke and the like left out', async () => {
  const related = { 'Luke Combs': ['Chris Stapleton', 'Morgan Wallen', 'Zach Bryan'], 'Zach Bryan': ['Tyler Childers', 'Luke Combs'], Adele: ['Sam Smith'] };
  const asked = [];
  const d = await discoverFromArtists(['Luke Combs', 'Zach Bryan', 'Adele', 'Morgan Wallen'], {
    relatedArtists: async n => related[n] || [],
    songsBy: async n => { asked.push(n); return [song(n, n + ' 1'), song(n, n + ' 2'), song(n, n + ' (Karaoke Version)'), song(n, n + ' 3'), song(n, n + ' 4')]; },
    shuffle: keep, spread: l => l,
  }, 3, 8, 3);
  assert.deepEqual(d.from, ['Luke Combs', 'Zach Bryan', 'Adele']);
  assert.deepEqual(d.artists, ['Chris Stapleton', 'Tyler Childers', 'Sam Smith'], 'yours (Morgan Wallen, Luke Combs) left out, each once');
  assert.deepEqual(asked, d.artists);
  assert.equal(d.rows.length, 9, 'three songs each');
  assert.ok(!d.rows.some(t => /karaoke/i.test(t.name)));
});

test('a lookup that fails just gives less; nothing related: no songs (the random genre takes over)', async () => {
  const d = await discoverFromArtists(['A', 'B'], {
    relatedArtists: async n => { if (n === 'A') throw new Error('offline'); return ['C']; },
    songsBy: async () => { throw new Error('offline'); },
    shuffle: keep, spread: l => l,
  });
  assert.deepEqual(d.artists, ['C']);
  assert.deepEqual(d.rows, []);
  const none = await discoverFromArtists(['A'], { relatedArtists: async () => [], songsBy: async () => [], shuffle: keep, spread: l => l });
  assert.deepEqual(none.rows, []);
});

test('Discover tries your artists first, keeps a mix for a day, and keeps your top artists\' names', () => {
  const open = /^async function openDiscover\(fresh = false\) \{[\s\S]*?\n\}/m.exec(APP)[0];
  assert.match(open, /Date\.now\(\) - kept\.at < 864e5/);
  assert.match(open, /names: j\.items\.map\(a => a\.name\)/);
  assert.ok(open.indexOf('discoverFromArtists(') < open.indexOf("genres = ['indie'"), 'your artists before the random genre');
});
