// link-watch.js (Settings > Links): which copied texts are passed on. The clipboard is a stand-in.
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { linkWatcher } = require('../link-watch.js');

const wait = ms => new Promise(r => setTimeout(r, ms));
function setup(first = '') {
  const c = { text: first, reads: 0, open: 0, most: 0, gate: null, async readText() { c.reads++; c.most = Math.max(c.most, ++c.open); if (c.gate) await c.gate; c.open--; if (c.text instanceof Error) throw c.text; return c.text; } };
  const got = [], watch = linkWatcher(c, 5);
  return { c, got, watch, copy: async t => { c.text = t; await wait(40); } };
}

test('music links copied later are passed on, once each; other texts are not', async () => {
  const { got, watch, copy } = setup('https://open.spotify.com/track/before');
  assert.equal(watch(true, t => got.push(t)), true);
  await wait(40);
  await copy('hello'); await copy('https://example.com/a');
  await copy(' https://open.spotify.com/track/1 '); await copy('spotify:track:2');
  await copy('listen: https://youtu.be/3'); await copy('https://music.youtube.com/watch?v=4'); await copy('https://soundcloud.com/a/b');
  await copy('https://soundcloud.com/a/' + 'b'.repeat(600));
  watch(false);
  assert.deepEqual(got, ['https://open.spotify.com/track/1', 'spotify:track:2', 'listen: https://youtu.be/3', 'https://music.youtube.com/watch?v=4', 'https://soundcloud.com/a/b']);
});

test('an app that keeps the clipboard for a while: the link from before is not asked about again', async () => {
  const { got, watch, copy } = setup('');
  watch(true, t => got.push(t)); await wait(40);
  await copy('spotify:track:1'); await copy(''); await copy(new Error('busy')); await copy('spotify:track:1');
  watch(false);
  assert.deepEqual(got, ['spotify:track:1']);
});

test('a hung app: one read waits, no more are started; turned off meanwhile, nothing is passed on', async () => {
  const { c, got, watch } = setup('');
  watch(true, t => got.push(t)); await wait(40);
  let free; c.gate = new Promise(r => { free = r; });
  await wait(20); const reads = c.reads; await wait(60);
  assert.equal(c.reads, reads); assert.equal(c.most, 1);
  watch(false); c.text = 'spotify:track:9'; free(); await wait(30);
  assert.deepEqual(got, []); assert.equal(c.reads, reads);
});
