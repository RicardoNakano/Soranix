/* ---------- Skins: classic Winamp 2 skins (.wsz) ----------
   A .wsz is a ZIP of pictures (BMP) and a few text files. Soranix's player, equalizer and playlist
   copy Winamp 2's layout, so a skin's pictures go straight onto them, at Winamp's own positions
   (the same sprite map Winamp, Webamp and spotifast use). The other windows (library, lyrics,
   queue...) wear the skin's general window frame (gen.bmp) and colours (genex.bmp, pledit.txt),
   as Winamp's own extra windows did; a skin without those keeps Soranix's frame, in its colours.
   Skins live in the Skins folder (main menu > Skins > Open the skins folder), or drop a .wsz on Soranix.
   Loaded before app.js; started from boot (skinStart). */
const SKIN = { on: false, name: '', img: {}, url: {}, up: {}, smooth: false, cut: {}, colors: {}, vis: [], ready: null };

/* ---------- Soranix Smooth: Soranix's own look, redrawn soft (Skins > Soranix Smooth) ----------
   Same windows and layout as "Soranix (no skin)", but nothing is drawn on the pixel grid: rounded
   frames and buttons, gradients, a real font for every label (instead of pixel squares) and the
   small canvases (time, analyser, EQ curve) drawn at the screen's full resolution. The look itself
   is smooth.css (every rule under body.smooth). A .wsz skin and Smooth are never on together. */
const SMOOTH = { on: false };
const smoothOn = () => SMOOTH.on || (SKIN.on && SKIN.smooth);
// the service's hue (Spotify green, YouTube Music red...), for what code draws in colour
const smoothHue = () => (typeof YT !== 'undefined' && YT.on && typeof W === 'function' ? W().hue : 120);
const smoothAccent = (a = 1, hue = 120) => `hsla(${hue},95%,${hue === 120 ? 52 : 60}%,${a})`;
/* A canvas sized in the window's own (zoomed) pixels. In Smooth its drawing surface is made as
   sharp as the screen shows it and scaled, so the drawing code keeps its small coordinates. */
function smoothCanvas(cv) {
  const bw = +(cv.dataset.bw ||= cv.width), bh = +(cv.dataset.bh ||= cv.height);
  const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1;
  const k = smoothOn() ? Math.max(1, Math.ceil(z * (window.devicePixelRatio || 1))) : 1;
  if (cv.width !== bw * k || cv.height !== bh * k) { cv.width = bw * k; cv.height = bh * k; }
  const c = cv.getContext('2d');
  c.setTransform(k, 0, 0, k, 0, 0);
  return { c, W: bw, H: bh, k };
}
// the time in a real font: bright while it plays, faint while it's paused or there's no song
function smoothTime(c, m, s, has, lit, remaining) {
  if (!SMOOTH.on) return false;
  const W = 64, H = 16;
  c.clearRect(0, 0, W, H);
  const txt = has ? `${remaining ? '-' : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : '00:00';
  c.font = '600 14.5px "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif';
  c.textAlign = 'right'; c.textBaseline = 'middle';
  if (lit) { c.shadowColor = smoothAccent(0.7); c.shadowBlur = 4; c.fillStyle = smoothAccent(1); }
  else { c.shadowBlur = 0; c.fillStyle = smoothAccent(has ? 0.45 : 0.18); }
  c.fillText(txt, W - 2, H / 2 + 0.5);
  c.shadowBlur = 0;
  return true;
}
// everything that was drawn for the other look is drawn again
function smoothRedraw() {
  document.querySelectorAll('[data-txt]').forEach(el => { if (el.dataset.txt !== undefined && typeof setPx === 'function') setPx(el, el.dataset.txt); });
  if (typeof lastTimeKey !== 'undefined') lastTimeKey = '';
  if (typeof visIdle !== 'undefined') visIdle = false;
  try { if (typeof eqDraw === 'function') eqDraw(); } catch {}
}
function smoothSet(on, remember = true) {
  on = !!on;
  if (remember) LS.set('theme', on ? 'smooth' : '');
  if (SMOOTH.on === on) return;
  SMOOTH.on = on;
  document.body.classList.toggle('smooth', on);
  smoothRedraw();
}

/* ---- reading a .wsz: ZIP (stored or deflated), names without folders, any case */
async function unzipSkin(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), files = {};
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a ZIP file');
  let p = v.getUint32(e + 16, true);
  const n = v.getUint16(e + 10, true);
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true);
    const extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (name.endsWith('/')) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + size);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    files[name.split('/').pop().toLowerCase()] = data;
  }
  return files;
}
const skinText = b => b ? new TextDecoder('latin1').decode(b) : '';
// pledit.txt: [Text] Normal=#00FF00 ...
function skinIni(t) {
  const o = {};
  for (const l of t.split(/\r?\n/)) { const m = /^\s*([A-Za-z]+)\s*=\s*(#?[0-9a-fA-F]{6})/.exec(l); if (m) o[m[1].toLowerCase()] = '#' + m[2].replace('#', ''); }
  return o;
}
// viscolor.txt: 24 lines "r,g,b"
const skinVisColors = t => t.split(/\r?\n/).map(l => (/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(l) || []).slice(1).map(Number)).filter(c => c.length === 3).map(([r, g, b]) => `rgb(${r},${g},${b})`);

/* ---- pictures: every BMP as a URL (whole sheets, used with background-position), plus cut-out
   pieces for the frames that repeat (CSS can't crop one sheet into several layers) */
async function skinLoadImages(files) {
  const img = {}, url = {};
  for (const [n, b] of Object.entries(files)) {
    if (!/\.(bmp|png)$/.test(n)) continue;
    const key = n.replace(/\.(bmp|png)$/, '');
    const blob = new Blob([b], { type: n.endsWith('.png') ? 'image/png' : 'image/bmp' });
    try { img[key] = await createImageBitmap(blob); url[key] = URL.createObjectURL(blob); } catch {}
  }
  return { img, url };
}
/* ---- Smooth edges (Skins > Smooth edges): the skin's pictures, drawn without the pixel stairs.
   Each picture is enlarged 4 times with Scale2x done twice (the pixel-art scaler: corners and
   diagonals get rounded, straight edges and flat areas stay exactly as they are) and shown as a
   4x picture (image-set), so every position in the skin's CSS stays the same. The browser then
   draws it at the window's size with smoothing instead of hard squares. */
const SK_UP = 4;
const skinSmoothWanted = () => !!LS.get('skinSmooth', false);
function scale2x(src, w, h) {
  const out = new Uint32Array(w * h * 4), W2 = w * 2;
  for (let y = 0; y < h; y++) {
    const yu = y > 0 ? y - 1 : y, yd = y < h - 1 ? y + 1 : y;
    for (let x = 0; x < w; x++) {
      const xl = x > 0 ? x - 1 : x, xr = x < w - 1 ? x + 1 : x;
      const E = src[y * w + x], B = src[yu * w + x], H = src[yd * w + x], D = src[y * w + xl], F = src[y * w + xr];
      let e0 = E, e1 = E, e2 = E, e3 = E;
      if (B !== H && D !== F) {
        if (D === B) e0 = D;
        if (B === F) e1 = F;
        if (D === H) e2 = D;
        if (H === F) e3 = F;
      }
      const o = y * 2 * W2 + x * 2;
      out[o] = e0; out[o + 1] = e1; out[o + W2] = e2; out[o + W2 + 1] = e3;
    }
  }
  return out;
}
function skinUpscale(bm) {
  const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0);
  let px = new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer), w = c.width, h = c.height;
  for (let k = 1; k < SK_UP; k *= 2) { px = scale2x(px, w, h); w *= 2; h *= 2; }
  const big = document.createElement('canvas'); big.width = w; big.height = h;
  big.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), 0, 0);
  return big;
}
/* Title bars, redrawn for Smooth edges. Their words and buttons are drawn with 1-pixel lines,
   which no pixel scaler can round, so in the 4x pictures:
   - the title's words are covered with the bar's own background (a plain column of it, next to
     the words) and written again in a real font, in the skin's text colour;
   - the logo and the little buttons are drawn again as joined round dots: each pixel a dot,
     joined to the same-coloured pixels around it, so lines and edges come out smooth. */
function skinPixels(bm) {
  const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0);
  return { px: new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer), w: c.width, h: c.height };
}
const skinRGBA = v => `rgba(${v & 255},${(v >>> 8) & 255},${(v >>> 16) & 255},${((v >>> 24) & 255) / 255})`;
const skinLum = v => 0.3 * (v & 255) + 0.59 * ((v >>> 8) & 255) + 0.11 * ((v >>> 16) & 255);
// one sprite (sx, sy, w, h in the skin's pixels) given a smooth outline on the 4x canvas: its shape
// (the pixels that aren't the bar behind it) is drawn as joined round dots, and the 4x picture is
// cut to that shape and laid on the bar again
function skinVectorize(src, big, sx, sy, w, h) {
  const { px, w: W, h: Hh } = src, S = SK_UP;
  if (sx < 1 || sy < 0 || sx + w > W || sy + h > Hh) return;
  const at = (x, y) => px[(sy + y) * W + sx + x], bg = y => px[(sy + y) * W + sx - 1];
  const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && at(x, y) !== bg(y);
  // the shape
  const m = document.createElement('canvas'); m.width = w * S; m.height = h * S;
  const mg = m.getContext('2d'); mg.scale(S, S); mg.fillStyle = mg.strokeStyle = '#000'; mg.lineWidth = 1; mg.lineCap = 'round';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on(x, y)) continue;
    mg.beginPath(); mg.arc(x + 0.5, y + 0.5, 0.55, 0, Math.PI * 2); mg.fill();
    mg.beginPath();
    if (on(x + 1, y)) { mg.moveTo(x + 0.5, y + 0.5); mg.lineTo(x + 1.5, y + 0.5); }
    if (on(x, y + 1)) { mg.moveTo(x + 0.5, y + 0.5); mg.lineTo(x + 0.5, y + 1.5); }
    if (on(x + 1, y + 1) && !on(x + 1, y) && !on(x, y + 1)) { mg.moveTo(x + 0.5, y + 0.5); mg.lineTo(x + 1.5, y + 1.5); }
    if (on(x - 1, y + 1) && !on(x - 1, y) && !on(x, y + 1)) { mg.moveTo(x + 0.5, y + 0.5); mg.lineTo(x - 0.5, y + 1.5); }
    mg.stroke();
    if (on(x + 1, y) && on(x, y + 1) && on(x + 1, y + 1)) mg.fillRect(x + 0.5, y + 0.5, 1, 1);
  }
  // the 4x picture, cut to the shape
  const t = document.createElement('canvas'); t.width = w * S; t.height = h * S;
  const tg = t.getContext('2d'); tg.drawImage(big, sx * S, sy * S, w * S, h * S, 0, 0, w * S, h * S);
  tg.globalCompositeOperation = 'destination-in'; tg.drawImage(m, 0, 0);
  // the bar again (row by row, from the column just left of the sprite), then the sprite on it
  const g = big.getContext('2d');
  for (let y = 0; y < h; y++) { g.fillStyle = skinRGBA(bg(y)); g.fillRect(sx * S, (sy + y) * S, w * S, S); }
  g.drawImage(t, sx * S, sy * S);
}
// the words of a title bar strip (x0..x1, y0..y0+h): covered and written again in a real font
function skinTitleText(src, big, x0, x1, y0, h, text) {
  const { px, w: W } = src, P = (x, y) => px[(y0 + y) * W + x];
  const near = (a, b) => Math.abs((a & 255) - (b & 255)) + Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255)) + Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255)) <= 36;
  const alike = (xa, xb) => { for (let y = 0; y < h; y++) if (!near(P(xa, y), P(xb, y))) return false; return true; };
  const mid = Math.round((x0 + x1) / 2);
  // from the middle outwards, the words end where a long run of alike columns starts (a ridge,
  // or plain bar): the column before that run is the edge
  const edge = dir => {
    let run = 1;
    for (let x = mid + dir; x >= x0 && x <= x1; x += dir) {
      // (a ridge repeats every column, or every other column when it's dithered)
      if (alike(x, x - dir) || alike(x, x - 2 * dir)) { if (++run >= 8) return x - dir * (run - 1); } else run = 1;
    }
    return dir < 0 ? x0 : x1;
  };
  // the ridges' inner columns; the words (and the plain bar around them) are between them
  // (a ridge's rounded end can sit just inside it: the plain bar is the least striped column of
  // the next few, as the bar is a soft gradient and ridges and letters are stripes)
  const stripes = x => { let t = 0; for (let y = 0; y < h - 1; y++) t += Math.abs(skinLum(P(x, y)) - skinLum(P(x, y + 1))); return t; };
  const plainNext = (from, dir) => { let best = from + dir; for (let k = 1; k <= 4; k++) { const x = from + dir * k; if (x > x0 && x < x1 && stripes(x) < stripes(best)) best = x; } return best; };
  const Lr = edge(-1), Rr = edge(1), L = plainNext(Lr, 1), R = plainNext(Rr, -1);
  if (R - L < 8) return;
  // the bar's background: that plain column
  const bgX = stripes(L) <= stripes(R) ? L : R;
  const bgRow = []; for (let y = 0; y < h; y++) bgRow[y] = P(bgX, y);
  const bg = y => bgRow[y];
  // the letters: their colour (the commonest one that isn't background) and their rows
  const cn = {}; let top = h, bot = -1;
  for (let y = 0; y < h; y++) for (let x = L; x <= R; x++) {
    const v = P(x, y); if (near(v, bg(y))) continue;
    cn[v] = (cn[v] || 0) + 1; top = Math.min(top, y); bot = Math.max(bot, y);
  }
  if (bot < 0) return;
  const ink = +Object.entries(cn).sort((a, b) => b[1] - a[1] || skinLum(+b[0]) - skinLum(+a[0]))[0][0];
  const g = big.getContext('2d'), S = SK_UP;
  g.save(); g.scale(S, S);
  for (let y = 0; y < h; y++) { g.fillStyle = skinRGBA(bg(y)); g.fillRect(L, y0 + y, R - L + 1, 1); }
  const capH = bot - top + 1, cy = y0 + top + capH / 2;
  let size = capH / 0.7, spacing = capH * 0.18;
  g.font = `800 ${size}px "Segoe UI Variable Display","Segoe UI",Arial,sans-serif`;
  g.letterSpacing = spacing + 'px';
  const room = R - L - 2, wide = g.measureText(text).width;
  if (wide > room) { size *= room / wide; spacing *= room / wide; g.font = `800 ${size}px "Segoe UI Variable Display","Segoe UI",Arial,sans-serif`; g.letterSpacing = spacing + 'px'; }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const x = (L + R + 1) / 2 + spacing / 2;
  g.fillStyle = skinLum(ink) > 128 ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.25)';
  g.fillText(text, x + 0.35, cy + 0.45);
  g.fillStyle = skinRGBA(ink);
  g.fillText(text, x, cy + 0.1);
  g.restore();
}
function skinSmoothTitles(img, up) {
  const T = (bm, big, fn) => { if (bm && big) { try { fn(skinPixels(bm), big); } catch (e) { console.warn('smooth title:', e); } } };
  // main window: titlebar.bmp, active row at y 0 and inactive at y 15, starting at x 27
  T(img.titlebar, up.titlebar, (s, b) => {
    for (const y of [0, 15]) {
      skinTitleText(s, b, 27 + 20, 27 + 232, y, 14, 'WINAMP');
      for (const x of [6, 244, 254, 264]) skinVectorize(s, b, 27 + x, y + 3, 9, 9);
    }
  });
  // equalizer: eqmain.bmp, rows 134 and 149
  T(img.eqmain, up.eqmain, (s, b) => {
    for (const y of [134, 149]) {
      skinTitleText(s, b, 20, 240, y, 14, 'WINAMP EQUALIZER');
      for (const x of [254, 264]) skinVectorize(s, b, x, y + 3, 9, 9);
    }
  });
  // playlist: pledit.bmp, the title piece (26..125) and the right corner with the buttons
  T(img.pledit, up.pledit, (s, b) => {
    for (const y of [0, 21]) {
      skinTitleText(s, b, 26, 125, y, 20, 'WINAMP PLAYLIST');
      for (const x of [153 + 4, 153 + 14]) skinVectorize(s, b, x, y + 3, 9, 9);
    }
  });
}
async function skinSmoothImages(img) {
  const up = {}, url = {};
  for (const [k, bm] of Object.entries(img)) { try { up[k] = skinUpscale(bm); } catch {} }
  skinSmoothTitles(img, up);
  for (const k of Object.keys(up)) {
    try {
      url[k] = URL.createObjectURL(await new Promise(res => up[k].toBlob(res, 'image/png')));
    } catch {}
  }
  return { up, url };
}
// a picture in the CSS: the 4x one when Smooth edges is on (same size on screen), else the original
const skinCss = u => (SKIN.smooth ? `image-set(url(${u}) ${SK_UP}x)` : `url(${u})`);
// draw part of a skin picture (sizes in the skin's own pixels), from the 4x copy when there is one
function skinDraw(c, key, sx, sy, sw, sh, dx, dy, dw, dh) {
  const big = SKIN.smooth && SKIN.up[key], s = big ? SK_UP : 1;
  c.drawImage(big || SKIN.img[key], sx * s, sy * s, sw * s, sh * s, dx, dy, dw, dh);
}
function skinCut(bm, x, y, w, h) {
  if (!bm || x + w > bm.width || y + h > bm.height) return '';
  const big = SKIN.smooth && bm.__big, s = big ? SK_UP : 1;
  const c = document.createElement('canvas'); c.width = w * s; c.height = h * s;
  c.getContext('2d').drawImage(big || bm, x * s, y * s, w * s, h * s, 0, 0, w * s, h * s);
  return c.toDataURL();
}
function skinPixel(bm, x, y) {
  if (!bm || x >= bm.width || y >= bm.height) return '';
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const g = c.getContext('2d'); g.drawImage(bm, x, y, 1, 1, 0, 0, 1, 1);
  const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
  return `rgb(${r},${gg},${b})`;
}
// the colours in a part of a skin picture, most common first (["r,g,b", count])
function skinColors(bm, x, y, w, h) {
  if (!bm || x >= bm.width || y >= bm.height) return [];
  w = Math.min(w, bm.width - x); h = Math.min(h, bm.height - y);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(bm, x, y, w, h, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, n = {};
  for (let i = 0; i < d.length; i += 4) { const k = `${d[i]},${d[i + 1]},${d[i + 2]}`; n[k] = (n[k] || 0) + 1; }
  return Object.entries(n).sort((a, b) => b[1] - a[1]);
}
// the colour of the skin's own LCD letters (text.bmp): in its top row of letters the background is
// the most common colour, the letters the most common of the rest that stands apart from it (not a
// second background shade). Soranix draws the title on main.bmp's display, so it has to read there
// too: if it doesn't, another of text.bmp's colours, or green, white or black, that does.
function skinTextColor(bm, main) {
  const n = skinColors(bm, 0, 0, 155, 6);
  const rgb = ([k]) => `rgb(${k})`, rest = n.slice(1).map(rgb);
  // (no text.bmp, or one without letters: Soranix's green, checked the same way)
  let col = n.length ? rest.find(c => skinContrast(c, rgb(n[0])) >= 2) || rest[0] || '#00e000' : '#00e000';
  const under = skinColors(main, 111, 27, 154, 6)[0];
  if (under && !(skinContrast(col, rgb(under)) >= 2))
    col = [...rest, '#00e000', '#ffffff', '#000000'].find(c => skinContrast(c, rgb(under)) >= 3) || col;
  return col;
}

// how well two colours (#rrggbb or rgb()) stand apart: 1 = the same, 21 = black on white
function skinContrast(a, b) {
  const lum = c => {
    const v = /^#[0-9a-f]{6}/i.test(c) ? [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)) : (String(c).match(/\d+/g) || []).slice(0, 3).map(Number);
    const [R, G, B] = v.map(x => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    return v.length === 3 ? .2126 * R + .7152 * G + .0722 * B : NaN;
  };
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
// the search tab you're on (Songs / Artists...): in the skin's selection colour, or in the buttons'
// colours turned round when that is too close to the other tabs' colour; its text one that reads there
function skinTabOn(col) {
  const bg = !col.headBg || skinContrast(col.selBg, col.headBg) >= 1.25 ? col.selBg : col.btnText;
  const text = [col.itemFg, col.headBg, '#ffffff', '#000000'].find(t => t && skinContrast(t, bg) >= 3) || col.itemFg;
  return { tabOnBg: bg, tabOnText: text };
}

/* ---- wearing a skin */
async function skinApply(name) {
  const bytes = await window.desktop.skins('read', name);
  const files = await unzipSkin(bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes);
  if (!files['main.bmp']) throw new Error('this isn\'t a classic Winamp 2 skin (no main.bmp)');
  skinOff(true);
  smoothSet(false);
  const { img, url } = await skinLoadImages(files);
  // Smooth edges: the 4x pictures (the originals stay for colours read pixel by pixel)
  const smooth = skinSmoothWanted();
  let up = {}, url4 = {};
  if (smooth) ({ up, url: url4 } = await skinSmoothImages(img));
  for (const [k, big] of Object.entries(up)) img[k].__big = big;
  SKIN.smooth = smooth;
  const pl = skinIni(skinText(files['pledit.txt']));
  const gx = img.genex;
  const col = {
    text: skinTextColor(img.text, img.main) || '#00e000',
    plNormal: pl.normal || '#00ff00', plCurrent: pl.current || '#ffffff', plBg: pl.normalbg || '#000000', plSel: pl.selectedbg || '#0000c6',
    // genex.bmp: the colours of Winamp's general windows (media library) at fixed pixels
    itemBg: skinPixel(gx, 48, 0), itemFg: skinPixel(gx, 50, 0), winBg: skinPixel(gx, 52, 0), btnText: skinPixel(gx, 54, 0),
    winText: skinPixel(gx, 56, 0), divider: skinPixel(gx, 58, 0), selBg: skinPixel(gx, 60, 0), headBg: skinPixel(gx, 62, 0), headText: skinPixel(gx, 64, 0),
    scrollFg: skinPixel(gx, 74, 0), scrollBg: skinPixel(gx, 76, 0),
  };
  // without genex.bmp: the playlist's colours stand in
  if (!gx) Object.assign(col, { itemBg: col.plBg, itemFg: col.plNormal, winBg: col.plBg, btnText: col.plNormal, winText: col.plNormal, divider: col.plNormal, selBg: col.plSel, headBg: col.plBg, headText: col.plNormal, scrollFg: col.plNormal, scrollBg: col.plBg });
  // a skin's button text is meant for its own button picture; Soranix draws buttons in the list
  // header's colour, so text that can't be read on it becomes the header's own text colour (or white / black)
  if (col.headBg && !(skinContrast(col.btnText, col.headBg) >= 3))
    col.btnText = [col.headText, '#ffffff', '#000000'].find(t => t && skinContrast(t, col.headBg) >= 4.5) || col.headText;
  Object.assign(col, skinTabOn(col));
  const eq = img.eqmain;
  col.eqLine = skinPixel(eq, 115, 294 + 9) || '#f0d020';
  const g = img.gen, p = img.pledit;
  const cut = {
    // playlist frame (pledit.bmp): active (top row) and inactive pieces
    plTL: skinCut(p, 0, 0, 25, 20), plTitle: skinCut(p, 26, 0, 100, 20), plTop: skinCut(p, 127, 0, 25, 20), plTR: skinCut(p, 153, 0, 25, 20),
    plTLi: skinCut(p, 0, 21, 25, 20), plTitlei: skinCut(p, 26, 21, 100, 20), plTopi: skinCut(p, 127, 21, 25, 20), plTRi: skinCut(p, 153, 21, 25, 20),
    plL: skinCut(p, 0, 42, 12, 29), plR: skinCut(p, 31, 42, 20, 29), plBL: skinCut(p, 0, 72, 125, 38), plBR: skinCut(p, 126, 72, 150, 38), plB: skinCut(p, 179, 0, 25, 38),
    plThumb: skinCut(p, 52, 53, 8, 18), plThumbOn: skinCut(p, 61, 53, 8, 18),
    // general windows (gen.bmp)
    gTL: skinCut(g, 0, 0, 25, 20), gTLE: skinCut(g, 26, 0, 25, 20), gTC: skinCut(g, 52, 0, 25, 20), gTRE: skinCut(g, 78, 0, 25, 20), gTF: skinCut(g, 104, 0, 25, 20), gTR: skinCut(g, 130, 0, 25, 20),
    gTLi: skinCut(g, 0, 21, 25, 20), gTLEi: skinCut(g, 26, 21, 25, 20), gTCi: skinCut(g, 52, 21, 25, 20), gTREi: skinCut(g, 78, 21, 25, 20), gTFi: skinCut(g, 104, 21, 25, 20), gTRi: skinCut(g, 130, 21, 25, 20),
    gBL: skinCut(g, 0, 42, 125, 14), gBR: skinCut(g, 0, 57, 125, 14), gB: skinCut(g, 127, 72, 25, 14),
    gL: skinCut(g, 127, 42, 11, 29), gR: skinCut(g, 139, 42, 8, 29), gClose: skinCut(g, 148, 42, 9, 9),
  };
  Object.assign(SKIN, { on: true, name, img, url: { ...url, ...Object.fromEntries(Object.entries(url4).map(([k, u]) => [k + '@4x', u])) }, up, smooth, cut, colors: col, vis: skinVisColors(skinText(files['viscolor.txt'])) });
  const r = document.documentElement.style;
  for (const [k, u] of Object.entries(url)) r.setProperty('--sk-' + k, url4[k] ? skinCss(url4[k]) : `url(${u})`);
  for (const [k, u] of Object.entries(cut)) if (u) r.setProperty('--sc-' + k, smooth ? skinCss(u) : `url(${u})`);
  for (const [k, c] of Object.entries(col)) if (c) r.setProperty('--sk-c-' + k, c);
  let st = $('#skin-css'); if (!st) { st = document.createElement('style'); st.id = 'skin-css'; document.head.appendChild(st); }
  st.textContent = SKIN_CSS;
  document.body.classList.add('skinned');
  document.body.classList.toggle('sk-smooth', smooth);
  if (typeof smoothRedraw === 'function') smoothRedraw();   // (labels: a real font or pixel squares)
  document.body.classList.toggle('sk-gen', !!g && !!cut.gTL);
  document.body.classList.toggle('sk-pl', !!p && !!cut.plTL);
  document.body.classList.toggle('sk-eq', !!eq);
  document.body.classList.toggle('sk-ownlogo', !LS.get('skinBadge', false));
  skinRefresh();
  LS.set('skin', name);
  // the lyrics take the skin's colours too (unless another lyrics theme was picked)
  if (typeof setLyricsTheme === 'function') { const t = LS.get('lyrTheme', 'green'); setLyricsTheme(t === 'green' ? 'skin' : t, true); }
  if (typeof setChatTheme === 'function') { const t = LS.get('chatTheme') || LS.get('lyrTheme', 'green'); setChatTheme(t === 'green' ? 'skin' : t, true); }
}
// Settings > Soranix's logo on skins (off: the skin shows its own). Only the picture changes: a
// click in that corner still switches the music service
function setSkinBadge(on) {
  LS.set('skinBadge', on);
  document.body.classList.toggle('sk-ownlogo', SKIN.on && !on);
  showMsg(on ? 'LOGO: SORANIX' : "LOGO: THE SKIN'S OWN", 1500);
}
function skinOff(keepName) {
  if (!SKIN.on && !$('#skin-css')) return;
  for (const u of Object.values(SKIN.url)) URL.revokeObjectURL(u);
  const r = document.documentElement.style;
  for (const k of [...r]) if (k.startsWith('--sk-') || k.startsWith('--sc-')) r.removeProperty(k);
  $('#skin-css')?.remove();
  document.body.classList.remove('skinned', 'sk-gen', 'sk-pl', 'sk-eq', 'sk-smooth', 'sk-ownlogo');
  const wasSmooth = SKIN.smooth;
  Object.assign(SKIN, { on: false, name: '', img: {}, url: {}, up: {}, smooth: false, cut: {}, colors: {}, vis: [] });
  if (wasSmooth && !keepName) smoothRedraw();
  if (typeof setLyricsTheme === 'function' && LS.get('lyrTheme', 'green') === 'skin') setLyricsTheme('skin', true);   // (shows Default)
  if (typeof setChatTheme === 'function' && (LS.get('chatTheme') || LS.get('lyrTheme', 'green')) === 'skin') setChatTheme('skin', true);
  if (!keepName) { LS.set('skin', ''); skinRefresh(); }
}
// redraw what JavaScript draws (sliders, time, EQ curve)
function skinRefresh() {
  lastTimeKey = ''; try { drawTime(); } catch {}
  try { setVol(S.vol, true, true); } catch {}
  try { setBal(LS.get('bal', 0)); } catch {}
  try { eqDraw(); } catch {}
  try { updateSeek?.(); } catch {}
}
// slider backgrounds follow their value, as in Winamp (28 pictures each)
function skinSliders() {
  if (!SKIN.on) return;
  const vol = $('#vol'), bal = $('#bal');
  vol.style.backgroundPosition = `0 ${-15 * Math.round(S.vol / 100 * 27)}px`;
  bal.style.backgroundPosition = `-9px ${-15 * Math.round(Math.abs(LS.get('bal', 0)) / 100 * 27)}px`;
}
function skinEqSliders() {
  if (!SKIN.on) return;
  $$('#eqz-body .vs').forEach(s => {
    const i = +s.dataset.i, v = i < 0 ? EQS.pre : EQS.bands[i], n = Math.max(0, Math.min(27, Math.round((v + 12) / 24 * 27)));
    s.style.backgroundPosition = `${-(13 + (n % 14) * 15)}px ${-(164 + Math.floor(n / 14) * 65)}px`;
  });
}
// the time in the skin's digits (numbers.bmp, or nums_ex.bmp); false = no digits: Soranix's own
function skinTime(c, m, s, lit, minus) {
  const key = SKIN.img.nums_ex ? 'nums_ex' : 'numbers', bm = SKIN.img[key]; if (!SKIN.on || !bm) return false;
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  if (!lit) return true;   // (paused: blinks, like Winamp)
  const str = String(m).padStart(2, '0') + String(s).padStart(2, '0');
  [12, 24, 42, 54].forEach((x, i) => skinDraw(c, key, +str[i] * 9, 0, 9, 13, x, 1, 9, 13));
  if (minus) { if (SKIN.img.nums_ex) skinDraw(c, key, 99, 0, 9, 13, 0, 1, 9, 13); else skinDraw(c, key, 20, 6, 5, 1, 2, 7, 5, 1); }
  return true;
}
// the equalizer's curve, in the skin's colours over its graph
function skinEqCurve(c, W, H, pts) {
  if (!SKIN.on || !SKIN.img.eqmain) return false;
  c.clearRect(0, 0, W, H);
  skinDraw(c, 'eqmain', 0, 294, 113, 19, 0, 0, W, H);
  // preamp line
  const pre = Math.round((H - 2) * (12 - EQS.pre) / 24 + 1);
  skinDraw(c, 'eqmain', 0, 314, 113, 1, 0, pre, W, 1);
  for (let x = 0; x < W; x++) {
    let k = 0; while (k < 8 && pts[k + 1][0] < x) k++;
    const [x0, y0] = pts[k], [x1, y1] = pts[k + 1], t = Math.max(0, Math.min(1, (x - x0) / (x1 - x0))), sm = t * t * (3 - 2 * t);
    const yy = Math.max(0, Math.min(H - 1, Math.round(y0 + (y1 - y0) * sm)));
    // each height has its own colour in the skin (eqmain.bmp, a 1-pixel column)
    c.drawImage(SKIN.img.eqmain, 115, 294 + Math.min(18, yy), 1, 1, x, yy, 1, 1);
  }
  return true;
}

/* ---- main menu > Skins, and dropping a .wsz on Soranix */
let SKIN_LIST = [], SKIN_BUILTIN = [];
// the skin Soranix wears until you pick another (one of the skins that come with it)
const SKIN_DEFAULT = 'Classic.wsz';
async function skinItems() {
  try { SKIN_LIST = await window.desktop.skins('list'); } catch { SKIN_LIST = []; }
  try { SKIN_BUILTIN = await window.desktop.skins('builtin'); } catch { SKIN_BUILTIN = []; }
  const item = n => ({ label: n.replace(/\.(wsz|zip)$/i, '').replace(/_/g, ' '), check: SKIN.name === n, fn: () => skinUse(n) });
  const mine = SKIN_LIST.filter(n => !SKIN_BUILTIN.includes(n));
  return [
    { label: 'Soranix (no skin)', check: !SKIN.on && !SMOOTH.on, fn: () => { skinOff(); smoothSet(false); showMsg('SKIN: SORANIX', 1500); } },
    { label: 'Soranix Smooth', check: !SKIN.on && SMOOTH.on, fn: () => { skinOff(); smoothSet(true); showMsg('SKIN: SORANIX SMOOTH', 1500); } },
    // the classic one and its colours first, then the rest that come with Soranix
    ...SKIN_BUILTIN.filter(n => /^Classic\b/i.test(n)).sort((a, b) => (b === SKIN_DEFAULT) - (a === SKIN_DEFAULT)).map(item),
    ...SKIN_BUILTIN.filter(n => !/^Classic\b/i.test(n)).map(item),
    ...(mine.length ? ['-', ...mine.map(item)] : []),
    '-',
    { label: 'Smooth edges (no pixel stairs)', check: skinSmoothWanted(), fn: skinSmoothToggle },
    '-',
    { label: 'Get skins (Winamp Skin Museum)...', fn: () => window.open('https://skins.webamp.org/', '_blank') },
    { label: 'Load a skin file (.wsz)...', fn: skinPickFile },
    { label: 'Open the skins folder', fn: () => window.desktop.skins('folder') },
    SKIN.on && SKIN_LIST.includes(SKIN.name) && { label: `Remove "${SKIN.name.replace(/\.(wsz|zip)$/i, '')}"...`, fn: skinRemove },
  ].filter(Boolean);
}
async function skinSmoothToggle() {
  const on = !skinSmoothWanted();
  LS.set('skinSmooth', on);
  if (SKIN.on) await skinUse(SKIN.name);
  showMsg(on ? 'SKIN: SMOOTH EDGES ON' : 'SKIN: SMOOTH EDGES OFF', 1800);
}
async function skinUse(n) {
  try { await skinApply(n); showMsg('SKIN: ' + n.replace(/\.(wsz|zip)$/i, '').replace(/_/g, ' ').toUpperCase(), 2000); }
  catch (e) { skinOff(); winAlert('This skin could not be used: ' + e.message, { title: 'SKIN' }); }
}
async function skinAdd(file) {
  if (!/\.(wsz|zip)$/i.test(file.name)) return showMsg('NOT A SKIN (.WSZ) FILE', 2500);
  try { const n = await window.desktop.skins('add', file.name, new Uint8Array(await file.arrayBuffer())); await skinUse(n); }
  catch (e) { winAlert('This skin could not be added: ' + e.message, { title: 'SKIN' }); }
}
function skinPickFile() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.wsz,.zip';
  i.onchange = () => i.files[0] && skinAdd(i.files[0]); i.click();
}
async function skinRemove() {
  const n = SKIN.name; if (!n) return;
  if (!await winConfirm(`Remove the skin "${n}" from Soranix's skins folder?`, { title: 'SKIN', ok: 'Remove' })) return;
  skinOff(); await window.desktop.skins('remove', n).catch(() => {}); showMsg('SKIN REMOVED', 1500);
}
function skinStart() {
  if (!window.desktop?.skins) return;
  // a .wsz dropped on Soranix: installed and worn
  addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', e => {
    const f = [...(e.dataTransfer?.files || [])].find(f => /\.(wsz|zip)$/i.test(f.name)); if (!f) return;
    e.preventDefault(); e.stopPropagation(); skinAdd(f);
  }, true);
  // (the windows stay hidden until it's on: no flash of Soranix's own look on start or when
  // switching service, which restarts the page)
  // Soranix wears the Classic skin by default (once for everyone; "Soranix (no skin)" in
  // Skins still takes it off, and that choice stays)
  if (!LS.get('skinDefV1')) { LS.set('skinDefV1', true); if (!LS.get('skin', '')) LS.set('skin', SKIN_DEFAULT); }
  // Soranix Smooth (no .wsz worn): on before the windows show
  if (!LS.get('skin', '') && LS.get('theme', '') === 'smooth') smoothSet(true, false);
  const n = LS.get('skin', ''); if (n) SKIN.ready = skinApply(n).catch(e => { console.warn('skin:', e); window.__skinErr = String(e?.stack || e); skinOff(); });
}

/* ---- the skin's look. Positions are Winamp 2's (the body starts under the 14 px title bar). */
const SKIN_CSS = `
body.skinned .classic .zoom, body.skinned .classic .title, body.skinned .classic .body{image-rendering:pixelated}
body.skinned.sk-smooth .classic .zoom, body.skinned.sk-smooth .classic .title, body.skinned.sk-smooth .classic .body, body.skinned.sk-smooth canvas, body.skinned.sk-smooth .win{image-rendering:auto}
/* ===== main window (main.bmp, titlebar.bmp, cbuttons.bmp...) ===== */
body.skinned #w-main:not(.minibar):not(.shaded) .zoom{background:var(--sk-main) 0 0 no-repeat;border:none;box-shadow:none;height:116px}
body.skinned #w-main:not(.minibar) .title{position:relative;padding:0;background:var(--sk-titlebar) -27px 0 no-repeat}
body.skinned #w-main:not(.active):not(.minibar) .title{background-position:-27px -15px}
body.skinned #w-main.shaded .title{background-position:-27px -29px}
body.skinned #w-main:not(.active).shaded .title{background-position:-27px -42px}
body.skinned #w-main:not(.minibar) .title .ridge, body.skinned #w-main:not(.minibar) .title .tname{visibility:hidden}
body.skinned #w-main:not(.minibar) .tbtn{position:absolute;top:3px;background:none;border:none;box-shadow:none;color:transparent}
body.skinned #w-main .tbtn[data-act=menu]{left:6px} body.skinned #w-main .tbtn[data-act=menu]:active{background:var(--sk-titlebar) 0 -9px}
body.skinned #w-main .tbtn[data-act=minimize]{left:244px} body.skinned #w-main .tbtn[data-act=minimize]:active{background:var(--sk-titlebar) -9px -9px}
body.skinned #w-main .tbtn[data-act=shade]{left:254px} body.skinned #w-main .tbtn[data-act=shade]:active{background:var(--sk-titlebar) 0 -27px}
body.skinned #w-main .tbtn[data-act=close]{left:264px} body.skinned #w-main .tbtn[data-act=close]:active{background:var(--sk-titlebar) -18px -9px}
body.skinned #w-main .tbtn[data-act=mini]{left:234px;width:9px;opacity:0}
body.skinned #w-main .main-body{height:102px;background:none}
body.skinned #w-main .lcd{background:none;box-shadow:none;border:none}
body.skinned #w-main .clutter{left:1px;top:0;height:43px;background:var(--sk-titlebar) -304px 0 no-repeat;box-shadow:none;border:none}
body.skinned #w-main .clutter i{color:transparent}
/* each letter at its own spot; lit while it's on (A: always on top, D: double size) or pressed,
   from the skin's lit letters (titlebar.bmp, the staircase under the bar) */
body.skinned #w-main .clutter{display:block}
body.skinned #w-main .clutter i{position:absolute;left:0;width:8px;transform:none!important}
body.skinned #w-main .clutter i[data-cl=o]{top:3px;height:8px} body.skinned #w-main .clutter i[data-cl=a]{top:11px;height:7px}
body.skinned #w-main .clutter i[data-cl=i]{top:18px;height:7px} body.skinned #w-main .clutter i[data-cl=d]{top:25px;height:8px}
body.skinned #w-main .clutter i[data-cl=v]{top:33px;height:7px}
body.skinned #w-main .clutter i[data-cl=o]:active{background:var(--sk-titlebar) -304px -47px}
body.skinned #w-main .clutter i[data-cl=a].on,body.skinned #w-main .clutter i[data-cl=a]:active{background:var(--sk-titlebar) -312px -55px}
body.skinned #w-main .clutter i[data-cl=i]:active{background:var(--sk-titlebar) -320px -62px}
body.skinned #w-main .clutter i[data-cl=d].on,body.skinned #w-main .clutter i[data-cl=d]:active{background:var(--sk-titlebar) -328px -69px}
body.skinned #w-main .clutter i[data-cl=v]:active{background:var(--sk-titlebar) -336px -77px}
body.skinned #w-main .playstate{left:17px;top:6px;width:9px;height:9px;border:none;background:var(--sk-playpaus) 0 0 no-repeat}
body.skinned #w-main .playstate.paused{background-position:-9px 0}
body.skinned #w-main .playstate.stopped{background-position:-18px 0}
body.skinned #w-main .marquee{background:none;box-shadow:none;border:none;color:var(--sk-c-text);top:10px}
body.skinned #w-main .marquee *{color:var(--sk-c-text);fill:var(--sk-c-text)}
body.skinned #w-main .lcdbox{background:none;box-shadow:none;border:none;color:var(--sk-c-text);top:28px}
body.skinned #w-main .lcdbox *{fill:var(--sk-c-text)}
body.skinned #w-main #kbps{left:111px;width:15px;padding:0} body.skinned #w-main #khz{left:156px;width:10px;padding:0}
body.skinned #w-main .lbl{visibility:hidden}
body.skinned #w-main .ind{color:transparent;top:27px;height:12px;background:var(--sk-monoster) no-repeat}
body.skinned #w-main .ind *{visibility:hidden}
body.skinned #w-main #ind-stereo{left:239px;width:29px;background-position:0 -12px} body.skinned #w-main #ind-stereo.on{background-position:0 0}
body.skinned #w-main #ind-mono{left:212px;width:27px;background-position:-29px -12px} body.skinned #w-main #ind-mono.on{background-position:-29px 0}
body.skinned #w-main .hslider{border:none;box-shadow:none}
body.skinned #w-main .hslider::before{display:none}
body.skinned #w-main #vol{left:107px;top:43px;width:68px;height:13px;background:var(--sk-volume) 0 0 no-repeat}
body.skinned #w-main #bal{left:177px;top:43px;width:38px;height:13px;background:var(--sk-balance) -9px 0 no-repeat}
body.skinned #w-main #vol .hthumb{top:1px;border:none;box-shadow:none;background:var(--sk-volume) -15px -422px no-repeat}
body.skinned #w-main #vol .hthumb:active{background-position:0 -422px}
body.skinned #w-main #bal .hthumb{top:1px;border:none;box-shadow:none;background:var(--sk-balance) -15px -422px no-repeat}
body.skinned #w-main #bal .hthumb:active{background-position:0 -422px}
body.skinned #w-main .hthumb::after,body.skinned #w-main .posthumb::after{display:none}
body.skinned #w-main .posbar{left:16px;top:58px;width:248px;height:10px;border:none;box-shadow:none;background:var(--sk-posbar) 0 0 no-repeat}
body.skinned #w-main .posthumb{top:0;height:10px;border:none;box-shadow:none;background:var(--sk-posbar) -248px 0 no-repeat}
body.skinned #w-main .posthumb:active{background-position:-278px 0}
body.skinned #w-main .tb{border:none;box-shadow:none;background:var(--sk-cbuttons) no-repeat}
body.skinned #w-main .tb svg{display:none}
body.skinned #w-main #b-prev{left:16px;top:74px;background-position:0 0} body.skinned #w-main #b-prev:active{background-position:0 -18px}
body.skinned #w-main #b-play{left:39px;top:74px;background-position:-23px 0} body.skinned #w-main #b-play:active{background-position:-23px -18px}
body.skinned #w-main #b-pause{left:62px;top:74px;background-position:-46px 0} body.skinned #w-main #b-pause:active{background-position:-46px -18px}
body.skinned #w-main #b-stop{left:85px;top:74px;background-position:-69px 0} body.skinned #w-main #b-stop:active{background-position:-69px -18px}
body.skinned #w-main #b-next{left:108px;top:74px;width:22px;background-position:-92px 0} body.skinned #w-main #b-next:active{background-position:-92px -18px}
body.skinned #w-main #b-eject{left:136px;top:75px;width:22px;height:16px;background-position:-114px 0} body.skinned #w-main #b-eject:active{background-position:-114px -16px}
body.skinned #w-main .led-btn{border:none;box-shadow:none;padding:0;background:var(--sk-shufrep) no-repeat}
body.skinned #w-main .led-btn > *{visibility:hidden}
body.skinned #w-main #tog-shuf{left:164px;top:75px;width:47px;height:15px;background-position:-28px 0}
body.skinned #w-main #tog-shuf:active{background-position:-28px -15px}
body.skinned #w-main #tog-shuf.on{background-position:-28px -30px} body.skinned #w-main #tog-shuf.on:active{background-position:-28px -45px}
body.skinned #w-main #tog-rep{left:210px;top:75px;width:28px;height:15px;background-position:0 0}
body.skinned #w-main #tog-rep:active{background-position:0 -15px}
body.skinned #w-main #tog-rep.on{background-position:0 -30px} body.skinned #w-main #tog-rep.on:active{background-position:0 -45px}
body.skinned #w-main #tog-eqz{left:219px;top:44px;width:23px;height:12px;background-position:0 -61px}
body.skinned #w-main #tog-eqz:active{background-position:-46px -61px}
body.skinned #w-main #tog-eqz.on{background-position:0 -73px} body.skinned #w-main #tog-eqz.on:active{background-position:-46px -73px}
body.skinned #w-main #tog-pl{left:242px;top:44px;width:23px;height:12px;background-position:-23px -61px}
body.skinned #w-main #tog-pl:active{background-position:-69px -61px}
body.skinned #w-main #tog-pl.on{background-position:-23px -73px} body.skinned #w-main #tog-pl.on:active{background-position:-69px -73px}
/* mini mode: the skin's own windowshade bar (titlebar.bmp 27,29; inactive 27,42), one 14px strip.
   Soranix's mini controls sit on the skin's pictures: song + time in its black display, the five
   small buttons, the position slot (thumb: titlebar.bmp 20,36); the shade button goes back to the
   full player. The volume has no place in it (the mouse wheel still sets it). */
body.skinned #w-main.minibar .zoom{border:none;box-shadow:none;background:none;height:14px}
body.skinned #w-main.minibar .title{position:relative;padding:0;background:var(--sk-titlebar) -27px -29px no-repeat}
body.skinned #w-main.minibar:not(.active) .title{background-position:-27px -42px}
body.skinned #w-main.minibar .title .ridge,body.skinned #w-main.minibar .title .tname{visibility:hidden}
body.skinned #w-main.minibar .tbtn{position:absolute;top:3px;background:none;border:none;box-shadow:none;color:transparent}
body.skinned #w-main.minibar .tbtn[data-act=shade]{display:none}
body.skinned #w-main.minibar .tbtn[data-act=mini]{left:254px;opacity:1}
body.skinned #w-main.minibar .tbtn[data-act=mini]:active{background:var(--sk-titlebar) -9px -27px}
body.skinned #w-main.minibar .mini-body{position:absolute;left:0;top:0;width:275px;height:14px;pointer-events:none}
body.skinned #w-main.minibar .mini-body > *{pointer-events:auto}
body.skinned #w-main.minibar .mini-marq{left:80px;top:3px;width:46px;height:8px;background:none}
body.skinned #w-main.minibar .mini-marq span{top:1px;color:var(--sk-c-text);fill:var(--sk-c-text)}
body.skinned #w-main.minibar .mini-marq span.pxfallback{top:0;font-size:7px;line-height:8px}
body.skinned #w-main.minibar .mini-time{left:128px;top:3px;width:30px;height:8px;padding-top:1px;color:var(--sk-c-text);
  background:var(--sk-titlebar) -125px -32px no-repeat}   /* (a blank piece of the same display, over the skin's own colon) */
body.skinned #w-main.minibar .mini-time *{fill:var(--sk-c-text)}
body.skinned #w-main.minibar .mb{top:2px;height:10px;border:none;background:none}
body.skinned #w-main.minibar .mb svg{display:none}
body.skinned #w-main.minibar .mb:active{background:#fff3}
body.skinned #w-main.minibar .mb[data-m=prev]{left:167px;width:9px} body.skinned #w-main.minibar .mb[data-m=play]{left:177px;width:9px}
body.skinned #w-main.minibar .mb[data-m=pause]{left:187px;width:8px} body.skinned #w-main.minibar .mb[data-m=stop]{left:196px;width:8px}
body.skinned #w-main.minibar .mb[data-m=next]{left:205px;width:9px}
body.skinned #w-main.minibar .mini-vol{display:none}
body.skinned #w-main.minibar .mini-seek{left:226px;top:4px;right:auto;bottom:auto;width:17px;height:7px;background:none}
body.skinned #w-main.minibar .mini-seek i{background:none;min-width:3px}
body.skinned #w-main.minibar .mini-seek i::after{content:"";position:absolute;right:0;top:0;width:3px;height:7px;background:var(--sk-titlebar) -20px -36px no-repeat}
/* (Soranix's own Up Next and Discord buttons are in the library's header, in the skin's colours) */
/* the service badge (click: switch Spotify / YouTube Music / SoundCloud / Local) is the skin's
   own logo, or Soranix's in the service's colour drawn over it (Settings > Soranix's logo on skins) */
body.skinned #w-main .badge{left:247px;top:73px}
body.skinned #w-main .badge::after{display:none}
body.skinned.sk-ownlogo #w-main #acct.badge{background:none!important;filter:none}
/* ===== equalizer (eqmain.bmp) ===== */
body.skinned.sk-eq #w-eqz:not(.shaded) .zoom{background:var(--sk-eqmain) 0 0 no-repeat;border:none;box-shadow:none;height:116px}
body.skinned.sk-eq #w-eqz .title{position:relative;padding:0;background:var(--sk-eqmain) 0 -134px no-repeat}
body.skinned.sk-eq #w-eqz:not(.active) .title{background-position:0 -149px}
body.skinned.sk-eq #w-eqz .title .ridge,body.skinned.sk-eq #w-eqz .title .tname{visibility:hidden}
body.skinned.sk-eq #w-eqz .tbtn{position:absolute;top:3px;background:none;border:none;box-shadow:none;color:transparent}
body.skinned.sk-eq #w-eqz .tbtn[data-act=shade]{left:254px}
body.skinned.sk-eq #w-eqz .tbtn[data-act=close]{left:264px} body.skinned.sk-eq #w-eqz .tbtn[data-act=close]:active{background:var(--sk-eqmain) 0 -125px}
body.skinned.sk-eq #w-eqz .eq-body{background:none}
body.skinned.sk-eq #w-eqz .eqguides,body.skinned.sk-eq #w-eqz .db,body.skinned.sk-eq #w-eqz .eqlbl{visibility:hidden}
body.skinned.sk-eq #w-eqz .led-btn,body.skinned.sk-eq #w-eqz .plain-btn{border:none;box-shadow:none;padding:0;background-color:transparent;background-image:var(--sk-eqmain);background-repeat:no-repeat}
/* (picture and repeat only: each button's own rule below sets where in eqmain.bmp it is) */
body.skinned.sk-eq #w-eqz .led-btn > *,body.skinned.sk-eq #w-eqz .plain-btn > *{visibility:hidden}
body.skinned.sk-eq #eq-on{left:14px;top:4px;width:26px;height:12px;background-position:-10px -119px}
body.skinned.sk-eq #eq-on:active{background-position:-128px -119px}
body.skinned.sk-eq #eq-on.on{background-position:-69px -119px} body.skinned.sk-eq #eq-on.on:active{background-position:-187px -119px}
body.skinned.sk-eq #eq-auto{left:40px;top:4px;width:32px;height:12px;background-position:-36px -119px}
body.skinned.sk-eq #eq-auto:active{background-position:-154px -119px}
body.skinned.sk-eq #eq-auto.on{background-position:-95px -119px} body.skinned.sk-eq #eq-auto.on:active{background-position:-213px -119px}
body.skinned.sk-eq #eq-presets{left:217px;top:4px;width:44px;height:12px;background-position:-224px -164px}
body.skinned.sk-eq #eq-presets:active{background-position:-224px -176px}
body.skinned.sk-eq #eqcv{left:86px;top:3px;border:none;box-shadow:none;background:none}
body.skinned.sk-eq #w-eqz .vs{top:24px;width:14px;height:63px;background:var(--sk-eqmain) -13px -164px no-repeat}
body.skinned.sk-eq #w-eqz .vs::before{display:none}
body.skinned.sk-eq #w-eqz .vthumb{left:1px;width:11px;height:11px;border:none;box-shadow:none;background:var(--sk-eqmain) 0 -164px no-repeat}
body.skinned.sk-eq #w-eqz .vthumb::after{display:none}
body.skinned.sk-eq #w-eqz .vs:active .vthumb{background-position:0 -176px}
/* ===== playlist (pledit.bmp, pledit.txt) ===== */
body.skinned.sk-pl #w-pl .zoom{border:none;box-shadow:none;background:none}
body.skinned.sk-pl #w-pl .title{height:20px;padding:0;position:relative;
  background:var(--sc-plTL) left top no-repeat,var(--sc-plTR) right top no-repeat,var(--sc-plTitle) center top no-repeat,var(--sc-plTop) 0 0 repeat-x}
body.skinned.sk-pl #w-pl:not(.active) .title{background:var(--sc-plTLi) left top no-repeat,var(--sc-plTRi) right top no-repeat,var(--sc-plTitlei) center top no-repeat,var(--sc-plTopi) 0 0 repeat-x}
body.skinned.sk-pl #w-pl .title .ridge,body.skinned.sk-pl #w-pl .title .tname{visibility:hidden}
body.skinned.sk-pl #w-pl .tbtn{position:absolute;top:3px;background:none;border:none;box-shadow:none;color:transparent}
body.skinned.sk-pl #w-pl .tbtn[data-act=shade]{right:12px} body.skinned.sk-pl #w-pl .tbtn[data-act=close]{right:2px}
body.skinned.sk-pl #w-pl .pl-body{padding:0 20px 0 12px;background:var(--sc-plL) left top repeat-y,var(--sc-plR) right top repeat-y}
body.skinned.sk-pl #w-pl .pllist{background:var(--sk-c-plBg);color:var(--sk-c-plNormal);border:none;box-shadow:none;margin-right:-15px;
  scrollbar-color:var(--sk-c-plNormal) transparent}
body.skinned.sk-pl #w-pl .pllist::-webkit-scrollbar{width:8px}
body.skinned.sk-pl #w-pl .pllist::-webkit-scrollbar-track{background:transparent}
body.skinned.sk-pl #w-pl .pllist::-webkit-scrollbar-thumb{background:var(--sc-plThumb) center/8px 18px no-repeat;border:none;min-height:18px}
body.skinned.sk-pl #w-pl .plrow.sel{background:var(--sk-c-plSel)}
body.skinned.sk-pl #w-pl .plrow.cur{color:var(--sk-c-plCurrent)}
body.skinned.sk-pl #w-pl .plempty{color:var(--sk-c-plNormal)}
body.skinned.sk-pl #w-pl .plfoot{position:relative;border:none;margin:0 -20px 0 -12px;padding:0;
  background:var(--sc-plBL) left top no-repeat,var(--sc-plBR) right top no-repeat,var(--sc-plB) 0 0 repeat-x}
body.skinned.sk-pl #w-pl .plfoot > *{position:absolute}
body.skinned.sk-pl #w-pl .pb{border:none;box-shadow:none;background:none;color:transparent;width:22px;height:18px;top:10px}
body.skinned.sk-pl #w-pl .pb *{visibility:hidden}
body.skinned.sk-pl #w-pl .pb:active{background:#fff2}
body.skinned.sk-pl #pl-add{left:14px} body.skinned.sk-pl #pl-rem{left:43px} body.skinned.sk-pl #pl-sel{left:72px} body.skinned.sk-pl #pl-misc{left:101px}
body.skinned.sk-pl #pl-list{right:22px;left:auto}
/* (My lists has no picture in a skin: it's in the List menu) */
body.skinned.sk-pl #pl-my{display:none}
body.skinned.sk-pl #w-pl .plmid{right:0;top:0;width:150px;height:38px}
body.skinned.sk-pl #w-pl .pltime{position:absolute;left:7px;top:10px;color:var(--sk-c-text);background:none;border:none;box-shadow:none;font:7px/6px var(--mono)}
body.skinned.sk-pl #w-pl .mini{position:absolute;left:3px;top:22px;width:60px;height:10px;background:none;border:none}
body.skinned.sk-pl #w-pl .mini span{opacity:0}
body.skinned.sk-pl #plcur{right:40px;left:auto;top:23px;color:var(--sk-c-text);background:none;border:none;box-shadow:none;font:7px/6px var(--mono)}
/* ===== every other window (pop-ups too): the skin's general frame (gen.bmp) and colours (genex.bmp) ===== */
body.skinned.sk-gen :is(.win.lib,.win.dlg),body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .zoom{border:none;box-shadow:0 6px 24px #0008;
  background:var(--sc-gBL) left bottom no-repeat,var(--sc-gBR) right bottom no-repeat,var(--sc-gB) 0 100% repeat-x,
    var(--sc-gL) left top repeat-y,var(--sc-gR) right top repeat-y,var(--sk-c-winBg);padding:0 8px 14px 11px}
body.skinned.sk-gen :is(.win.lib,.win.dlg) > .title,body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .title{height:20px;margin:0 -8px 0 -11px;padding:0 6px 0 25px;position:relative;
  background:var(--sc-gTL) left top no-repeat,var(--sc-gTR) right top no-repeat,var(--sc-gTF) 0 0 repeat-x}
body.skinned.sk-gen :is(.win.lib,.win.dlg):not(.active) > .title,body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz):not(.active) .title{
  background:var(--sc-gTLi) left top no-repeat,var(--sc-gTRi) right top no-repeat,var(--sc-gTFi) 0 0 repeat-x}
body.skinned.sk-gen :is(.win.lib,.win.dlg) > .title .ridge,body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .title .ridge{visibility:hidden}
body.skinned.sk-gen :is(.win.lib,.win.dlg) > .title .tname,body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .title .tname{flex:none;margin:auto;padding:0 25px;color:var(--sk-c-winText);
  background:var(--sc-gTLE) left top no-repeat,var(--sc-gTRE) right top no-repeat,var(--sc-gTC) 0 0 repeat-x;height:20px;line-height:20px;font:bold 8px/20px var(--font)}
body.skinned.sk-gen :is(.win.lib,.win.dlg) > .title .tbtn,body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .title .tbtn{position:absolute;top:4px;background:none;border:none;box-shadow:none;color:transparent;width:9px;height:9px}
body.skinned.sk-gen :is(.win.lib,.win.dlg) > .title .tbtn[data-act=close],body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .title .tbtn[data-act=close]{right:3px}
body.skinned.sk-gen :is(.win.lib,.win.dlg) > .title .tbtn[data-act=close]:active,body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .title .tbtn[data-act=close]:active{background:var(--sc-gClose)}
body.skinned.sk-gen :is(.win.lib,.win.dlg) > .title .tbtn:not([data-act=close]),body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .title .tbtn:not([data-act=close]){right:14px;opacity:.4}
body.skinned.sk-gen .classic:is(#w-eq,#w-qu,#w-vz) .body{background:none}
/* colours inside: lists, tables, buttons, boxes */
body.skinned :is(.win.lib,.win.dlg),body.skinned :is(.win.lib,.win.dlg) .body{color:var(--sk-c-winText)}
body.skinned .tree,body.skinned .tablewrap,body.skinned .treehead,body.skinned .upn-list,body.skinned .lyr-body .lyr-text,body.skinned .chat-body:not([class*="lyrth-"]) .chat-log,body.skinned .chat-body.lyrth-green .chat-log{background:var(--sk-c-itemBg);color:var(--sk-c-itemFg);border-color:var(--sk-c-divider)}
body.skinned .chat-body:not([class*="lyrth-"]) .chat-topic,body.skinned .chat-body.lyrth-green .chat-topic{background:var(--sk-c-headBg);color:var(--sk-c-headText);border-color:var(--sk-c-divider)}
body.skinned .grid{color:var(--sk-c-itemFg)}
body.skinned .grid th{background:var(--sk-c-headBg);color:var(--sk-c-headText);border-color:var(--sk-c-divider)}
body.skinned .grid tr.sel td,body.skinned .tree .node.sel{background:var(--sk-c-selBg);color:var(--sk-c-itemFg)}
body.skinned .tree .node:hover{background:color-mix(in srgb,var(--sk-c-selBg) 40%,transparent)}
body.skinned .tree .grp{color:var(--sk-c-itemFg)}
body.skinned .viewhead,body.skinned .viewhead .sub{color:var(--sk-c-winText)}
body.skinned :is(.win.lib,.win.dlg) .btn,body.skinned .classic:is(#w-eq,#w-qu,#w-vz) .pb{background:var(--sk-c-headBg);color:var(--sk-c-btnText);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .win.lib .tabs .btn.on{background:var(--sk-c-tabOnBg);color:var(--sk-c-tabOnText);border-color:var(--sk-c-tabOnText)}
body.skinned :is(.win.lib,.win.dlg) input{background:var(--sk-c-itemBg);color:var(--sk-c-itemFg);border-color:var(--sk-c-divider)}
body.skinned :is(.win.lib,.win.dlg) ::-webkit-scrollbar-thumb{background:var(--sk-c-scrollFg)}
body.skinned :is(.win.lib,.win.dlg) ::-webkit-scrollbar-track{background:var(--sk-c-scrollBg)}
/* pop-ups (Search lyrics, Edit playlist, messages...): the same frame; their close button is data-x */
body.skinned.sk-gen .win.dlg > .title .tbtn[data-x]{right:3px;opacity:1}
body.skinned.sk-gen .win.dlg > .title .tbtn[data-x]:active{background:var(--sc-gClose)}
body.skinned .win.dlg{background-color:var(--sk-c-winBg);color:var(--sk-c-winText)}
body.skinned .dlg-f,body.skinned .dlg-note,body.skinned .lyrs-for,body.skinned .svc-remember{color:var(--sk-c-winText)}
body.skinned .dlg-msg,body.skinned .lyrs-list{background:var(--sk-c-itemBg);color:var(--sk-c-itemFg);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .win.dlg .btn:not(.yellow){background:var(--sk-c-headBg);color:var(--sk-c-btnText);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .win.dlg .btn:not(.yellow):active{filter:brightness(1.3)}
body.skinned .win.dlg .btn.yellow{background:var(--sk-c-selBg);color:var(--sk-c-itemFg);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .win.dlg .lyru-text{background:var(--sk-c-itemBg);color:var(--sk-c-itemFg);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .win.dlg input:not([type]){background:var(--sk-c-itemBg);color:var(--sk-c-itemFg);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .win.dlg input:not([type]):focus{box-shadow:inset 0 0 0 1px var(--sk-c-selBg)}
body.skinned .lyrs-row{color:var(--sk-c-itemFg);border-bottom-color:color-mix(in srgb,var(--sk-c-divider) 50%,transparent)}
body.skinned .lyrs-row:hover,body.skinned .lyrs-row:focus{background:color-mix(in srgb,var(--sk-c-selBg) 45%,transparent)}
body.skinned .lyrs-row.on{background:var(--sk-c-selBg)}
body.skinned .lyrs-a,body.skinned .lyrs-d,body.skinned .lyrs-k,body.skinned .lyrs-msg{color:color-mix(in srgb,var(--sk-c-itemFg) 75%,var(--sk-c-itemBg))}
body.skinned .lyrs-k.synced{color:var(--sk-c-itemFg)}
body.skinned .lyrs-list::-webkit-scrollbar-thumb,body.skinned .dlg-msg::-webkit-scrollbar-thumb{background:var(--sk-c-scrollFg)}
body.skinned .lyrs-list::-webkit-scrollbar-track,body.skinned .dlg-msg::-webkit-scrollbar-track{background:var(--sk-c-scrollBg)}
body.skinned .lyrs-list,body.skinned .dlg-msg{scrollbar-color:var(--sk-c-scrollFg) var(--sk-c-scrollBg)}
/* About Soranix: tabs and boxes in the skin's colours */
body.skinned .about-tab{background:var(--sk-c-headBg);color:var(--sk-c-btnText);border-color:var(--sk-c-divider)}
body.skinned .about-tab.on{background:var(--sk-c-selBg);color:var(--sk-c-itemFg)}
body.skinned .about-box{background:var(--sk-c-itemBg);color:var(--sk-c-itemFg);border-color:var(--sk-c-divider);box-shadow:none;scrollbar-color:var(--sk-c-scrollFg) var(--sk-c-scrollBg)}
body.skinned .about-box h4,body.skinned .about-ver,body.skinned .about-keys tr.kh td{color:var(--sk-c-winText)}
body.skinned .about-keys td:first-child,body.skinned .about-box code{color:var(--sk-c-itemFg)}
body.skinned .about-date{color:var(--sk-c-winText)}
body.skinned .mdg-status,body.skinned .mdg-row.have .lyrs-t{color:var(--sk-c-winText)}
/* lyrics, Skin theme: the skin's playlist colours (pledit.txt): its background, its normal text,
   the playing line in its "current" colour */
body.skinned .lyrth-skin .lyr-text{background:var(--sk-c-plBg);border-color:#000;scrollbar-color:var(--sk-c-plNormal) var(--sk-c-plBg)}
body.skinned .lyrth-skin .lyr-line{color:var(--sk-c-plNormal);opacity:.7}
body.skinned .lyrth-skin .lyr-line.past{color:var(--sk-c-plNormal);opacity:.4}
body.skinned .lyrth-skin .lyr-line.next{color:var(--sk-c-plNormal);opacity:.9}
body.skinned .lyrth-skin .lyr-line:hover{color:var(--sk-c-plCurrent);opacity:1}
body.skinned .lyrth-skin .lyr-line.on span,body.skinned .lyrth-skin .lyr-line.on.words > span,body.skinned .lyrth-skin .lyr-line.on.words .w,body.skinned .lyrth-skin .lyr-line.on.words .w.ar{
  color:var(--sk-c-plCurrent);background:none;filter:none;text-shadow:0 0 6px color-mix(in srgb,var(--sk-c-plCurrent) 35%,transparent)}
body.skinned .lyrth-skin .lyr-plain{color:var(--sk-c-plNormal)}
body.skinned .lyrth-skin .lyr-msg{color:color-mix(in srgb,var(--sk-c-plNormal) 70%,var(--sk-c-plBg))}
body.skinned .lyr-song{color:var(--sk-c-winText)}
body.skinned .lyr-src{color:color-mix(in srgb,var(--sk-c-winText) 70%,transparent)}
body.skinned .lcdtag{background:var(--sk-c-plBg);color:var(--sk-c-plNormal);box-shadow:none;border-color:#000}
/* Up Next / Discord in the library header: the skin's button colours, its text colour for the light */
body.skinned .th-tog i{background:var(--sk-c-itemBg);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .th-tog.on i{background:var(--sk-c-itemFg);box-shadow:0 0 3px var(--sk-c-itemFg)}
/* Now Playing's Cover art / Lyrics / Video / Comments switches and the download icon: the skin's buttons too */
body.skinned .npbtn{background:var(--sk-c-headBg);color:var(--sk-c-btnText);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .npbtn:active{background:var(--sk-c-selBg)}
body.skinned .npbtn i{background:var(--sk-c-itemBg);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .npbtn.on i{background:var(--sk-c-itemFg);box-shadow:0 0 3px var(--sk-c-itemFg)}
body.skinned .np-dl{background:var(--sk-c-headBg);color:var(--sk-c-btnText);border-color:var(--sk-c-divider);box-shadow:none}
body.skinned .np-dl:hover{color:var(--sk-c-itemFg)}
body.skinned .np-dl:active{background:var(--sk-c-selBg)}
/* MilkDrop fullscreen: no skin frame at the edges, just the picture */
body.skinned .win.mdwin.md-full{background:#000!important;padding:0!important;box-shadow:none!important;border:none!important}
/* the logo's service switch: the skin's window colours (each service keeps its own lit colour) */
body.skinned .svcfly-in{background:var(--sk-c-winBg);border-color:#000;box-shadow:inset 1px 1px 0 var(--sk-c-divider),0 6px 18px #000a}
body.skinned .svcfly-title{color:var(--sk-c-winText)}
body.skinned .svc-toggle{background:var(--sk-c-itemBg);box-shadow:inset 1px 1px 0 #000,1px 1px 0 var(--sk-c-divider)}
body.skinned .svc-toggle span{color:color-mix(in srgb,var(--sk-c-itemFg) 55%,var(--sk-c-itemBg))}
body.skinned .svc-toggle span:hover{color:var(--sk-c-itemFg)}
body.skinned .svc-toggle .knob{background:var(--sk-c-selBg);box-shadow:inset 1px 1px 0 color-mix(in srgb,var(--sk-c-selBg),#fff 30%)}
`;
