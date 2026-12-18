// Settings > Links: notices music links copied in other apps (Discord, Telegram, a browser...).
// Electron reads the clipboard away from the main process, so an app that holds the clipboard or
// hangs can't freeze Soranix. One read at a time; nothing but a music link is passed on.
const MUSIC = /(spotify\.com\/|spotify(\.app)?\.link\/|youtube\.com\/|youtu\.be\/|soundcloud\.com\/|^spotify:)/i;

function linkWatcher(clipboard, every = 1000) {
  let timer = 0;
  return function linkWatch(on, copied) {
    clearInterval(timer); timer = 0;
    if (!on) return false;
    let last = null, busy = false;
    const mine = timer = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const t = String(await clipboard.readText() || '').trim();
        if (timer !== mine) return;   // (turned off meanwhile)
        // (empty: a picture, or an app that keeps the clipboard to itself for now. What was copied
        // before is still the last text then, so it isn't asked about again afterwards)
        if (!t && last !== null) return;
        // what was copied before Soranix started isn't news
        if (last !== null && t !== last && t.length <= 500 && MUSIC.test(t)) copied(t);
        last = t;
      } catch {} finally { busy = false; }
    }, every);
    return true;
  };
}
module.exports = { linkWatcher };
