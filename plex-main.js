/* Soranix: Plex Media Server (music libraries), the background part.
   Connects either via Plex.tv PIN sign-in (auto-discovering your servers) or directly with a
   Server URL + X-Plex-Token. Answers come back in the same shapes as Navidrome / SoundCloud,
   so the player, equalizer, visualizer, playlists, and MilkDrop treat it like any other service.
   Credentials are kept in plex.json in Soranix's settings folder (encrypted with safeStorage). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { safeStorage, shell } = require('electron');

const PRODUCT = 'Soranix';
const VERSION = (() => { try { return require('./package.json').version; } catch { return '1.0.0'; } })();
let fileFor = async () => { throw new Error('Plex is not connected'); };

// The server's music libraries (its libraries of type "artist") and the one Soranix uses: the
// one picked in the library window while it's still there, otherwise the first (issue #91)
function chooseSection(dirs, savedId) {
  const music = (dirs || []).filter(d => d.type === 'artist');
  if (!music.length) throw new Error('No Music library was found on this Plex server.');
  const sections = music.map(d => ({ id: String(d.key), title: d.title || '' }));
  const keep = sections.find(x => x.id === String(savedId || ''));
  return { sectionId: (keep || sections[0]).id, sections };
}

function register(ipcMain, app) {
  const FILE = path.join(app.getPath('userData'), 'plex.json');
  let login = null; // { base, token, clientId, user, serverName, sectionId (the music library used) }

  const canLock = () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } };
  function load() {
    if (login) return login;
    try {
      const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      const raw = j.locked ? safeStorage.decryptString(Buffer.from(j.data, 'base64')) : j.data;
      login = JSON.parse(raw);
    } catch { login = null; }
    return login;
  }
  function save(l) {
    login = l;
    const raw = JSON.stringify(l), locked = canLock();
    const data = locked ? safeStorage.encryptString(raw).toString('base64') : raw;
    fs.writeFileSync(FILE, JSON.stringify({ locked, data }), { mode: 0o600 });
  }
  function forget() { login = null; try { fs.rmSync(FILE, { force: true }); } catch {} }

  function cleanBase(url) {
    let s = String(url || '').trim();
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol)) throw new Error('the server address must start with http:// or https://');
    return (u.origin + u.pathname).replace(/\/+$/, '');
  }

  function plexHeaders(token, clientId) {
    const h = {
      Accept: 'application/json',
      'X-Plex-Product': PRODUCT,
      'X-Plex-Version': VERSION,
      'X-Plex-Client-Identifier': clientId || load()?.clientId || 'soranix-desktop',
      'X-Plex-Platform': process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux',
      'X-Plex-Device': 'Soranix Desktop',
    };
    if (token) h['X-Plex-Token'] = token;
    return h;
  }

  async function call(p, { method = 'GET', token, base, clientId, timeout = 20000 } = {}) {
    const l = load();
    const b = base || l?.base;
    const t = token ?? l?.token;
    const cid = clientId || l?.clientId;
    if (!b || !t) throw new Error('Connect to your Plex server first (library).');
    const url = p.startsWith('http') ? p : `${b}${p.startsWith('/') ? '' : '/'}${p}`;
    let r;
    try {
      r = await fetch(url, { method, headers: plexHeaders(t, cid), signal: AbortSignal.timeout(timeout) });
    } catch {
      throw new Error(`Could not reach the Plex server at ${b}.`);
    }
    if (r.status === 401) throw new Error('Plex token is invalid or expired.');
    if (r.status === 404) throw new Error('Plex could not find that item.');
    if (!r.ok) throw new Error(`Plex answered ${r.status}.`);
    const text = await r.text();
    if (!text) return {};
    try { return JSON.parse(text); } catch { return { raw: text }; }
  }

  async function plexTv(p, { method = 'GET', token, clientId } = {}) {
    const url = `https://plex.tv${p}`;
    const r = await fetch(url, { method, headers: plexHeaders(token, clientId), signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`plex.tv answered ${r.status}`);
    return r.json();
  }

  // (connecting to the server already in use again keeps the library picked there)
  async function pickMusicSection(base, token, clientId) {
    const j = await call('/library/sections', { base, token, clientId });
    const l = load();
    return chooseSection(j.MediaContainer?.Directory, l?.base === base ? l.sectionId : '');
  }

  // ---- data shapes matching Navidrome / SoundCloud
  const imgUrl = (l, thumb) => {
    if (!thumb || !l?.base || !l?.token) return '';
    if (/^https?:\/\//i.test(thumb)) return thumb;
    const rel = thumb.startsWith('/') ? thumb : '/' + thumb;
    const sep = rel.includes('?') ? '&' : '?';
    return `${l.base}${rel}${sep}X-Plex-Token=${encodeURIComponent(l.token)}`;
  };
  const songCount = n => (n === 1 ? '1 song' : `${n || 0} songs`);
  const year = y => (y ? String(y) : '');

  function song(m, l = load()) {
    if (!m || m.type !== 'track') return null;
    const artistName = m.originalTitle || m.grandparentTitle || '';
    const thumb = m.thumb || m.parentThumb || m.grandparentThumb || '';
    return {
      kind: 'track',
      videoId: String(m.ratingKey),
      url: '',
      type: '',
      title: m.title || '',
      artists: [artistName].filter(Boolean),
      album: m.parentTitle || '',
      dur: Number(m.duration) || 0,
      img: imgUrl(l, thumb, 64),
      imgLarge: imgUrl(l, thumb, 600),
      albumId: String(m.parentRatingKey || ''),
      artistId: String(m.grandparentRatingKey || ''),
      starred: (Number(m.userRating) || 0) >= 8,
      playlistItemID: m.playlistItemID != null ? String(m.playlistItemID) : undefined,
    };
  }
  const songs = (list, l = load()) => (list || []).map(m => song(m, l)).filter(Boolean);

  function album(a, l = load()) {
    if (!a) return null;
    return {
      type: 'album',
      id: String(a.ratingKey),
      name: a.title || '',
      sub: ['Album', a.parentTitle || '', year(a.year)].filter(Boolean).join(' • '),
      img: imgUrl(l, a.thumb, 200),
      imgLarge: imgUrl(l, a.thumb, 600),
    };
  }

  function artist(a, l = load()) {
    if (!a) return null;
    return {
      type: 'artist',
      id: String(a.ratingKey),
      name: a.title || '',
      sub: a.childCount ? `${a.childCount} album${a.childCount === 1 ? '' : 's'}` : '',
      img: imgUrl(l, a.thumb, 200),
      imgLarge: imgUrl(l, a.thumb, 600),
    };
  }

  function playlist(p, l = load()) {
    return {
      id: String(p.ratingKey),
      name: p.title || '',
      sub: ['Playlist', songCount(p.leafCount)].filter(Boolean).join(' • '),
      img: imgUrl(l, p.composite || p.thumb, 200),
      own: !p.smart,
      sharing: 'private',
      description: p.summary || '',
    };
  }

  const PAGE = 40, HOME_PAGE = 60;
  const sec = () => {
    const l = load();
    if (!l?.sectionId) throw new Error('Connect to your Plex server first (library).');
    return l.sectionId;
  };

  async function machineId(l = load()) {
    if (l?.machineId) return l.machineId;
    const j = await call('/identity', { base: l.base, token: l.token, clientId: l.clientId });
    const id = j.MediaContainer?.machineIdentifier || '';
    if (id && l) save({ ...l, machineId: id });
    return id;
  }

  const PX_FN = {
    async signedIn() { return !!load(); },

    // The server's music libraries for the library window, the one in use marked; one removed
    // from the server since is replaced by the first
    async sections() {
      const l = load();
      if (!l) throw new Error('Connect to your Plex server first (library).');
      const { sectionId, sections } = await pickMusicSection(l.base, l.token, l.clientId);
      if (sectionId !== l.sectionId) save({ ...l, sectionId });
      return sections.map(x => ({ ...x, on: x.id === sectionId }));
    },
    async setSection(id) {
      const l = load();
      if (!l) throw new Error('Connect to your Plex server first (library).');
      const j = await call('/library/sections');
      const { sections } = chooseSection(j.MediaContainer?.Directory, '');
      if (!sections.some(x => x.id === String(id))) throw new Error('That music library is not on this Plex server.');
      save({ ...l, sectionId: String(id) });
      return sections.map(x => ({ ...x, on: x.id === String(id) }));
    },
    async base() { return load()?.base || ''; },

    // Manual connection: Server URL + X-Plex-Token
    async setLogin(url, token) {
      const base = cleanBase(url);
      const t = String(token || '').trim();
      if (!t) throw new Error('Enter your X-Plex-Token.');
      const clientId = load()?.clientId || crypto.randomUUID();
      const idInfo = await call('/identity', { base, token: t, clientId });
      const mid = idInfo.MediaContainer?.machineIdentifier || '';
      const secInfo = await pickMusicSection(base, t, clientId);
      let serverName = new URL(base).host;
      let user = 'Plex';
      try {
        const srv = await call('/', { base, token: t, clientId });
        if (srv.MediaContainer?.friendlyName) serverName = srv.MediaContainer.friendlyName;
      } catch {}
      try {
        const u = await plexTv('/api/v2/user', { token: t, clientId });
        if (u?.username || u?.title) user = u.username || u.title;
      } catch {}
      save({ base, token: t, clientId, user, serverName, machineId: mid, sectionId: secInfo.sectionId });
      return { name: user, handle: `${user}@${serverName}`, base, serverName };
    },

    // Plex.tv PIN OAuth flow: step 1 — get PIN and open browser
    async startPinAuth() {
      const clientId = load()?.clientId || crypto.randomUUID();
      const pin = await plexTv('/api/v2/pins?strong=true', { method: 'POST', clientId });
      const authUrl = `https://app.plex.tv/auth#?clientID=${encodeURIComponent(clientId)}&code=${encodeURIComponent(pin.code)}&context%5Bdevice%5D%5Bproduct%5D=${encodeURIComponent(PRODUCT)}`;
      shell.openExternal(authUrl);
      return { pinId: pin.id, clientId, authUrl };
    },

    // Plex.tv PIN OAuth flow: step 2 — poll once; returns { done, servers? }
    async pollPinAuth(pinId, clientId) {
      const pin = await plexTv(`/api/v2/pins/${encodeURIComponent(pinId)}`, { clientId });
      if (!pin.authToken) return { done: false };
      const token = pin.authToken;
      let user = 'Plex';
      try {
        const u = await plexTv('/api/v2/user', { token, clientId });
        user = u.username || u.title || u.email || 'Plex';
      } catch {}
      const resources = await plexTv('/api/v2/resources?includeHttps=1&includeRelay=1', { token, clientId });
      const servers = (Array.isArray(resources) ? resources : []).filter(r => String(r.provides || '').includes('server'));
      if (!servers.length) throw new Error('No Plex Media Servers found on this account.');

      // Pick the first reachable server connection
      const candidates = [];
      for (const s of servers) {
        const sToken = s.accessToken || token;
        const conns = (s.connections || []).slice().sort((a, b) => (a.relay === b.relay ? (a.local === b.local ? 0 : a.local ? -1 : 1) : a.relay ? 1 : -1));
        for (const c of conns) candidates.push({ name: s.name || 'Plex Server', uri: c.uri, token: sToken, machineId: s.clientIdentifier || '' });
      }
      for (const c of candidates) {
        try {
          const secInfo = await pickMusicSection(c.uri, c.token, clientId);
          save({ base: c.uri, token: c.token, clientId, user, serverName: c.name, machineId: c.machineId, sectionId: secInfo.sectionId });
          return { done: true, account: { name: user, handle: `${user}@${c.name}`, base: c.uri, serverName: c.name } };
        } catch {}
      }
      throw new Error('Found your Plex account, but could not reach any server with a Music library. Try manual Server URL + Token.');
    },

    async logout() { forget(); return true; },
    async account() {
      const l = load();
      return l ? { name: l.user, handle: `${l.user}@${l.serverName || new URL(l.base).host}`, base: l.base } : null;
    },
    async ping() { await call('/identity'); return true; },

    async findPage(q, filter, next) {
      const off = Number(next) || 0;
      const type = filter === 'albums' ? 9 : filter === 'artists' ? 8 : 10;
      const j = await call(`/library/sections/${sec()}/search?type=${type}&query=${encodeURIComponent(String(q || ''))}&X-Plex-Container-Start=${off}&X-Plex-Container-Size=${PAGE}`);
      const list = j.MediaContainer?.Metadata || [];
      const l = load();
      const items = type === 9 ? list.map(a => album(a, l)) : type === 8 ? list.map(a => artist(a, l)) : songs(list, l);
      const total = Number(j.MediaContainer?.totalSize ?? j.MediaContainer?.size ?? 0);
      const hasMore = total ? off + list.length < total : list.length >= PAGE;
      return { items: items.filter(Boolean), next: hasMore ? String(off + PAGE) : null };
    },

    async home() {
      const l = load(), s = sec();
      const defs = [
        ['recentAlbums', 'Recently added albums', `/library/sections/${s}/recentlyAdded?type=9&X-Plex-Container-Start=0&X-Plex-Container-Size=${HOME_PAGE}`, 'album'],
        ['recentTracks', 'Recently played', `/library/sections/${s}/all?type=10&sort=lastViewedAt:desc&viewCount%3E=1&X-Plex-Container-Start=0&X-Plex-Container-Size=${HOME_PAGE}`, 'track'],
        ['frequentTracks', 'Most played', `/library/sections/${s}/all?type=10&sort=viewCount:desc&viewCount%3E=1&X-Plex-Container-Start=0&X-Plex-Container-Size=${HOME_PAGE}`, 'track'],
        ['topAlbums', 'Top rated albums', `/library/sections/${s}/all?type=9&userRating%3E=8&X-Plex-Container-Start=0&X-Plex-Container-Size=${HOME_PAGE}`, 'album'],
        ['randomAlbums', 'Random albums', `/library/sections/${s}/all?type=9&sort=random&X-Plex-Container-Start=0&X-Plex-Container-Size=${HOME_PAGE}`, 'album'],
      ];
      const shelves = await Promise.all(defs.map(async ([id, title, pathUrl, kind]) => {
        try {
          const j = await call(pathUrl);
          const meta = j.MediaContainer?.Metadata || [];
          const items = kind === 'album' ? meta.map(a => album(a, l)).filter(Boolean) : songs(meta, l);
          return { title, items, more: { id, params: null } };
        } catch {
          return { title, items: [], more: null };
        }
      }));
      return shelves.filter(sh => sh.items.length);
    },

    async shelfMore(id, _params, next) {
      const [type, at] = next ? String(next).split(':') : [String(id), String(HOME_PAGE)];
      const off = Number(at) || 0, l = load(), s = sec();
      const map = {
        recentAlbums: [`/library/sections/${s}/recentlyAdded?type=9`, 'album'],
        recentTracks: [`/library/sections/${s}/all?type=10&sort=lastViewedAt:desc&viewCount%3E=1`, 'track'],
        frequentTracks: [`/library/sections/${s}/all?type=10&sort=viewCount:desc&viewCount%3E=1`, 'track'],
        topAlbums: [`/library/sections/${s}/all?type=9&userRating%3E=8`, 'album'],
        randomAlbums: [`/library/sections/${s}/all?type=9&sort=random`, 'album'],
      };
      const entry = map[type];
      if (!entry) throw new Error('unknown section');
      const [baseUrl, kind] = entry;
      const j = await call(`${baseUrl}&X-Plex-Container-Start=${type === 'randomAlbums' ? 0 : off}&X-Plex-Container-Size=${HOME_PAGE}`);
      const meta = j.MediaContainer?.Metadata || [];
      const items = kind === 'album' ? meta.map(a => album(a, l)).filter(Boolean) : songs(meta, l);
      return { items, next: items.length >= HOME_PAGE ? `${type}:${off + HOME_PAGE}` : null };
    },

    async album(id) {
      const j = await call(`/library/metadata/${encodeURIComponent(id)}/children`);
      return songs(j.MediaContainer?.Metadata);
    },

    async artist(id) {
      const j = await call(`/library/metadata/${encodeURIComponent(id)}/children`);
      const albums = (j.MediaContainer?.Metadata || []).slice().sort((x, y) => (y.year || 0) - (x.year || 0)).slice(0, 40);
      const out = [];
      for (let i = 0; i < albums.length; i += 6) {
        const part = await Promise.all(albums.slice(i, i + 6).map(x => PX_FN.album(x.ratingKey).catch(() => [])));
        out.push(...part.flat());
      }
      return out;
    },

    async playlist(id) {
      const j = await call(`/playlists/${encodeURIComponent(id)}/items`);
      return songs(j.MediaContainer?.Metadata);
    },

    async liked() {
      const j = await call(`/library/sections/${sec()}/all?type=10&userRating%3E=8`);
      return songs(j.MediaContainer?.Metadata);
    },

    async playlists() {
      const l = load();
      const j = await call('/playlists?playlistType=audio');
      return (j.MediaContainer?.Metadata || []).map(p => playlist(p, l));
    },

    async starredMore() {
      const l = load(), s = sec();
      const [al, ar] = await Promise.all([
        call(`/library/sections/${s}/all?type=9&userRating%3E=8`).catch(() => ({})),
        call(`/library/sections/${s}/all?type=8&userRating%3E=8`).catch(() => ({})),
      ]);
      return {
        albums: (al.MediaContainer?.Metadata || []).map(a => album(a, l)).filter(Boolean),
        artists: (ar.MediaContainer?.Metadata || []).map(a => artist(a, l)).filter(Boolean),
      };
    },

    async starItem(kind, id, on) {
      if (!['album', 'artist'].includes(kind) || !id) throw new Error('only albums and artists');
      await call(`/:/rate?identifier=com.plexapp.plugins.library&key=${encodeURIComponent(id)}&rating=${on ? 10 : -1}`, { method: 'PUT' });
      return true;
    },

    async like(ids) {
      for (const id of ids || []) await call(`/:/rate?identifier=com.plexapp.plugins.library&key=${encodeURIComponent(id)}&rating=10`, { method: 'PUT' });
      return true;
    },
    async unlike(ids) {
      for (const id of ids || []) await call(`/:/rate?identifier=com.plexapp.plugins.library&key=${encodeURIComponent(id)}&rating=-1`, { method: 'PUT' });
      return true;
    },

    async newPlaylist(title, ids) {
      const name = String(title || '').trim().slice(0, 200);
      if (!name) throw new Error('give the playlist a name');
      const l = load();
      const mid = await machineId(l);
      const list = (ids || []).map(String), empty = !list.length;
      // Plex refuses to create an empty playlist, but keeps one that was emptied: made with one
      // song, which is then taken out
      if (empty) {
        const any = (await call(`/library/sections/${sec()}/all?type=10&X-Plex-Container-Start=0&X-Plex-Container-Size=1`)).MediaContainer?.Metadata?.[0];
        if (!any) throw new Error('Plex needs at least one song in your library first');
        list.push(String(any.ratingKey));
      }
      const uri = `server://${mid}/com.plexapp.plugins.library/library/metadata/${list.join(',')}`;
      const q = new URLSearchParams({ type: 'audio', title: name, smart: '0', uri });
      const j = await call(`/playlists?${q}`, { method: 'POST' });
      const p = j.MediaContainer?.Metadata?.[0];
      if (!p) throw new Error('Plex did not create the playlist');
      if (empty) { await PX_FN.removeFromPlaylist(p.ratingKey, list); p.leafCount = 0; p.composite = p.thumb = ''; }
      return { ...playlist(p, l), type: 'playlist' };
    },

    async addToPlaylist(id, ids) {
      const l = load();
      const mid = await machineId(l);
      const list = (ids || []).map(String);
      if (!list.length) return true;
      const uri = `server://${mid}/com.plexapp.plugins.library/library/metadata/${list.join(',')}`;
      await call(`/playlists/${encodeURIComponent(id)}/items?uri=${encodeURIComponent(uri)}`, { method: 'PUT' });
      return true;
    },

    async editPlaylist(id, change) {
      const q = new URLSearchParams();
      if (change?.title != null) { const t = String(change.title).trim(); if (!t) throw new Error('give the playlist a name'); q.set('title', t); }
      if (change?.description != null) q.set('summary', String(change.description));
      if ([...q].length) await call(`/library/metadata/${encodeURIComponent(id)}?${q}`, { method: 'PUT' });
      const j = await call(`/playlists/${encodeURIComponent(id)}`);
      const p = j.MediaContainer?.Metadata?.[0];
      return p ? { ...playlist(p), type: 'playlist' } : { id, name: change?.title || '', type: 'playlist' };
    },

    async deletePlaylist(id) {
      await call(`/playlists/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return true;
    },

    async removeFromPlaylist(id, ids) {
      const gone = new Set((ids || []).map(String));
      const j = await call(`/playlists/${encodeURIComponent(id)}/items`);
      const items = (j.MediaContainer?.Metadata || []).filter(m => gone.has(String(m.ratingKey)) && m.playlistItemID != null);
      for (const m of items) {
        await call(`/playlists/${encodeURIComponent(id)}/items/${encodeURIComponent(m.playlistItemID)}`, { method: 'DELETE' });
      }
      return items.length;
    },

    // the new order is worked out here, then only the songs out of place are moved on the server;
    // answers with the playlist's new order (song ids), as the other services do
    async moveInPlaylist(id, ids, where) {
      const pick = new Set((ids || []).map(String)), isPicked = m => pick.has(String(m.ratingKey));
      const j = await call(`/playlists/${encodeURIComponent(id)}/items`);
      const now = j.MediaContainer?.Metadata || [];
      let order = now.slice();
      if (where === 'up') {
        for (let i = 1; i < order.length; i++) if (isPicked(order[i]) && !isPicked(order[i - 1])) [order[i - 1], order[i]] = [order[i], order[i - 1]];
      } else if (where === 'down') {
        for (let i = order.length - 2; i >= 0; i--) if (isPicked(order[i]) && !isPicked(order[i + 1])) [order[i + 1], order[i]] = [order[i], order[i + 1]];
      } else if (where === 'top' || where === 'bottom' || (where && typeof where === 'object')) {
        const moved = order.filter(isPicked), rest = order.filter(m => !isPicked(m));
        const b = where === 'top' ? 0 : where === 'bottom' || where.before == null ? -1 : rest.findIndex(m => String(m.ratingKey) === String(where.before));
        rest.splice(b < 0 ? rest.length : b, 0, ...moved);
        order = rest;
      } else throw new Error('bad move');
      const put = async (m, after) => {
        await call(`/playlists/${encodeURIComponent(id)}/items/${encodeURIComponent(m.playlistItemID)}/move${after ? `?after=${encodeURIComponent(after.playlistItemID)}` : ''}`, { method: 'PUT' });
        live.splice(live.indexOf(m), 1);
        live.splice(after ? live.indexOf(after) + 1 : 0, 0, m);
      };
      const live = now.slice();
      // the picked songs first (the fewest moves), then anything still out of place
      for (let i = 0; i < order.length; i++) if (isPicked(order[i]) && live[i] !== order[i]) await put(order[i], order[i - 1]);
      for (let i = 0; i < order.length; i++) if (live[i] !== order[i]) await put(order[i], order[i - 1]);
      return order.map(m => String(m.ratingKey));
    },

    async stream(id) {
      const l = load();
      const j = await call(`/library/metadata/${encodeURIComponent(id)}`);
      const m = j.MediaContainer?.Metadata?.[0];
      const s = song(m, l);
      const partKey = m?.Media?.[0]?.Part?.[0]?.key;
      if (!s || !partKey) throw new Error('Plex could not find this song stream.');
      return { url: `${l.base}${partKey}?X-Plex-Token=${encodeURIComponent(l.token)}`, hls: false, track: s };
    },

    async lyrics(id) {
      const l = load();
      try {
        const j = await call(`/library/metadata/${encodeURIComponent(id)}`);
        const m = j.MediaContainer?.Metadata?.[0];
        const streams = m?.Media?.[0]?.Part?.[0]?.Stream || [];
        const lyr = streams.find(st => st.streamType === 4 && st.key);
        if (!lyr) return null;
        const r = await fetch(`${l.base}${lyr.key}?X-Plex-Token=${encodeURIComponent(l.token)}`, { signal: AbortSignal.timeout(10000) });
        if (!r.ok) return null;
        const text = await r.text();
        if (!text.trim()) return null;
        const isSynced = /\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/.test(text);
        return {
          source: 'plex',
          trackName: m.title || '',
          artistName: m.originalTitle || m.grandparentTitle || '',
          instrumental: false,
          plainLyrics: isSynced ? text.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, '').trim() : text,
          syncedLyrics: isSynced ? text : '',
        };
      } catch {
        return null;
      }
    },

    async scrobble(id, submission, durMs) {
      if (submission) {
        await call(`/:/scrobble?identifier=com.plexapp.plugins.library&key=${encodeURIComponent(id)}`, { method: 'GET' });
      } else {
        await call(`/:/timeline?ratingKey=${encodeURIComponent(id)}&key=${encodeURIComponent('/library/metadata/' + id)}&state=playing&time=0&duration=${Number(durMs) || 0}`, { method: 'GET' });
      }
      return true;
    },
  };

  fileFor = async id => {
    const l = load();
    if (!l) throw new Error('Connect to your Plex server first (library).');
    const j = await call(`/library/metadata/${encodeURIComponent(id)}`);
    const m = j.MediaContainer?.Metadata?.[0];
    const part = m?.Media?.[0]?.Part?.[0];
    if (!part?.key) throw new Error('Plex could not find the audio file.');
    const ext = path.extname(part.file || part.key || '').replace(/^\./, '').toLowerCase();
    return {
      url: `${l.base}${part.key}?X-Plex-Token=${encodeURIComponent(l.token)}&download=1`,
      suffix: ext || String(part.container || 'mp3').toLowerCase(),
      size: Number(part.size) || 0,
    };
  };

  ipcMain.handle('pxapi', async (_e, fn, args) => {
    if (!Object.hasOwn(PX_FN, fn)) throw new Error('unknown Plex call');
    return PX_FN[fn](...(Array.isArray(args) ? args : []));
  });
}

module.exports = { register, chooseSection, fileFor: id => fileFor(id) };
