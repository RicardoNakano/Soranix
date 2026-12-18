// search-commands.js: artist:"Nas", year:1994... in the search box.   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, forSpotify, keep } = require('../search-commands.js');
const names = r => r.rows.map(x => x.name);
const song = (name, artist, album, year) => ({ type: 'track', name, artist, album, year });
const SONGS = [song('One Love', 'Nas', 'Illmatic', 1994), song('One Love', 'Bob Marley & The Wailers', 'Exodus', 1977), song('Old Town Road', 'Lil Nas X, Billy Ray Cyrus', '7 EP', 2019), song('Déjà Vu', 'Beyoncé', "B'Day", 2006)];

test('reads commands in any order and case, with or without quotes', () => {
  const p = parse('one love ARTIST:"Bob Marley" album:Exodus year:1970-1980');
  assert.deepEqual(p.cmds.map(c => [c.name, c.value]), [['artist', 'Bob Marley'], ['album', 'Exodus'], ['year', '1970-1980']]);
  assert.equal(p.rest, 'one love'); assert.equal(p.words, 'one love Bob Marley Exodus');
  assert.equal(parse('song:"One Love"').cmds[0].name, 'track'); assert.equal(parse('artist: “Nas”').cmds[0].value, 'Nas');
  assert.equal(parse('artist:"Nas').cmds[0].value, 'Nas');   // (the last quote not typed yet)
});
test('ordinary searches stay as they are', () => {
  for (const q of ['Love Song: Part 2', 'the year: 3000', 'year:abc', 'mixtitle:x', 'artist:', 'artist:""', 'C:\\Music', '']) assert.equal(parse(q).any, false, q);
  assert.equal(forSpotify('  nas one love '), 'nas one love');
});
test('for Spotify\'s Web API', () => {
  assert.equal(forSpotify('title:"One Love" artist:nas year:"1990 - 1999"'), 'track:"One Love" artist:"nas" year:1990-1999');
  assert.equal(forSpotify('love genre:"hip hop" tag:new'), 'love genre:"hip hop" tag:new');
});
test('keeps the results that fit', () => {
  assert.deepEqual(names(keep(SONGS, 'artist:"Nas"')), ['One Love']);             // (quotes: exactly that artist)
  assert.deepEqual(names(keep(SONGS, 'artist:nas')), ['One Love', 'Old Town Road']);
  assert.deepEqual(names(keep(SONGS, 'artist:"bob marley"')), ['One Love']);
  assert.deepEqual(names(keep(SONGS, 'artist:beyonce track:"deja vu"')), ['Déjà Vu']);
  assert.deepEqual(names(keep(SONGS, 'year:1990-2010')), ['One Love', 'Déjà Vu']);
  assert.deepEqual(names(keep(SONGS, 'album:illmatic year:2006')), []);
  assert.equal(keep(SONGS, 'just words').rows, SONGS);
});
test('artists and albums', () => {
  assert.deepEqual(names(keep([{ type: 'artist', name: 'Nas' }, { type: 'artist', name: 'Lil Nas X' }], 'artist:"nas"')), ['Nas']);
  const al = [{ type: 'album', name: 'Illmatic', artist: 'Nas', year: '1994-04-19' }, { type: 'album', name: 'Nasir', artist: 'Nas', year: '2018' }];
  assert.deepEqual(names(keep(al, 'album:illmatic')), ['Illmatic']); assert.deepEqual(names(keep(al, 'artist:"Nas" year:2018')), ['Nasir']);
});
test('what the results say nothing about is left out, and named', () => {
  const bare = SONGS.map(({ year, ...r }) => r), k = keep(bare, 'artist:"Nas" year:1994 genre:rap');
  assert.deepEqual(names(k), ['One Love']); assert.deepEqual(k.unused, ['year', 'genre']);
  assert.deepEqual(keep([], 'year:1994'), { rows: [], unused: [] });
});
test('a year alone still searches for something; which ones only the Web API can answer', () => {
  const { onlyWebApi } = require('../search-commands.js');
  assert.equal(parse('year:1994').words, '1994');
  assert.equal(onlyWebApi(parse('artist:nas album:x'), false), false);
  assert.equal(onlyWebApi(parse('year:1994'), false), true); assert.equal(onlyWebApi(parse('year:1994'), true), false);
  assert.equal(onlyWebApi(parse('genre:rap'), true), true);
});
test('as Spotify\'s web player describes songs and albums', () => {
  assert.equal(keep([{ type: 'track', name: 'x', artists: [{ name: 'Nas' }], album: { name: 'Illmatic' } }], 'album:illmatic artist:"Nas"').rows.length, 1);
  assert.equal(keep([{ type: 'album', name: 'Illmatic', artists: [{ name: 'Nas' }], release_date: '1994-04-19' }], 'year:1994').rows.length, 1);
});
