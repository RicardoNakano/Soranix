// tunein-main.js (TuneIn: live stations and podcasts): search, Discover, TuneIn's folders, a
// podcast's episodes, a station's stream, Favorites, and what's on air. TuneIn's answers are
// stand-ins (fetch); the song on air is read from a small station on this computer (ICY metadata),
// or given by a stand-in reader.
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const { register } = require('../tunein-main.js');
const realFetch = globalThis.fetch;

// a TuneIn stand-in: (url) -> answer. An answer is a TuneIn body (an array: { head, body }), an
// object (sent as it is: the nowPlaying feed), an Error (no connection), or { status } / { text }.
function tunein(answer) {
  const asked = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(String(url));
    if (!/(radiotime|tunein)\.com$|\.test$/.test(u.hostname)) return realFetch(url, opts);
    asked.push(u);
    const v = await answer(u);
    if (v instanceof Error) throw v;
    if (v?.status) return { ok: false, status: v.status, json: async () => ({}) };
    if (v?.text !== undefined) return { ok: true, status: 200, text: async () => v.text, json: async () => JSON.parse(v.text) };
    const j = Array.isArray(v) ? { head: { status: '200', title: v.title || '' }, body: v } : v;
    return { ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) };
  };
  return asked;
}
test.afterEach(() => { globalThis.fetch = realFetch; });
// a TuneIn body with a head title (a podcast's "... Listening Options")
const titled = (title, body) => Object.assign(body, { title });

function ti(opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soranix-tunein-'));
  let handler;
  register({ handle: (name, fn) => { if (name === 'tiapi') handler = fn; } }, { getPath: () => dir }, opts);
  return { call: (fn, ...args) => handler(null, fn, args), dir };
}

// TuneIn's outlines
const STATION = { element: 'outline', type: 'audio', text: '88.1 | Jazz FM (Smooth Jazz)', URL: 'http://opml.radiotime.com/Tune.ashx?id=s100', guide_id: 's100', subtext: 'Smooth jazz all day', image: 'http://cdn-profiles.tunein.com/s100/images/logoq.png', item: 'station' };
const STATION2 = { ...STATION, text: 'Rock FM', guide_id: 's200', subtext: 'Rock', image: 'http://example.test/rock.png' };
const EPISODE = { element: 'outline', type: 'audio', text: 'The big story (51m)', guide_id: 't1', topic_duration: '3084', subtext: 'Sunday Dec 13', item: 'topic', image: 'http://cdn-profiles.tunein.com/p1/images/logoq.png' };
const SHOW = { element: 'outline', type: 'link', text: 'The Daily', URL: 'http://opml.radiotime.com/Tune.ashx?c=pbrowse&id=p1', guide_id: 'p1', subtext: 'News', item: 'show', image: 'http://cdn-profiles.tunein.com/p1/images/logoq.png' };
const folderOf = (text, q) => ({ element: 'outline', type: 'link', text, URL: `http://opml.radiotime.com/Browse.ashx?${q}&render=json&formats=mp3,aac,ogg,hls` });

// ---------------------------------------------------------------- asking TuneIn

test('every question is asked as JSON, with the stream kinds Soranix plays', async () => {
  const asked = tunein(() => [STATION]);
  await ti().call('findPage', '  jazz ');
  const u = asked[0];
  assert.equal(u.pathname, '/Search.ashx');
  assert.equal(u.searchParams.get('query'), 'jazz', 'trimmed');
  assert.equal(u.searchParams.get('render'), 'json');
  assert.equal(u.searchParams.get('formats'), 'mp3,aac,ogg,hls', 'else some stations answer "not compatible"');
});

test('TuneIn down, an error, an answer that isn\'t JSON, or a refusal: a message to show', async () => {
  const t = ti();
  tunein(() => new Error('ECONNREFUSED'));
  await assert.rejects(t.call('findPage', 'x'), /Could not reach TuneIn/);
  tunein(() => ({ status: 503 }));
  await assert.rejects(t.call('findPage', 'x'), /TuneIn answered 503/);
  tunein(() => ({ text: 'not json' }));
  await assert.rejects(t.call('findPage', 'x'), /could not read/);
  tunein(() => ({ head: { status: '400', fault: 'Invalid query' }, body: [] }));
  await assert.rejects(t.call('findPage', 'x'), /Invalid query/);
  tunein(() => ({ head: { status: '500' } }));
  await assert.rejects(t.call('findPage', 'x'), /TuneIn answered 500/);
});

test('an unknown call is refused; no arguments are none', async () => {
  const t = ti();
  await assert.rejects(t.call('deleteEverything'), /unknown TuneIn call/);
  let handler;
  register({ handle: (_n, fn) => { handler = fn; } }, { getPath: () => os.tmpdir() });
  assert.equal(await handler(null, 'signedIn', undefined), true);
});

test('no account: always signed in, as TuneIn', async () => {
  const t = ti();
  assert.equal(await t.call('signedIn'), true);
  assert.deepEqual(await t.call('account'), { name: 'TuneIn', handle: 'TuneIn' });
  assert.equal(await t.call('logout'), true);
  assert.deepEqual(await t.call('playlists'), []);
  assert.deepEqual(await t.call('artist', 'm1'), []);
  tunein(() => []);
  assert.equal(await t.call('ping'), true);
});

// ---------------------------------------------------------------- search

test('search: live stations, as songs with no length', async () => {
  tunein(() => [{ element: 'outline', text: 'Stations', children: [STATION, STATION2, EPISODE] }, SHOW]);
  const { items, next } = await ti().call('findPage', 'jazz', 'all');
  assert.equal(next, null);
  assert.deepEqual(items.map(s => s.videoId), ['s100', 's200'], 'stations only: no episodes, no podcasts');
  const [jazz, rock] = items;
  assert.equal(jazz.title, 'Jazz FM (Smooth Jazz)', 'the frequency taken off its name');
  assert.deepEqual(jazz.artists, ['Smooth jazz all day']);
  assert.equal(jazz.album, 'Live radio');
  assert.equal(jazz.dur, 0);
  assert.equal(jazz.live, true);
  assert.equal(jazz.img, 'https://cdn-profiles.tunein.com/s100/images/logoq.png', 'TuneIn\'s pictures over https');
  assert.equal(rock.img, 'http://example.test/rock.png', 'another server\'s picture as it is');
});

test('search: podcasts on the Podcasts tab', async () => {
  tunein(() => [STATION, SHOW]);
  const { items } = await ti().call('findPage', 'daily', 'albums');
  assert.deepEqual(items, [{ type: 'album', id: 'p1', name: 'The Daily', sub: 'Podcast • News', img: SHOW.image.replace('http:', 'https:'), imgLarge: SHOW.image.replace('http:', 'https:') }]);
});

// ---------------------------------------------------------------- Discover and folders

test('Discover: TuneIn\'s lists, the empty or failing ones left out', async () => {
  tunein(u => {
    const c = u.searchParams.get('c'), id = u.searchParams.get('id');
    if (c === 'trending') return [STATION];
    if (c === 'music') return [folderOf('Jazz', 'id=g1')];
    if (c === 'sports') return new Error('down');
    if (id === 'r0') return [folderOf('Europe', 'id=r1')];
    return [];
  });
  const shelves = await ti().call('home');
  assert.deepEqual(shelves.map(s => s.title), ['Trending', 'Music', 'By location']);
  assert.equal(shelves[0].items[0].videoId, 's100');
  assert.deepEqual(shelves[1].items[0], { type: 'playlist', id: 'id=g1', name: 'Jazz', sub: 'TuneIn', img: '' }, 'a folder\'s id: its question, without render or formats');
});

test('a folder: its stations and the folders in it; artists, other links and doubles left out', async () => {
  tunein(() => [
    { element: 'outline', text: 'Local Stations', children: [STATION, STATION] },
    folderOf('More jazz', 'id=g2'),
    folderOf('An artist', 'id=m5'),
    { element: 'outline', type: 'link', text: 'A web page', URL: 'https://tunein.com/about' },
    { element: 'outline', type: 'link', text: 'Broken', URL: 'not a url' },
    { element: 'outline', type: 'text', text: 'No stations here' },
  ]);
  const list = await ti().call('browse', 'id=g1');
  assert.deepEqual(list.map(x => x.videoId || x.id), ['s100', 'id=g2']);
});

test('a folder of folders only (Sports, By location): the first few looked into, so there\'s something to play', async () => {
  const asked = tunein(u => {
    const id = u.searchParams.get('id');
    if (id === 'r0') return Array.from({ length: 8 }, (_, i) => folderOf('Region ' + i, 'id=r' + (i + 1)));
    if (id === 'r1') return [STATION, STATION2];
    if (id === 'r2') return [STATION2];       // (the same station again: once)
    if (id === 'r3') return new Error('down'); // (one that fails: the others still count)
    return [];
  });
  const list = await ti().call('browse', 'id=r0');
  assert.deepEqual(list.filter(x => x.kind === 'track').map(s => s.videoId), ['s100', 's200']);
  assert.equal(list.filter(x => x.type === 'playlist').length, 8, 'the folders stay, to go further in');
  assert.equal(asked.length, 1 + 6, 'six looked into, not all');
  assert.deepEqual((await ti().call('playlist', 'id=r0')).map(s => s.videoId), ['s100', 's200'], 'opened as a list: its stations only');
});

test('an empty folder is empty', async () => {
  tunein(() => []);
  assert.deepEqual(await ti().call('browse', ''), []);
});

// ---------------------------------------------------------------- podcasts

test('a podcast: its episodes, with their length, the show as artist and album', async () => {
  const asked = tunein(() => titled('The Daily Listening Options', [
    EPISODE,
    { ...EPISODE, guide_id: 't2', text: 'A long one (1h, 5m)', topic_duration: '3900' },
    { ...EPISODE, guide_id: 't3', text: 'No length', topic_duration: '' },
  ]));
  const eps = await ti().call('album', 'p1');
  assert.equal(asked[0].searchParams.get('c'), 'pbrowse');
  assert.deepEqual(eps.map(e => [e.title, e.artists, e.album, e.dur, e.live]), [
    ['The big story', ['The Daily'], 'The Daily', 3084000, false],
    ['A long one', ['The Daily'], 'The Daily', 3900000, false],
    ['No length', ['The Daily'], 'The Daily', 0, false],
  ]);
});

test('a podcast with nothing to play here: a message', async () => {
  tunein(() => titled('Gone Listening Options', [SHOW]));
  await assert.rejects(ti().call('album', 'p9'), /no episodes/);
});

// ---------------------------------------------------------------- a station's stream

const tune = (...streams) => u => (u.pathname === '/Tune.ashx' ? streams.map(s => ({ element: 'audio', ...s })) : u.pathname === '/Search.ashx' ? [STATION] : []);

test('stream: the most reliable, then https, then the best sound', async () => {
  tunein(tune(
    { url: 'http://a.test/64', reliability: 99, bitrate: 64, media_type: 'mp3' },
    { url: 'http://a.test/128', reliability: 99, bitrate: 128, media_type: 'mp3' },
    { url: 'https://a.test/96', reliability: 99, bitrate: 96, media_type: 'aac' },
    { url: 'https://a.test/320', reliability: 50, bitrate: 320, media_type: 'mp3' },
  ));
  const t = ti();
  await t.call('findPage', 'jazz');
  const s = await t.call('stream', 's100');
  assert.equal(s.url, 'https://a.test/96');
  assert.equal(s.hls, false);
  assert.equal(s.kbps, 96);
  assert.equal(s.mime, 'aac');
  assert.equal(s.track.title, 'Jazz FM (Smooth Jazz)', 'the station as it was found');
});

test('stream: "not compatible" links are no stream; none left is a message', async () => {
  tunein(tune({ url: 'http://cdn.test/notcompatible.enUS.mp3' }, { element: 'outline', url: 'http://a.test/x' }));
  await assert.rejects(ti().call('stream', 's100'), /no stream of this station/);
});

test('stream: only TuneIn\'s station and episode ids', async () => {
  for (const id of ['', 'p1', 'http://evil.test/', 's1/../x', null]) await assert.rejects(ti().call('stream', id), /not a TuneIn station/);
});

test('stream: HLS by its kind or its .m3u8 link', async () => {
  tunein(tune({ url: 'https://a.test/master', media_type: 'hls' }));
  assert.equal((await ti().call('stream', 's100')).hls, true);
  tunein(tune({ url: 'https://a.test/live.m3u8?x=1', media_type: 'aac' }));
  assert.equal((await ti().call('stream', 's100')).hls, true);
});

test('stream: a .pls or .m3u playlist: the first stream in it; one that can\'t be read: as it is', async () => {
  tunein(u => (u.hostname === 'pls.test' ? { text: '[playlist]\nFile1=http://stream.test/live.mp3\nTitle1=Jazz\n' } : tune({ url: 'http://pls.test/jazz.pls', media_type: 'mp3' })(u)));
  assert.equal((await ti().call('stream', 's100')).url, 'http://stream.test/live.mp3');
  tunein(u => (u.hostname === 'pls.test' ? new Error('down') : tune({ url: 'http://pls.test/jazz.m3u?x', media_type: 'mp3' })(u)));
  assert.equal((await ti().call('stream', 's100')).url, 'http://pls.test/jazz.m3u?x');
  tunein(u => (u.hostname === 'pls.test' ? { text: 'nothing in here' } : tune({ url: 'http://pls.test/jazz.pls' })(u)));
  assert.equal((await ti().call('stream', 's100')).url, 'http://pls.test/jazz.pls');
});

test('stream: a station not seen yet (a saved playlist, after a restart): its name asked from TuneIn', async () => {
  tunein(u => (u.pathname === '/Describe.ashx'
    ? [{ element: 'station', guide_id: 's300', name: '101.1 | Classic FM', logo: 'http://cdn-profiles.tunein.com/s300/l.png' }]
    : tune({ url: 'https://a.test/x' })(u)));
  const { track } = await ti().call('stream', 's300');
  assert.equal(track.title, 'Classic FM');
  assert.equal(track.img, 'https://cdn-profiles.tunein.com/s300/l.png');
  assert.equal(track.live, true);
});

test('stream: an episode not seen yet: its title, show and length asked from TuneIn', async () => {
  tunein(u => (u.pathname === '/Describe.ashx'
    ? [{ element: 'topic', guide_id: 't9', title: ' The big story ', show_title: 'The Daily', duration: '3084', logo: 'https://x.test/l.png' }]
    : tune({ url: 'https://a.test/ep.mp3' })(u)));
  const { track } = await ti().call('stream', 't9');
  assert.deepEqual([track.title, track.artists, track.album, track.dur, track.live], ['The big story', ['The Daily'], 'The Daily', 3084000, false]);
});

test('stream: TuneIn can\'t say what it is: its id as its name', async () => {
  tunein(u => (u.pathname === '/Describe.ashx' ? new Error('down') : tune({ url: 'https://a.test/x' })(u)));
  assert.equal((await ti().call('stream', 's400')).track.title, 's400');
});

// ---------------------------------------------------------------- what's on air

// a station played (Search, then its stream), with a stand-in for the stream's title and the feed
async function onAir({ title = '', hls = false, feed = null } = {}) {
  const read = [];
  const t = ti({ icyTitle: async url => { read.push(url); if (title instanceof Error) throw title; return title; } });
  tunein(u => {
    if (u.hostname === 'feed.tunein.com') return feed instanceof Error ? feed : feed || { status: 404 };
    return tune({ url: hls ? 'https://a.test/live.m3u8' : 'https://a.test/live.mp3', media_type: hls ? 'hls' : 'mp3' })(u);
  });
  await t.call('findPage', 'jazz');
  await t.call('stream', 's100');
  return { t, read };
}

test('nowPlaying: the song read from the station\'s stream', async () => {
  const { t, read } = await onAir({ title: 'Nina Simone - Feeling Good' });
  assert.deepEqual(await t.call('nowPlaying', 's100'), { kind: 'song', artist: 'Nina Simone', title: 'Feeling Good' });
  assert.deepEqual(read, ['https://a.test/live.mp3']);
});

test('nowPlaying: asked at most every 15 seconds', async () => {
  const { t, read } = await onAir({ title: 'Nina Simone - Feeling Good' });
  await t.call('nowPlaying', 's100');
  await t.call('nowPlaying', 's100');
  assert.equal(read.length, 1);
});

test('nowPlaying: only the station\'s name in its stream: TuneIn\'s show on air instead', async () => {
  const { t } = await onAir({ title: 'Jazz FM', feed: { Secondary: { Title: 'Late Night Jazz', Image: 'http://cdn-profiles.tunein.com/p5/l.png' } } });
  assert.deepEqual(await t.call('nowPlaying', 's100'), { kind: 'show', artist: '', title: 'Late Night Jazz', img: 'https://cdn-profiles.tunein.com/p5/l.png' });
});

test('nowPlaying: an HLS station: its stream isn\'t read (no titles in it), the show on air is asked', async () => {
  const { t, read } = await onAir({ hls: true, feed: { Secondary: { Title: 'Morning Show' } } });
  assert.equal((await t.call('nowPlaying', 's100')).title, 'Morning Show');
  assert.equal(read.length, 0);
});

test('nowPlaying: no title, no show, TuneIn\'s feed down, or the stream unreadable: nothing', async () => {
  for (const o of [{}, { feed: { Secondary: {} } }, { feed: new Error('down') }, { title: new Error('reset') }]) {
    const { t } = await onAir(o);
    assert.equal(await t.call('nowPlaying', 's100'), null, JSON.stringify(o));
  }
});

test('nowPlaying: an episode or a station never played: no song read', async () => {
  const read = [];
  const t = ti({ icyTitle: async url => { read.push(url); return 'X - Y'; } });
  tunein(() => ({ status: 404 }));
  assert.equal(await t.call('nowPlaying', 't1'), null);
  assert.equal(await t.call('nowPlaying', ''), null);
  assert.equal(await t.call('nowPlaying', 's999'), null);
  assert.equal(read.length, 0);
});

// a station on this computer that sends its song every `every` bytes (ICY metadata)
function icyStation(title, every = 512) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.headers);
    res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'icy-metaint': String(every) });
    const meta = Buffer.from(`StreamTitle='${title}';`), blocks = Math.ceil(meta.length / 16), block = Buffer.alloc(1 + blocks * 16);
    block[0] = blocks; meta.copy(block, 1);
    let n = 0;
    const send = () => { if (res.destroyed || n++ > 20) return res.end(); res.write(Buffer.alloc(every, 0x55)); res.write(block); setTimeout(send, 5); };
    send();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${server.address().port}/live`, asked, close: () => { server.closeAllConnections?.(); server.close(); } })));
}

test('nowPlaying: read from a real stream, the way Radio\'s stations are (as Soranix)', async () => {
  const s = await icyStation('Miles Davis - So What');
  try {
    const t = ti();
    tunein(tune({ url: s.url, media_type: 'mp3' }));
    await t.call('findPage', 'jazz');
    await t.call('stream', 's100');
    assert.deepEqual(await t.call('nowPlaying', 's100'), { kind: 'song', artist: 'Miles Davis', title: 'So What' });
    assert.equal(s.asked[0]['icy-metadata'], '1');
    assert.match(s.asked[0]['user-agent'], /^Soranix\//);
  } finally { s.close(); }
});

// ---------------------------------------------------------------- Favorites

test('Favorites: newest first, once each, kept on this computer', async () => {
  tunein(() => [STATION, STATION2]);
  const t = ti();
  await t.call('findPage', 'x');
  assert.deepEqual(await t.call('liked'), []);
  await t.call('like', ['s100']);
  await t.call('like', ['s200', 's100']);
  assert.deepEqual((await t.call('liked')).map(s => s.videoId), ['s200', 's100']);
  // (a new start: read from the file)
  let handler;
  register({ handle: (_n, fn) => { handler = fn; } }, { getPath: () => t.dir });
  const again = await handler(null, 'liked', []);
  assert.deepEqual(again.map(s => [s.videoId, s.title]), [['s200', 'Rock FM'], ['s100', 'Jazz FM (Smooth Jazz)']]);
});

test('Favorites: a station not seen this time: its name asked from TuneIn', async () => {
  tunein(() => [{ element: 'station', guide_id: 's500', name: 'Radio Paradise', logo: 'https://x.test/rp.png' }]);
  const t = ti();
  await t.call('like', ['s500']);
  const [rp] = await t.call('liked');
  assert.deepEqual([rp.videoId, rp.title, rp.img, rp.live], ['s500', 'Radio Paradise', 'https://x.test/rp.png', true]);
});

test('Favorites: taken out again; nothing given: nothing changes', async () => {
  tunein(() => [STATION, STATION2]);
  const t = ti();
  await t.call('findPage', 'x');
  await t.call('like', ['s100', 's200']);
  await t.call('unlike', ['s100']);
  assert.deepEqual((await t.call('liked')).map(s => s.videoId), ['s200']);
  await t.call('like');
  await t.call('unlike');
  assert.deepEqual((await t.call('liked')).map(s => s.videoId), ['s200']);
});

test('Favorites: a damaged file is no favorites, not an error', async () => {
  const t = ti();
  fs.writeFileSync(path.join(t.dir, 'tunein.json'), '{not json');
  assert.deepEqual(await t.call('liked'), []);
  const u = ti();
  fs.writeFileSync(path.join(u.dir, 'tunein.json'), '{"favorites": "nope"}');
  assert.deepEqual(await u.call('liked'), []);
});

// ---------------------------------------------------------------- the equalizer's sound

test('stream: main.js is told before a station plays (so the equalizer gets its sound), not for an id refused', async () => {
  let told = 0;
  const t = ti({ onStream: () => { told++; } });
  tunein(tune({ url: 'https://a.test/x' }));
  await t.call('stream', 's100');
  assert.equal(told, 1);
  await assert.rejects(t.call('stream', 'nope'));
  tunein(tune({ url: 'http://cdn.test/notcompatible.mp3' }));
  await assert.rejects(t.call('stream', 's100'));
  assert.equal(told, 1, 'nothing to play: not told');
});
