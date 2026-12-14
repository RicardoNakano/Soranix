/* Soranix: Radio Browser (https://www.radio-browser.info/) online radio in mint-teal (#2EE6A8).
   Reuses SC_LOCAL's <audio> element and hls.js so live MP3/AAC/OGG/HLS radio streams play directly
   without needing an account or external browser. Loaded after plex.js. */
const rbApi = (fn, ...args) => window.desktop.rbapi(fn, args);
const RB_TABS = [['all', 'Stations'], ['tag', 'By Genre/Tag'], ['country', 'By Country']];

/* A station has no end: when its connection drops after it really played, it's opened again instead
   of going on to the next one. If it doesn't come back (or drops right away), the next one plays. */
function rbAgain() {
  const a = SCP.a, id = SCP.id;
  if (!YT.on || YT.svc !== 'rb' || !a || a.currentTime < 10) return false;
  showMsg('RADIO: CONNECTING AGAIN...', 2500);
  setTimeout(() => { if (YT.svc === 'rb' && SCP.id === id && !S.stopped) RB_LOCAL.load(id).catch(e => { SCP.err = e.message; SCP.ended = true; }); }, 1000);
  return true;
}

const RB_LOCAL = {
  ...SC_LOCAL,
  async hello() {
    return { signedIn: true, hasPlayer: true };
  },
  async load(id) {
    const a = scAudio();
    const s = await rbApi('stream', String(id));
    SCP.hls?.destroy(); SCP.hls = null; SCP.cued = null;
    SCP.id = String(id); SCP.meta = s.track; SCP.ended = false; SCP.err = '';
    // asked as a cross-site read, so the equalizer gets the sound and not silence (main.js allows
    // it for every station)
    a.crossOrigin = 'anonymous';
    if (s.hls && window.Hls?.isSupported?.()) {
      const h = new Hls({ enableWorker: false });
      h.loadSource(s.url);
      h.attachMedia(a);
      SCP.hls = h;
      await new Promise((res, rej) => {
        h.once(Hls.Events.MANIFEST_PARSED, res);
        h.once(Hls.Events.ERROR, (_e, d) => { if (d.fatal) rej(new Error('Could not load HLS radio stream')); });
      });
    } else {
      a.src = s.url;
    }
    await a.play().catch(e => { if (!/interrupted|aborted/i.test(e.message)) throw e; });
    rbStarted();
    return true;
  },
  async cue() { return true; },
};
const rbRoute = (fn, args) => (fn in RB_LOCAL ? Promise.resolve().then(() => RB_LOCAL[fn](...args)) : window.desktop.rbapi(fn, args));

/* ---------- the song on air ----------
   Asked every 20 seconds while a station plays (radio-main.js reads it from the stream itself),
   and shown as the song: title and artist, the station as its album. */
const RB = { np: null, npAt: 0, busy: false };
async function rbPollNow() {
  const a = SCP.a, id = SCP.id;
  if (!YT.on || YT.svc !== 'rb' || !id || !a || a.paused || RB.busy) return;
  RB.busy = true; RB.npAt = Date.now();
  try {
    const v = await rbApi('nowPlaying', id).catch(() => null);
    if (SCP.id !== id) return;
    const was = RB.np ? RB.np.artist + '|' + RB.np.title : '', now = v ? v.artist + '|' + v.title : '';
    RB.np = v ? { ...v, id } : null;
    if (was !== now) {
      S.player?.getCurrentState().then(s => { if (s) { onState(s); renderNowInfo(); } }).catch(() => {});
      if (v) showMsg(`ON AIR: ${(v.artist ? v.artist + ' - ' : '') + v.title}`.toUpperCase(), 3000);
    }
  } finally { RB.busy = false; }
}
setInterval(() => { if (Date.now() - RB.npAt > 20000) rbPollNow(); }, 5000);
// a station just started: asked once it plays, not 20 s later
function rbStarted() { RB.np = null; RB.npAt = 0; setTimeout(rbPollNow, 4000); }
// the player's state with the song on air in place of the station (the station becomes the album)
function rbOnAir(ct, sid) {
  const np = RB.np;
  if (!np || np.id !== sid || !np.title || !ct) return;
  const station = ct.name;
  ct.name = np.title;
  ct.artists = [{ name: np.artist || station, uri: '' }];
  ct.album = { ...ct.album, name: station };
}
