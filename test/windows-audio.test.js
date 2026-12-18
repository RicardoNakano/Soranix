// windows-audio.js: its rules (the calls to Windows themselves need a real sound device).
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { isVoice, channels, nextGain, inBand } = require('../windows-audio.js');

test('voice apps are known by their program, whatever the folder or capitals', () => {
  for (const x of ['C:\\Users\\a\\Discord\\Discord.exe', 'C:\\x\\ms-teams.EXE', 'D:\\ts3client_win64.exe']) assert.equal(isVoice(x), true, x);
  for (const x of ['', null, 'C:\\Discord\\chrome.exe', 'C:\\Soranix\\Soranix.exe']) assert.equal(isVoice(x), false, String(x));
});
test('balance and ducking: left and right volume', () => {
  assert.deepEqual(channels(0, 1), [1, 1]);
  assert.deepEqual(channels(100, 1), [0, 1]);
  assert.deepEqual(channels(-40, 1), [1, 0.6]);
  assert.deepEqual(channels(-50, 0.5), [0.5, 0.25]);
});
test('ducking goes down quickly and comes back gently, and stops at its target', () => {
  let g = 1, n = 0; while (g !== 0.2 && n < 100) { g = nextGain(g, 0.2); n++; } assert.equal(n, 7);
  n = 0; while (g !== 1 && n < 100) { g = nextGain(g, 1); n++; } assert.ok(n > 20 && n < 30, String(n));
  assert.equal(nextGain(1, 1), 1);
});
test('the taskbar band: shown or hidden, at the bottom, top and side', () => {
  const m = { left: 0, top: 0, right: 1920, bottom: 1080 };
  const bottom = { left: 0, top: 1040, right: 1920, bottom: 1080 }, hidden = { left: 0, top: 1078, right: 1920, bottom: 1118 };
  for (const r of [bottom, hidden]) { assert.equal(inBand({ x: 900, y: 1060 }, r, m), true); assert.equal(inBand({ x: 900, y: 1000 }, r, m), false); }
  assert.equal(inBand({ x: 5, y: 10 }, { left: 0, top: 0, right: 1920, bottom: 40 }, m), true);
  const right = { left: 1860, top: 0, right: 1920, bottom: 1080 };
  assert.equal(inBand({ x: 1900, y: 500 }, right, m), true); assert.equal(inBand({ x: 1800, y: 500 }, right, m), false);
});
