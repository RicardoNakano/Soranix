// The YouTube Music window's requests (ytm-bridge.js): which Google account and which of its
// channels they speak for. The bridge only runs inside music.youtube.com, so these pieces are
// taken from the file and run on their own.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'ytm-bridge.js'), 'utf8');
function take(re, name) {
  const m = re.exec(src);
  assert.ok(m, `${name} in ytm-bridge.js`);
  return new Function(`${m[0]}\nreturn ${name};`)();
}
const apiHeaders = take(/^  const apiHeaders = [\s\S]*?\n  \};/m, 'apiHeaders');
const apiContext = take(/^  const apiContext = [\s\S]*?\n  \};/m, 'apiContext');

// the page's own settings (window.ytcfg), as YouTube Music fills them in
const ytcfg = vals => ({ get: k => vals[k] });
const CTX = { client: { clientName: 'WEB_REMIX', clientVersion: '1.2' }, user: { lockedSafetyMode: false } };
const ORIGIN = 'https://music.youtube.com';

test('one account, its own channel: the first account, no channel picked', () => {
  const h = apiHeaders(ytcfg({ SESSION_INDEX: 0 }), ORIGIN);
  assert.equal(h['x-goog-authuser'], '0');
  assert.equal(h['x-origin'], ORIGIN);
  assert.equal(h['content-type'], 'application/json');
  assert.ok(!('x-goog-pageid' in h));
});

test('a second channel of the account (issue #86): the requests speak for that channel', () => {
  const h = apiHeaders(ytcfg({ SESSION_INDEX: 0, DELEGATED_SESSION_ID: '1122334455' }), ORIGIN);
  assert.equal(h['x-goog-pageid'], '1122334455');
  const c = apiContext(ytcfg({ INNERTUBE_CONTEXT: CTX, DELEGATED_SESSION_ID: '1122334455' }));
  assert.equal(c.user.onBehalfOfUser, '1122334455');
  assert.equal(c.user.lockedSafetyMode, false, 'the rest of the page\'s context is kept');
  assert.equal(c.client.clientName, 'WEB_REMIX');
  assert.ok(!('onBehalfOfUser' in CTX.user), 'the page\'s own settings are not changed');
});

test('the second Google account signed in: its number, not the first one\'s', () => {
  assert.equal(apiHeaders(ytcfg({ SESSION_INDEX: 1 }), ORIGIN)['x-goog-authuser'], '1');
  assert.equal(apiHeaders(ytcfg({ SESSION_INDEX: '2' }), ORIGIN)['x-goog-authuser'], '2');
});

test('signed out or not known yet: the first account', () => {
  assert.equal(apiHeaders(ytcfg({}), ORIGIN)['x-goog-authuser'], '0');
  const c = apiContext(ytcfg({ INNERTUBE_CONTEXT: CTX }));
  assert.deepEqual(c, CTX, 'no channel: the page\'s context as it is');
});

test('a context without a user part still gets the channel', () => {
  const c = apiContext(ytcfg({ INNERTUBE_CONTEXT: { client: { clientName: 'WEB_REMIX' } }, DELEGATED_SESSION_ID: '99' }));
  assert.equal(c.user.onBehalfOfUser, '99');
});
