// Windows: what Soranix asks Windows itself for (main.js loads this only there; Mac and Linux: mac-linux.js).
// - Balance: the left / right volume of Soranix's own sound, the same thing the volume mixer controls.
// - Settings > Lower music while someone talks: is a voice chat app (Discord, TeamSpeak...) making sound?
// - Is a window preview showing (Alt-Tab, Win+Tab, the taskbar)? Then Soranix's picture is kept live.
// Windows is called through koffi (koffi.dev, MIT). The sound part runs in a thread of its own, so
// waiting for Windows' sound service never holds up Soranix.
const path = require('path');
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');

// ---------------------------------------------------------------- the rules (test/windows-audio.test.js)
// voice chat apps whose sound means "someone is talking"
const VOICE = new Set(['discord', 'discordptb', 'discordcanary', 'vesktop', 'ts3client_win64', 'ts3client_win32', 'teamspeak',
  'mumble', 'ms-teams', 'teams', 'zoom', 'guilded', 'element', 'slack', 'skype']);
const isVoice = exe => VOICE.has(path.win32.basename(String(exe || ''), '.exe').toLowerCase().replace(/\.exe$/, ''));
// left and right volume for a balance (-100..100) and a ducking factor (1: normal)
const channels = (pan, gain) => [(pan > 0 ? 1 - pan / 100 : 1) * gain, (pan < 0 ? 1 + pan / 100 : 1) * gain];
// every 50 ms: down quickly, back up gently
const nextGain = (gain, target) => (gain > target ? Math.max(target, gain - 0.12) : Math.min(target, gain + 0.03));

// ---------------------------------------------------------------- the sound sessions (in the thread)
function openSessions(me) {
  const koffi = require('koffi');
  const ole = koffi.load('ole32.dll'), kernel = koffi.load('kernel32.dll');
  const CoInitializeEx = ole.func('int __stdcall CoInitializeEx(void *, uint32_t)');
  const CoCreateInstance = ole.func('int __stdcall CoCreateInstance(void *, void *, uint32_t, void *, _Out_ void **)');
  const OpenProcess = kernel.func('void * __stdcall OpenProcess(uint32_t, int, uint32_t)');
  const CloseHandle = kernel.func('int __stdcall CloseHandle(void *)');
  const ImageName = kernel.func('int __stdcall QueryFullProcessImageNameW(void *, uint32_t, void *, _Inout_ uint32_t *)');
  // Windows' sound interfaces: the function at a place in the object's table
  const P = koffi.pointer('void *');
  const proto = (...args) => koffi.proto('__stdcall', null, 'int', ['void *', ...args]);
  const F = {
    query: proto('void *', koffi.out(P)), release: proto(), outObj: proto(koffi.out(P)),
    endpoint: proto('int', 'int', koffi.out(P)), activate: proto('void *', 'uint32_t', 'void *', koffi.out(P)),
    outInt: proto(koffi.out(koffi.pointer('int'))), at: proto('int', koffi.out(P)), outU32: proto(koffi.out(koffi.pointer('uint32_t'))),
    outFloat: proto(koffi.out(koffi.pointer('float'))), setCh: proto('uint32_t', 'float', 'void *'), getCh: proto('uint32_t', koffi.out(koffi.pointer('float'))),
  };
  const call = (obj, slot, type, ...args) => koffi.call(koffi.decode(koffi.decode(obj, 'void *'), slot * 8, 'void *'), type, obj, ...args);
  const free = obj => { if (obj) call(obj, 2, F.release); };
  const get = (obj, slot, type, ...args) => { const o = [null]; return call(obj, slot, type, ...args, o) === 0 ? o[0] : null; };
  const guid = s => { const h = s.replace(/-/g, ''), b = Buffer.from(h, 'hex'); b.subarray(0, 4).reverse(); b.subarray(4, 6).reverse(); b.subarray(6, 8).reverse(); return b; };
  const CLS = guid('BCDE0395-E52F-467C-8E3D-C4579291692E'), ENUMERATOR = guid('A95664D2-9614-4F35-A746-DE8DB63617E6'), MANAGER = guid('77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F');
  const CONTROL = guid('bfb7ff88-7239-4fc9-8fa2-07c950be9c6d'), CHANNELS = guid('1C158861-B533-4B30-B1CF-E853E51C59B8'), METER = guid('C02216F6-8C67-4B5B-9D00-D008E73E0064'), NONE = Buffer.alloc(16);
  CoInitializeEx(null, 0);

  const names = new Map();
  const exeOf = pid => {
    if (names.has(pid)) return names.get(pid);
    let n = ''; const h = pid ? OpenProcess(0x1000, 0, pid) : null;
    if (h) { const b = Buffer.alloc(2048), len = [1024]; if (ImageName(h, 0, b, len)) n = b.toString('utf16le', 0, len[0] * 2); CloseHandle(h); }
    if (names.size > 500) names.clear();
    names.set(pid, n); return n;
  };
  const mine = me.toLowerCase();

  // One pass over the apps making sound: is a voice app talking? `volume` ([left, right] or null)
  // is given to Soranix's own sound.
  return function pass(volume, listen) {
    const held = []; const keep = o => { if (o) held.push(o); return o; };
    let voice = false;
    try {
      const o = [null]; if (CoCreateInstance(CLS, null, 23, ENUMERATOR, o) !== 0) return false;
      const en = keep(o[0]), dev = keep(get(en, 4, F.endpoint, 0, 1));
      const mgr = dev && keep(get(dev, 3, F.activate, MANAGER, 23, null)), list = mgr && keep(get(mgr, 5, F.outObj));
      const n = list ? get(list, 3, F.outInt) || 0 : 0;
      for (let i = 0; i < n; i++) {
        const s = keep(get(list, 4, F.at, i)); if (!s) continue;
        const ctl = keep(get(s, 0, F.query, CONTROL)); if (!ctl) continue;
        const exe = exeOf(get(ctl, 14, F.outU32) || 0);
        if (listen && isVoice(exe)) {
          const m = keep(get(s, 0, F.query, METER));
          if (m && get(m, 3, F.outFloat) > 0.02) voice = true;
        } else if (volume && exe.toLowerCase() === mine) {
          const ch = keep(get(s, 0, F.query, CHANNELS));
          if (!ch || (get(ch, 3, F.outU32) || 0) < 2) continue;
          for (const k of [0, 1]) if (Math.abs(get(ch, 5, F.getCh, k) - volume[k]) > 0.001) call(ch, 4, F.setCh, k, volume[k], NONE);
        }
      }
    } finally { for (const x of held.reverse()) free(x); }
    return voice;
  };
}

function soundThread() {
  const pass = openSessions(workerData.me);
  let pan = 0, duck = 0, gain = 1, voiceAt = 0, scanAt = 0, setAt = 0, timer = 0, told = false;
  const tick = () => {
    const now = Date.now();
    try {
      if (duck && now - scanAt >= 100) { scanAt = now; if (pass(null, true)) voiceAt = now; }
      // kept down for a moment after the last word, so the music doesn't pump up and down between words
      const g = nextGain(gain, duck && now - voiceAt < 800 ? 1 - duck / 100 : 1);
      // (again every second: Windows makes Soranix's sound session only once something plays)
      if (g !== gain || now - setAt >= 1000) { gain = g; setAt = now; pass(channels(pan, gain), false); }
    } catch (e) { if (!told) { told = true; console.warn('[sound]', e.message); } }
    timer = setTimeout(tick, duck || gain < 1 ? 50 : 1000);
  };
  parentPort.on('message', m => {
    if ('pan' in m) pan = m.pan;
    if ('duck' in m) duck = m.duck;
    setAt = 0; clearTimeout(timer); tick();
  });
  tick();
}

// ---------------------------------------------------------------- window previews (in main.js's timer)
// Only whether Alt or a Windows key is held down right now (no other key is ever read), and
// whether the mouse is over the taskbar, a preview or the Alt-Tab / Task View switchers.
const PREVIEWS = new Set(['Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'TaskListThumbnailWnd', 'XamlExplorerHostIslandWindow', 'MultitaskingViewFrame', 'TaskSwitcherWnd', 'ForegroundStaging']);
function previewWatcher() {
  const koffi = require('koffi'), user = koffi.load('user32.dll');
  const POINT = koffi.struct('SX_POINT', { x: 'int32_t', y: 'int32_t' }), RECT = koffi.struct('SX_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  koffi.struct('SX_MONITOR', { size: 'uint32_t', all: RECT, work: RECT, flags: 'uint32_t' });
  const KeyState = user.func('int16_t __stdcall GetAsyncKeyState(int)'), CursorPos = user.func('int __stdcall GetCursorPos(_Out_ SX_POINT *)');
  const FromPoint = user.func('__stdcall', 'WindowFromPoint', 'void *', [POINT]), Ancestor = user.func('void * __stdcall GetAncestor(void *, uint32_t)');
  const ClassName = user.func('int __stdcall GetClassNameW(void *, void *, int)'), WindowRect = user.func('int __stdcall GetWindowRect(void *, _Out_ SX_RECT *)');
  const FindNext = user.func('void * __stdcall FindWindowExW(void *, void *, str16, str16)');
  const MonitorOf = user.func('void * __stdcall MonitorFromWindow(void *, uint32_t)'), MonitorInfo = user.func('int __stdcall GetMonitorInfoW(void *, _Inout_ SX_MONITOR *)');
  const name = Buffer.alloc(128);
  // a taskbar that hides itself keeps its size, so the band it shows in is known even then
  const overTaskbar = p => {
    for (const cls of ['Shell_TrayWnd', 'Shell_SecondaryTrayWnd']) {
      for (let h = null; (h = FindNext(null, h, cls, null));) {
        const r = {}, mi = { size: 40, all: { left: 0, top: 0, right: 0, bottom: 0 }, work: { left: 0, top: 0, right: 0, bottom: 0 }, flags: 0 };
        if (WindowRect(h, r) && MonitorInfo(MonitorOf(h, 2), mi) && inBand(p, r, mi.all)) return true;
      }
    }
    return false;
  };
  return () => {
    for (const k of [0x12, 0x5B, 0x5C]) if (KeyState(k) & 0x8000) return true;
    const p = {}; if (!CursorPos(p)) return false;
    if (overTaskbar(p)) return true;
    const h = FromPoint(p); if (!h) return false;
    const n = ClassName(Ancestor(h, 2) || h, name, 64);
    return PREVIEWS.has(name.toString('utf16le', 0, n * 2));
  };
}
// is the point where the taskbar (its window r) is, or comes up, on its monitor m?
function inBand(p, r, m) {
  const w = r.right - r.left, h = r.bottom - r.top, b = { ...m };
  if (w >= h) { if (r.top + h / 2 > (m.top + m.bottom) / 2) b.top = m.bottom - h; else b.bottom = m.top + h; }
  else if (r.left + w / 2 > (m.left + m.right) / 2) b.left = m.right - w; else b.right = m.left + w;
  return p.x >= b.left && p.x < b.right && p.y >= b.top && p.y < b.bottom;
}

// ---------------------------------------------------------------- for main.js
let thread = null;
function start() {
  try {
    thread = new Worker(__filename, { workerData: { soranixSound: true, me: process.execPath } });
    thread.on('error', e => { console.warn('[sound]', e.message); thread = null; });
    thread.unref();
  } catch (e) { console.warn('[sound]', e.message); }
}
const balance = pan => thread?.postMessage({ pan });
const setDuck = duck => thread?.postMessage({ duck });
const stop = () => { thread?.terminate(); thread = null; };

if (!isMainThread && workerData?.soranixSound) soundThread();
module.exports = { start, stop, balance, setDuck, previewWatcher, isVoice, channels, nextGain, inBand };
