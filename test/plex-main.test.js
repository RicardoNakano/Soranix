// plex-main.js (Plex): which of the server's music libraries Soranix uses (issue #91). A server
// can have several; the one picked in the library window is used for everything and kept.
// Plex's answers are stand-ins (fetch); Electron is a stand-in too (no keyring: kept unlocked).
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const realLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { safeStorage: { isEncryptionAvailable: () => false }, shell: { openExternal() {} } };
  return realLoad.call(this, req, ...rest);
};
const { register, chooseSection } = require('../plex-main.js');
Module._load = realLoad;

const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });

const SERVER = 'http://plex.test:32400';
const MUSIC = { key: '3', type: 'artist', title: 'Music' };
const FILMS = { key: '5', type: 'movie', title: 'Films' };
const CLASSICAL = { key: '7', type: 'artist', title: 'Classical' };
const LIVE = { key: '9', type: 'artist', title: 'Live recordings' };

// a Plex server stand-in with these libraries; every address asked is kept
function plexServer(libraries) {
  const asked = [], srv = { libraries, asked };
  globalThis.fetch = async url => {
    const u = String(url);
    asked.push(u);
    const answer = u.startsWith('https://plex.tv/') ? { username: 'jo' }
      : u.includes('/identity') ? { MediaContainer: { machineIdentifier: 'm1' } }
      : u.includes('/library/sections') && !/\/library\/sections\/\d/.test(u) ? { MediaContainer: { Directory: srv.libraries } }
      : u.startsWith(SERVER + '/library/sections/') ? { MediaContainer: { Metadata: [] } }
      : { MediaContainer: { friendlyName: 'Home server' } };
    return { ok: true, status: 200, text: async () => JSON.stringify(answer), json: async () => answer };
  };
  return srv;
}

function plex(dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soranix-plex-'))) {
  let handler;
  register({ handle: (name, fn) => { if (name === 'pxapi') handler = fn; } }, { getPath: () => dir });
  return { call: (fn, ...args) => handler(null, fn, args), dir };
}
const searched = srv => srv.asked.filter(u => u.includes('/search?')).map(u => u.match(/\/library\/sections\/(\d+)\//)[1]);

// ---------------------------------------------------------------- choosing

test('chooseSection: the music libraries only, the first one unless another was picked', () => {
  assert.deepEqual(chooseSection([MUSIC, FILMS, CLASSICAL], ''), { sectionId: '3', sections: [{ id: '3', title: 'Music' }, { id: '7', title: 'Classical' }] });
  assert.equal(chooseSection([MUSIC, FILMS, CLASSICAL], '7').sectionId, '7', 'the one picked');
  assert.equal(chooseSection([MUSIC, CLASSICAL], '9').sectionId, '3', 'picked but gone from the server: the first');
  assert.equal(chooseSection([MUSIC, FILMS], '5').sectionId, '3', 'not a music library: the first');
});

test('chooseSection: no music library at all', () => {
  assert.throws(() => chooseSection([FILMS], ''), /No Music library/);
  assert.throws(() => chooseSection([], ''), /No Music library/);
});

// ---------------------------------------------------------------- the library window's list

test('connected: every music library is listed, the first one in use', async () => {
  plexServer([MUSIC, FILMS, CLASSICAL, LIVE]);
  const px = plex();
  await px.call('setLogin', SERVER, 'tok');
  assert.deepEqual(await px.call('sections'), [
    { id: '3', title: 'Music', on: true },
    { id: '7', title: 'Classical', on: false },
    { id: '9', title: 'Live recordings', on: false },
  ]);
});

test('picking another library: everything asks it, and it is kept for next time', async () => {
  const srv = plexServer([MUSIC, CLASSICAL, LIVE]);
  const px = plex();
  await px.call('setLogin', SERVER, 'tok');
  const list = await px.call('setSection', '7');
  assert.deepEqual(list.filter(s => s.on).map(s => s.id), ['7']);
  await px.call('findPage', 'bach', 'all', 0);
  assert.deepEqual(searched(srv), ['7']);
  // Soranix started again: the same library
  const again = plex(px.dir);
  await again.call('findPage', 'bach', 'all', 0);
  assert.deepEqual(searched(srv), ['7', '7']);
  assert.deepEqual((await again.call('sections')).filter(s => s.on).map(s => s.id), ['7']);
});

test('a library that is not on the server (or not music) cannot be picked', async () => {
  plexServer([MUSIC, FILMS, CLASSICAL]);
  const px = plex();
  await px.call('setLogin', SERVER, 'tok');
  await assert.rejects(px.call('setSection', '5'), /library/i);
  await assert.rejects(px.call('setSection', '42'), /library/i);
  assert.deepEqual((await px.call('sections')).filter(s => s.on).map(s => s.id), ['3'], 'still the one before');
});

test('connecting to the same server again keeps the library picked', async () => {
  const srv = plexServer([MUSIC, CLASSICAL]);
  const px = plex();
  await px.call('setLogin', SERVER, 'tok');
  await px.call('setSection', '7');
  await px.call('setLogin', SERVER, 'tok');
  await px.call('findPage', 'x', 'all', 0);
  assert.deepEqual(searched(srv), ['7']);
});

test('the library picked was removed from the server: back to the first one', async () => {
  const srv = plexServer([MUSIC, CLASSICAL, LIVE]);
  const px = plex();
  await px.call('setLogin', SERVER, 'tok');
  await px.call('setSection', '9');
  srv.libraries = [MUSIC, CLASSICAL];
  assert.deepEqual((await px.call('sections')).filter(s => s.on).map(s => s.id), ['3']);
  await px.call('findPage', 'x', 'all', 0);
  assert.deepEqual(searched(srv), ['3']);
});

test('one music library: listed alone (the library window shows no choice then)', async () => {
  plexServer([MUSIC, FILMS]);
  const px = plex();
  await px.call('setLogin', SERVER, 'tok');
  assert.deepEqual(await px.call('sections'), [{ id: '3', title: 'Music', on: true }]);
});
