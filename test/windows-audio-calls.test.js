// windows-audio.js with a pretend Windows (koffi is a stand-in), so its calls are tested on any
// system: which programs are touched, what they're set to, and that everything asked for is given back.
//   npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { EventEmitter } = require('node:events');

const FILE = require.resolve('../windows-audio.js');
// windows-audio.js, with koffi and worker_threads replaced while it runs
function load(t, koffi, threads) {
  const real = Module._load;
  Module._load = (id, ...rest) => (id === 'koffi' ? koffi : id === 'worker_threads' ? threads : real(id, ...rest));
  delete require.cache[FILE];
  t.after(() => { Module._load = real; delete require.cache[FILE]; });
  return require(FILE);
}
const base = { pointer: x => x, proto: () => 'proto', out: x => x, struct: () => ({}) };

// ---------------------------------------------------------------- the sound service
const ME = 'C:\\Soranix\\Soranix.exe';
function soundService() {
  const w = { apps: [], open: 0, opened: 0, handles: 0, device: true, fail: false, sets: 0 };
  // a Windows object: its table of functions, counted until it's released
  const object = table => { w.open++; w.opened++; const o = { table: { ...table, 2: () => { assert.ok(!o.gone, 'released twice'); o.gone = true; w.open--; return 0; } } }; return o; };
  const give = (out, x) => { out[0] = x; return 0; };
  const control = app => object({ 14: out => give(out, app.pid) });
  const meter = app => object({ 3: out => give(out, app.peak) });
  const channels = app => object({ 3: out => give(out, app.vol.length), 4: (i, v) => { app.vol[i] = v; w.sets++; return 0; }, 5: (i, out) => give(out, app.vol[i]) });
  const session = app => object({ 0: (iid, out) => give(out, { 0xbf: control, 0xC0: meter, 0x1C: channels }[[iid[3]][0]](app)) });
  const list = () => object({ 3: out => give(out, w.apps.length), 4: (i, out) => give(out, session(w.apps[i])) });
  const manager = () => object({ 5: out => give(out, list()) });
  const device = () => object({ 3: (_iid, _ctx, _p, out) => give(out, manager()) });
  const enumerator = () => object({ 4: (_flow, _role, out) => (w.device ? give(out, device()) : -1) });
  const dll = {
    CoInitializeEx: () => 0,
    CoCreateInstance: (_c, _o, _x, _i, out) => { if (w.fail) throw new Error('no sound service'); return give(out, enumerator()); },
    OpenProcess: (_a, _b, pid) => { w.handles++; return { pid }; }, CloseHandle: () => { w.handles--; return 1; },
    QueryFullProcessImageNameW: (h, _f, buf, len) => { len[0] = buf.write(w.apps.find(a => a.pid === h.pid).exe, 'utf16le') / 2; return 1; },
  };
  w.koffi = { ...base, load: () => ({ func: def => dll[def.match(/(\w+)\(/)[1]] }),
    decode: (x, at) => (typeof at === 'number' ? x[at / 8] : x.table),
    call: (fn, _type, obj, ...args) => { assert.ok(!obj.gone, 'used after it was given back'); return fn(...args); } };
  return w;
}
function soundThread(t, apps) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1e6 });
  const w = soundService(); w.apps = apps;
  const port = new EventEmitter();
  load(t, w.koffi, { isMainThread: false, workerData: { soranixSound: true, me: ME }, parentPort: port, Worker: class {} });
  w.say = m => port.emit('message', m);
  w.pass = ms => { for (let i = 0; i < ms; i += 50) t.mock.timers.tick(50); };
  return w;
}
const close = (a, b) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 0.002, `${a} instead of ${b}`));
const me = () => ({ pid: 1, exe: 'c:\\soranix\\SORANIX.EXE', vol: [1, 1], peak: 0.5 });
const other = () => ({ pid: 2, exe: 'C:\\Other\\Soranix.exe', vol: [1, 1], peak: 0.5 });
const discord = peak => ({ pid: 3, exe: 'C:\\Discord\\Discord.exe', vol: [1, 1], peak });

test('balance: only Soranix\'s own sound, also when it starts playing later; nothing is kept open', t => {
  const mine = me(), copy = other(), mono = { ...me(), pid: 4, vol: [1] }, w = soundThread(t, [copy, mono]);
  w.say({ pan: -40 }); w.pass(100);
  w.apps.push(mine); w.pass(1100);
  close(mine.vol, [1, 0.6]); close(copy.vol, [1, 1]); close(mono.vol, [1]);
  const sets = w.sets; w.pass(3000); assert.equal(w.sets, sets, 'set again although nothing changed');
  w.say({ pan: 0 }); close(mine.vol, [1, 1]);
  assert.ok(w.opened > 20); assert.equal(w.open, 0); assert.equal(w.handles, 0);
});
test('ducking: down while a voice app talks, back a moment after; the voice app itself isn\'t touched', t => {
  const mine = me(), chat = discord(0), w = soundThread(t, [mine, chat]);
  w.say({ duck: 80 }); w.pass(1000); close(mine.vol, [1, 1]);
  chat.peak = 0.3; w.pass(700); close(mine.vol, [0.2, 0.2]);
  chat.peak = 0.01; w.pass(500); close(mine.vol, [0.2, 0.2]);   // (between two words)
  w.pass(3000); close(mine.vol, [1, 1]); close(chat.vol, [1, 1]);
  w.say({ pan: 50 }); chat.peak = 0.3; w.pass(700); close(mine.vol, [0.1, 0.2]);
  w.say({ duck: 0 }); w.pass(3000); close(mine.vol, [0.5, 1]);  // (turned off while someone talks)
  assert.equal(w.open, 0);
});
test('no sound device, or the sound service fails: said once, and it works again afterwards', t => {
  const mine = me(), w = soundThread(t, [mine]), said = []; t.mock.method(console, 'warn', (...a) => said.push(a.join(' ')));
  w.device = false; w.say({ pan: 100 }); w.pass(2000); assert.equal(w.open, 0); assert.deepEqual(said, []);
  w.device = true; w.fail = true; w.pass(3000); assert.deepEqual(said, ['[sound] no sound service']);
  w.fail = false; w.pass(1100); close(mine.vol, [0, 1]);
});

// ---------------------------------------------------------------- for main.js
test('main.js\'s side: passes the settings on; without the thread nothing breaks', t => {
  const made = [], said = []; let broken = false; t.mock.method(console, 'warn', (...a) => said.push(a.join(' ')));
  class Worker extends EventEmitter {
    constructor(file, o) { super(); if (broken) throw new Error('no threads'); this.file = file; this.o = o; this.sent = []; made.push(this); }
    postMessage(m) { this.sent.push(m); } unref() {} terminate() { this.ended = true; }
  }
  const m = load(t, {}, { isMainThread: true, workerData: null, parentPort: null, Worker });
  m.balance(5); m.start(); m.balance(-40); m.setDuck(80);
  assert.equal(made[0].file, FILE); assert.equal(made[0].o.workerData.me, process.execPath); assert.deepEqual(made[0].sent, [{ pan: -40 }, { duck: 80 }]);
  m.stop(); assert.equal(made[0].ended, true); m.setDuck(50); m.stop();
  m.start(); made[1].emit('error', new Error('koffi is missing')); m.balance(1); assert.deepEqual(made[1].sent, []);
  broken = true; m.start(); assert.deepEqual(said, ['[sound] koffi is missing', '[sound] no threads']);
});

// ---------------------------------------------------------------- window previews
test('previews: Alt and the Windows keys only, the taskbar (hidden too), the switchers', t => {
  const s = { key: 0, mouse: { x: 900, y: 500 }, under: 'Chrome_WidgetWin_1', bar: { left: 0, top: 1078, right: 1920, bottom: 1118 }, asked: new Set(), cursor: 1 };
  const dll = {
    GetAsyncKeyState: k => { s.asked.add(k); return k === s.key ? -32768 : 0; },
    GetCursorPos: p => { Object.assign(p, s.mouse); return s.cursor; },
    WindowFromPoint: () => (s.under ? { cls: 'child' } : null), GetAncestor: () => ({ cls: s.under }),
    GetClassNameW: (h, buf) => buf.write(h.cls, 'utf16le') / 2,
    FindWindowExW: (_p, after, cls) => (cls === 'Shell_TrayWnd' && !after ? { cls } : null),
    GetWindowRect: (_h, r) => { Object.assign(r, s.bar); return 1; }, MonitorFromWindow: () => ({}),
    GetMonitorInfoW: (_m, mi) => { assert.equal(mi.size, 40); mi.all = { left: 0, top: 0, right: 1920, bottom: 1080 }; return 1; },
  };
  const koffi = { ...base, load: () => ({ func: (def, name) => dll[name || def.match(/(\w+)\(/)[1]] }) };
  const showing = load(t, koffi, { isMainThread: true }).previewWatcher();
  assert.equal(showing(), false);
  for (const k of [0x12, 0x5B, 0x5C]) { s.key = k; assert.equal(showing(), true); }
  s.key = 0x41; assert.equal(showing(), false); assert.deepEqual([...s.asked].sort(), [0x12, 0x5B, 0x5C]);
  s.mouse = { x: 900, y: 1060 }; assert.equal(showing(), true);
  s.mouse = { x: 900, y: 500 }; s.under = 'XamlExplorerHostIslandWindow'; assert.equal(showing(), true);
  s.under = ''; assert.equal(showing(), false);
  s.cursor = 0; assert.equal(showing(), false);
});
