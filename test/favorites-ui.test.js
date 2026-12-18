// The library's Favorites and Recent (app.js): which rows can be kept, how kept things show as
// cards, the sidebar's entries, what's said when something can't play. Taken from app.js and run
// on their own (app.js only runs in the player's window).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { SERVICES, serviceInfo } = require('../services');

const APP = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const same = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);
// a top-level declaration from app.js, given what it uses
function take(re, name, deps = {}) {
  const m = re.exec(APP);
  assert.ok(m, name + ' in app.js');
  return new Function(...Object.keys(deps), `${m[0]}\nreturn ${name};`)(...Object.values(deps));
}
const window = { SxServices: { SERVICES, serviceInfo } };
const SX_KIND = take(/^const SX_KIND = .*;$/m, 'SX_KIND');
const sxSvcName = take(/^const sxSvcName = .*;$/m, 'sxSvcName', { window });
const sxColor = take(/^const sxColor = .*;$/m, 'sxColor', { WEB: { px: { logoColor: '#E5A00D' } } });
const sxCards = take(/^const sxCards = [\s\S]*?\n\}\);$/m, 'sxCards', { sxSvcName, SX_KIND, sxColor });
const svcOfRow = t => (/^rb:/.test(t.uri) ? 'rb' : /^ti:/.test(t.uri) ? 'ti' : 'sp');
const ROW_SVC = { rb: 'rb', ti: 'ti', sp: 'spotify' };
const itemOf = YT => take(/^function sxItemOf\(r\) \{[\s\S]*?\n\}/m, 'sxItemOf', { YT, svcOfRow, ROW_SVC });
const sxError = take(/^const sxError = [\s\S]*?\.toUpperCase\(\);$/m, 'sxError', { sxSvcName });

test('kept things as covers: the name, then the service and what it is', () => {
  same(sxCards([{ key: 'ti:station:s9', svc: 'ti', kind: 'station', id: 's9', name: 'NRJ', img: 'n.png' }]),
    [{ type: 'sx', id: 'ti:station:s9', uri: 'sx:ti:station:s9', name: 'NRJ', artist: 'TuneIn · station', img: 'n.png', imgLarge: 'n.png', sx: { key: 'ti:station:s9', svc: 'ti', kind: 'station', id: 's9', name: 'NRJ', img: 'n.png' } }]);
  assert.equal(sxCards([{ key: 'pd:liked:liked', svc: 'pd', kind: 'liked', id: 'liked', name: '' }])[0].name, 'Pandora', 'no name: the service');
});

test('a list without a cover of its own: its songs\' covers, else the service\'s logo', () => {
  const four = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'];
  const [own, collage, one, none] = sxCards([
    { key: 'k1', svc: 'ytm', kind: 'playlist', id: '1', name: 'Gym', img: 'gym.jpg', covers: four },
    { key: 'k2', svc: 'ytm', kind: 'liked', id: 'liked', name: 'Liked music', covers: four },
    { key: 'k3', svc: 'nd', kind: 'liked', id: 'liked', name: 'Starred songs', covers: ['x.jpg', 'y.jpg'] },
    { key: 'k4', svc: 'px', kind: 'liked', id: 'liked', name: 'Top rated songs' },
  ], { px: 'logo-px.png' });
  assert.equal(own.img, 'gym.jpg', 'its own cover first'); assert.equal(own.collage, undefined);
  same(collage.collage, four, 'four songs\' covers: a 2x2 collage'); assert.equal(collage.img, '');
  assert.equal(one.img, 'x.jpg', 'fewer than four: the first'); assert.equal(one.collage, undefined);
  assert.equal(none.img, '', 'none known yet: no full-size picture');
  same(none.tile, { name: 'Plex', color: '#E5A00D', logo: 'logo-px.png' }, '...a tile: a small icon and the service\'s name, in its colour');
  assert.equal(own.tile, undefined); assert.equal(collage.tile, undefined); assert.equal(one.tile, undefined);
  assert.equal(sxColor('spotify'), '#1DB954'); assert.equal(sxColor('zz'), '#33FF33');
});

test('the service\'s logo: Soranix\'s badge in its colour (drawn once), Spotify\'s as it is', async () => {
  const drawn = [];
  const sxLogo = take(/^const sxLogo = .*;$/m, 'sxLogo', { WEB: { pd: {} }, redLogoUrl: (use, svc) => { drawn.push(svc); use('drawn-' + svc); } });
  assert.equal(await sxLogo('pd'), 'drawn-pd');
  assert.equal(await sxLogo('spotify'), 'icons/badge.png');
  assert.equal(await sxLogo('zz'), 'icons/badge.png', 'unknown: the badge');
  same(drawn, ['pd']);
});

test('the cards show a collage when a row has one', () => {
  assert.match(APP, /r\.collage \? `<div class="art collage">/);
  assert.match(APP, /r\.tile \? `<div class="art tile" style="--tc:/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8'), /\.ytcard \.art\.tile img\{width:28%/, 'the icon small');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8'), /\.ytcard \.art\.collage\{display:grid;grid-template-columns:1fr 1fr/);
});

test('what can be kept: playlists and albums of the playing service, radio stations', () => {
  const ytm = itemOf({ on: true, svc: 'ytm' });
  same(ytm({ type: 'playlist', id: 'PL1', name: 'Gym', owner: 'me', img: 's.jpg', imgLarge: 'b.jpg' }), { svc: 'ytm', kind: 'playlist', id: 'PL1', name: 'Gym', sub: 'me', img: 'b.jpg' });
  same(ytm({ type: 'album', id: 7, name: 'Takk', artist: 'Sigur Rós' }), { svc: 'ytm', kind: 'album', id: '7', name: 'Takk', sub: 'Sigur Rós', img: '' });
  assert.equal(ytm({ type: 'artist', id: 'a' }), null, 'an artist: not yet');
  assert.equal(ytm({ type: 'track', uri: 'ytm:x', id: 'x' }), null, 'a song: not a list');
  assert.equal(ytm(null), null);
  const ti = itemOf({ on: true, svc: 'ti' });
  same(ti({ type: 'track', uri: 'ti:s9', id: 's9', name: 'NRJ', img: 'n.png' }), { svc: 'ti', kind: 'station', id: 's9', name: 'NRJ', img: 'n.png' });
  same(itemOf({ on: false })({ type: 'playlist', id: 'p', name: 'Mine' }).svc, 'spotify');
});

test('when it can\'t play: why, in the player\'s words', () => {
  const it = { svc: 'ti', name: 'NRJ' };
  assert.equal(sxError({ error: 'not_set_up' }, it), 'TUNEIN IS NOT SET UP HERE');
  assert.equal(sxError({ error: 'could_not_load', message: 'offline' }, it), 'COULD NOT LOAD NRJ: OFFLINE');
  assert.equal(sxError({ error: 'nothing_to_play' }, it), 'NOTHING TO PLAY THERE');
  assert.equal(sxError({ error: 'player_not_ready' }, it), 'THE PLAYER IS STILL STARTING - TRY AGAIN IN A SECOND');
  assert.equal(sxError({ error: 'weird' }, it), 'COULD NOT PLAY IT: WEIRD');
});

test('the sidebar of every service starts with Favorites and Recent', () => {
  const nodes = take(/^const sxTreeNodes = .*;$/m, 'sxTreeNodes', { sxOn: () => true })();
  same(nodes.map(n => n[0]), ['grp', 'sxfav', 'sxrecent']);
  same(take(/^const sxTreeNodes = .*;$/m, 'sxTreeNodes', { sxOn: () => false })(), []);
  const ytm = fs.readFileSync(path.join(__dirname, '..', 'ytm.js'), 'utf8'), local = fs.readFileSync(path.join(__dirname, '..', 'local.js'), 'utf8');
  for (const [f, src] of [['app.js', APP], ['ytm.js', ytm], ['local.js', local]]) assert.match(src, /const nodes = [^\n]*\n\s*\.\.\.sxTreeNodes\(\),/, f);
});

// (it once hooked #cards, made only when the library first shows cards: the player's start stopped
//  there, with no skin, no sidebar and no service switch)
test('the Favorites menus hook only what the page has from the start', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const ids = new Set([...html.matchAll(/id="([\w-]+)"/g)].map(m => m[1]));
  const setup = /^function setupSxMenus\(\) \{[\s\S]*?\n\}/m.exec(APP)[0];
  const hooked = [...setup.matchAll(/\$\('#([\w-]+)'\)\.addEventListener/g)].map(m => m[1]);
  assert.deepEqual(hooked.filter(id => !ids.has(id)), []);
  assert.match(setup, /document\.addEventListener\('contextmenu'/);
});

// (cards once had no right-click menu at all: a Pandora station's tile couldn't be added to Favorites)
test('a library card\'s right-click: its row\'s menu (a song\'s, or a playlist\'s, album\'s or station\'s)', () => {
  const setup = /^function setupSxMenus\(\) \{[\s\S]*?\n\}/m.exec(APP)[0];
  assert.match(setup, /if \(!\/\^sx\(fav\|recent\)\$\/\.test\(v\.node \|\| ''\)\) \{[\s\S]*?songMenu\(e, \[r\], \{ from: 'lib' \}\)[\s\S]*?containerMenu\(e, r\)/);
  const web = fs.readFileSync(path.join(__dirname, '..', 'ytm.js'), 'utf8');
  assert.match(/^function webContainerMenu\(r\) \{[\s\S]*?\n\}/m.exec(web)[0], /sxFavItem\(sxItemOf\(r\)\)/, 'which has Add to Favorites');
});
