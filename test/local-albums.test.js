// The Local player's albums: what is read from a file's tags (local-tags.js), and how songs with
// messy tags are put together (lfAlbums in local.js). The files are made here: tags, no music.
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readTags, TAGS_V } = require('../local-tags');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'soranix-tags-'));
test.after(() => fs.rmSync(DIR, { recursive: true, force: true }));
const read = (name, data) => { const f = path.join(DIR, name); fs.writeFileSync(f, data); return readTags(f); };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const u32le = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const same = (m, want) => { for (const [k, v] of Object.entries(want)) assert.deepEqual(m[k], v, k); };

const COMMENTS = list => Buffer.concat([u32le(0), u32le(list.length), ...list.flatMap(s => [u32le(Buffer.byteLength(s)), Buffer.from(s)])]);
const LIST = ['TITLE=Song', 'ARTIST=One', 'ARTIST=Two', 'ALBUM=The Album', 'ALBUMARTIST=One', 'TRACKNUMBER=3/12', 'DISCNUMBER=2/2', 'COMPILATION=1', 'DATE=1994-04-19', 'LYRICS=la la'];
const WANT = { title: 'Song', artist: 'One, Two', album: 'The Album', albumArtist: 'One', track: 3, disc: 2, comp: true, year: 1994, hasLyrics: true, v: TAGS_V };

test('tags: FLAC', () => {
  const c = COMMENTS(LIST);
  same(read('a.flac', Buffer.concat([Buffer.from('fLaC'), Buffer.from([0x84, c.length >> 16, (c.length >> 8) & 255, c.length & 255]), c])), WANT);
});
test('tags: OGG / Opus, "ALBUM ARTIST" with a space too', () => {
  const ogg = list => Buffer.concat([Buffer.from('OggS'), Buffer.alloc(24), Buffer.from('OpusHead'), Buffer.alloc(11), Buffer.from('OpusTags'), COMMENTS(list)]);
  same(read('a.opus', ogg(LIST)), WANT);
  same(read('b.opus', ogg(['TITLE=x', 'ALBUM ARTIST=Someone'])), { albumArtist: 'Someone', disc: 0, comp: false });
});
test('tags: MP3', () => {
  const frame = (id, s) => Buffer.concat([Buffer.from(id), u32(s.length + 1), Buffer.alloc(2), Buffer.from([3]), Buffer.from(s)]);
  const b = Buffer.concat([frame('TIT2', 'Song'), frame('TPE1', 'One, Two'), frame('TALB', 'The Album'), frame('TPE2', 'One'), frame('TRCK', '3/12'), frame('TPOS', '2/2'), frame('TCMP', '1'), frame('TYER', '1994')]);
  same(read('a.mp3', Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, 0, 0, b.length >> 7, b.length & 127]), b])), { ...WANT, hasLyrics: false });
});
test('tags: M4A', () => {
  const atom = (n, ...d) => { const b = Buffer.concat(d); return Buffer.concat([u32(b.length + 8), Buffer.from(n, 'latin1'), b]); };
  const tag = (n, d) => atom(n, atom('data', u32(1), u32(0), d));
  const ilst = atom('ilst', tag('\xa9nam', Buffer.from('Song')), tag('\xa9ART', Buffer.from('One, Two')), tag('\xa9alb', Buffer.from('The Album')), tag('aART', Buffer.from('One')),
    tag('\xa9day', Buffer.from('1994')), tag('trkn', Buffer.from([0, 0, 0, 3, 0, 12, 0, 0])), tag('disk', Buffer.from([0, 0, 0, 2, 0, 2])), tag('cpil', Buffer.from([1])));
  same(read('a.m4a', atom('moov', atom('udta', atom('meta', u32(0), ilst)))), { ...WANT, hasLyrics: false });
});
test('tags: none at all, the file name is used', () => {
  same(read('One - Song.wav', Buffer.from('nothing')), { title: 'Song', artist: 'One', album: '', albumArtist: '', disc: 0, comp: false });
});

/* ---- the albums ---- */
const LOCAL = fs.readFileSync(path.join(__dirname, '..', 'local.js'), 'utf8').replace(/\r\n/g, '\n');
const piece = (a, b) => { const i = LOCAL.indexOf(a), j = LOCAL.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return LOCAL.slice(i, j); };
let sortBy = 'title';
const { lfAlbums, lfSortRows } = new Function('LS', piece('const LF_SORTS', 'function lfSortMenu') + piece('const LF_DISC_DIR', 'function lfAlbumCards') + 'return { lfAlbums, lfSortRows };')({ get: () => sortBy });
let n = 0;
const song = (file, o = {}) => ({ id: String(++n), path: file, dir: file.replace(/[\\/][^\\/]*$/, ''), title: file.replace(/^.*[\\/]/, ''), artist: 'A', album: '', track: 0, disc: 0, ...o });
const show = list => lfAlbums(list).map(g => `${g.name} / ${g.by}: ${g.tracks.map(t => t.title).join(' ')}`);

test('albums: two with the same name stay apart', () => {
  assert.deepEqual(show([
    song('M:\\Queen\\Hits\\q1', { album: 'Greatest Hits', artist: 'Queen', track: 1 }), song('M:\\ABBA\\Hits\\a1', { album: 'Greatest Hits', artist: 'ABBA', track: 1 }),
    song('M:\\flat\\x', { album: 'Live', artist: 'X', albumArtist: 'X' }), song('M:\\flat\\y', { album: 'Live', artist: 'Y', albumArtist: 'Y' }),
  ]), ['Greatest Hits / ABBA: a1', 'Greatest Hits / Queen: q1', 'Live / X: x', 'Live / Y: y']);
});
test('albums: guests, capitals, spaces and a missing album artist don\'t split one', () => {
  assert.deepEqual(show([
    song('M:\\a\\1', { album: 'Hot Space', artist: 'Queen', albumArtist: 'Queen', track: 1 }), song('M:\\a\\2', { album: 'hot  space ', artist: 'Queen feat. David Bowie', track: 2 }),
    song('M:\\b\\3', { album: 'Hot Space', artist: 'queen', track: 3 }),
  ]), ['Hot Space / Queen: 1 2 3']);
});
test('albums: many artists are one album, by Various Artists', () => {
  const list = [song('M:\\mix\\1', { album: 'Mix', artist: 'A', track: 1 }), song('M:\\mix\\2', { album: 'Mix', artist: 'B', track: 2 })];
  assert.deepEqual(show(list), ['Mix / Various Artists: 1 2']);
  assert.deepEqual(show(list.map(t => ({ ...t, comp: true }))), ['Mix / Various Artists: 1 2']);
});
test('albums: discs play in order, from the tag, the album\'s name or the folder', () => {
  const want = ['Wall / A: 1a 1b 2a 2b'];
  const four = f => [['2b', 2, 2], ['1b', 1, 2], ['2a', 2, 1], ['1a', 1, 1]].map(([t, d, k]) => f(t, d, k));
  assert.deepEqual(show(four((t, d, k) => song('M:\\Wall\\' + t, { album: 'Wall', disc: d, track: k }))), want);
  assert.deepEqual(show(four((t, d, k) => song('M:\\Wall\\' + t, { album: `Wall (Disc ${d})`, track: k }))), want);
  assert.deepEqual(show(four((t, d, k) => song('M:\\Wall\\' + t, { album: `Wall - CD ${d}`, track: k }))), want);
  assert.deepEqual(show(four((t, d, k) => song(`M:\\Wall\\CD${d}\\` + t, { album: 'Wall', track: k }))), want);
  assert.deepEqual(show(four((t, d, k) => song(`/music/Wall/Disc 0${d}/` + t, { track: k }))), want);
});
test('albums: no album tag', () => {
  assert.deepEqual(show([song('M:\\Demos\\10 z'), song('M:\\Demos\\2 y')]), ['Demos / A: 2 y 10 z'], 'the folder\'s name, in file order');
  assert.deepEqual(show([song('M:\\d\\1', { album: 'Real', track: 1 }), song('M:\\d\\2', { album: 'Real', track: 2 }), song('M:\\d\\3')]), ['Real / A: 1 2 3'], 'one song missed it');
  assert.deepEqual(show([song('M:\\Downloads\\1', { album: 'Real' }), song('M:\\Downloads\\2'), song('M:\\Downloads\\3')]), ['Downloads / A: 2 3', 'Real / A: 1'], 'loose files');
  assert.deepEqual(show([song('M:\\x', { artist: '' })]), [' / : x'], 'no folder either');
});
test('albums: names that only look like discs are left alone', () => {
  assert.deepEqual(show([song('M:\\a\\1', { album: 'CD1' }), song('M:\\b\\2', { album: 'Disco 2' }), song('M:\\Discovery\\3')]), ['CD1 / A: 1', 'Disco 2 / A: 2', 'Discovery / A: 3']);
});
test('sorting a list by album or artist keeps discs in order', () => {
  const list = [song('M:\\w\\c', { album: 'Wall', disc: 2, track: 1 }), song('M:\\w\\b', { album: 'Wall', disc: 1, track: 2 }), song('M:\\a\\z', { album: 'Animals', track: 1 })];
  for (const k of ['album', 'artist']) { sortBy = k; assert.deepEqual(lfSortRows(list).map(t => t.title), ['z', 'b', 'c'], k); }
  sortBy = 'title'; assert.deepEqual(lfSortRows(list).map(t => t.title), ['b', 'c', 'z']);
});
