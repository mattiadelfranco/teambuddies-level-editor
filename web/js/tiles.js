// Tile painting engine: level atlas (4bpp TIM + CLUTs), the editable 64x64
// tile array (28B records) and the shared ground canvas both views draw.
//
// Record: [u16 U][u8 V][4x s8 corner deltas][u8 clut][16B vertex colors]
// [u32 flags]. U/V pick the 64x64 atlas cell corner; the deltas encode one
// of 8 orientations; the sampled cell is v-flipped at render time (the UV
// base corner is the SOUTH vertex — engine quirk, same as render_ground.py).
import { store } from './store.js';
import { b64u8 } from './api.js';
import { groundUnderPads } from './padoverlay.js';
import * as CT from './copythings.js';
import * as SF from './surface.js';
import { map as MAP } from './size.js';

// the 8 orientations: (du1,dv1)=M*(63,0), (du2,dv2)=M*(0,63) for the 8
// symmetries of the square; base corner = 0 or 63 so sampling spans the cell
export const ORIENTS = [];
for (const mir of [1, -1]) for (let r = 0; r < 4; r++) {
  const c = [1, 0, -1, 0][r], s = [0, 1, 0, -1][r];
  const du1 = 63 * c * mir, dv1 = 63 * s, du2 = -63 * s * mir, dv2 = 63 * c;
  ORIENTS.push({ u0: du1 + du2 > 0 ? 0 : 63, v0: dv1 + dv2 > 0 ? 0 : 63,
                 d: [du1, dv1, du2, dv2] });
}
export function orientIndex(u0, v0, d) {
  for (let i = 0; i < 8; i++) {
    const o = ORIENTS[i];
    if (o.u0 === u0 && o.v0 === v0 && o.d[0] === d[0] && o.d[1] === d[1]
        && o.d[2] === d[2] && o.d[3] === d[3]) return i;
  }
  return 0;
}

export const T = {
  atlas: null,          // {w, h, idx: Uint8Array nibbles, cluts}
  entry: null,
  canvas: null,         // shared ground canvas (native atlas res: 64 px/tile)
  cellClut: null,       // per-cell most common clut in this level
  stamp: { cell: 0, clut: 0, autoClut: true, orient: 0 },
  mode: 'paint',        // paint | fill | clone | pick | copy | paste
  size: 1,              // paint brush size (tiles)
  cloneSrc: null,       // [tx,tz] clone source anchor
  cloneDelta: null,     // stamp offset while clone-painting
  onPatch: null,        // callback(tileIdx) after a tile is painted
  atlasN: 0,            // which atlas is loaded
  look: null,           // the HD ground's pictures (hdground.js), null: the original ones show
  lookN: 0,             // which of them
  own: [],              // cells it doesn't have yet
  clip: null,           // region clipboard {w, h, recs, hm, kinds, turns, things, from} — survives level switches; turns: quarters it was turned by
  rel: true,            // paste heights relative to the target terrain
  acts: true,           // painting a picture makes the ground do what it goes with (surface.js)
  things: false,        // paste what stands on the copy too (copythings.js)
};

const cellCache = new Map();

// cells the atlas doesn't have yet (the larger pads' picture, tools/tb_padart.py), after those it has
export const OWN_CELL = 512;
export function setOwnCells(cells) {
  T.own = cells.map(b => {
    const raw = b64u8(b), idx = new Uint8Array(4096);
    raw.forEach((v, i) => { idx[2 * i] = v & 15; idx[2 * i + 1] = v >> 4; });
    return idx;
  });
  for (const k of cellCache.keys()) if (k >= OWN_CELL * 4096) cellCache.delete(k);
}

// decode an /api/atlas payload: nibble-packed indices -> one byte per pixel
export function decodeAtlas(a) {
  const raw = b64u8(a.idx);
  const idx = new Uint8Array(a.w * a.h);
  for (let i = 0; i < raw.length; i++) {
    idx[2 * i] = raw[i] & 15;
    idx[2 * i + 1] = raw[i] >> 4;
  }
  return { w: a.w, h: a.h, idx, cluts: a.cluts, imports: a.imports || {} };
}

export async function loadAtlas(entry, again) {
  if (T.entry === entry && T.atlas && !again) return;
  const a = decodeAtlas(await (await fetch('/api/atlas/' + entry)).json());
  T.atlas = a;
  T.atlasN++;
  T.entry = entry;
  cellCache.clear();
  // per-cell dominant clut (for "auto" clut picking)
  const count = new Map();
  const tl = store.ed.tiles;
  const dv = new DataView(tl.buffer, tl.byteOffset);
  for (let i = 0; i < 4096; i++) {
    const u = dv.getUint16(i * 28, true);
    if (u >= a.w) continue;
    const cell = ((tl[i * 28 + 2] >> 6) * (a.w >> 6)) + (u >> 6);
    const key = cell * 256 + tl[i * 28 + 7];
    count.set(key, (count.get(key) || 0) + 1);
  }
  T.cellClut = new Map();
  for (const [key, n] of count) {
    const cell = key >> 8, clut = key & 255;
    if (!T.cellClut.has(cell) || n > T.cellClut.get(cell)[1])
      T.cellClut.set(cell, [clut, n]);
  }
  // the pictures of moving ground, but the one that shows on the map: with the colours it moves in
  for (const [cu, cv, clut] of store.lvl.animFrames || []) {
    const cell = cv * (a.w >> 6) + cu;
    if (!T.cellClut.has(cell)) T.cellClut.set(cell, [clut, 0]);
  }
  // imported cells no tile references yet: "auto" = the CLUT they came with
  for (const [cell, clut] of Object.entries(a.imports))
    if (!T.cellClut.has(+cell)) T.cellClut.set(+cell, [clut, 0]);
}

// an atlas as the editor shows it: this many cells in a row, large enough to tell apart
export const ACROSS = 8;
// how many of an atlas' cells to show: up to the last one that has a picture, those after it are free
export function cellsFilled(a) {
  const across = a.w >> 6, filled = cell => {
    const at = (cell / across | 0) * 64 * a.w + cell % across * 64;
    for (let y = 0; y < 64; y++) if (a.idx.subarray(at + y * a.w, at + y * a.w + 64).some(dot => dot)) return true;
    return false;
  };
  let n = across * (a.h >> 6);
  while (n > 1 && !filled(n - 1)) n--;
  return n;
}
export function cellsX() { return T.atlas ? T.atlas.w >> 6 : 16; }
export function autoClutFor(cell) {
  const e = T.cellClut && T.cellClut.get(cell);
  return e ? e[0] : 0;
}
export function stampClut() {
  return T.stamp.autoClut ? autoClutFor(T.stamp.cell) : T.stamp.clut;
}

// render one atlas cell with a clut+orientation -> ImageData 64x64 (cached)
export function renderCell(cell, clut, orient) {
  const key = cell * 4096 + clut * 8 + orient;
  let im = cellCache.get(key);
  if (im) return im;
  const own = cell >= OWN_CELL ? T.own[cell - OWN_CELL] : null;
  const A = T.atlas, o = ORIENTS[orient], idx = own || A.idx, w = own ? 64 : A.w;
  const cu = own ? 0 : (cell % cellsX()) * 64, cv = own ? 0 : (cell / cellsX() | 0) * 64;
  const cl = A.cluts[Math.min(clut, A.cluts.length - 1)];
  im = new ImageData(64, 64);
  const px = im.data;
  for (let y = 0; y < 64; y++) {
    const yy = 63 - y;                       // vertical flip (south base corner)
    for (let x = 0; x < 64; x++) {
      let su = Math.round(o.u0 + (x * o.d[0] + yy * o.d[2]) / 63);
      let sv = Math.round(o.v0 + (x * o.d[1] + yy * o.d[3]) / 63);
      su = su < 0 ? 0 : su > 63 ? 63 : su;
      sv = sv < 0 ? 0 : sv > 63 ? 63 : sv;
      const c = cl[idx[(cv + sv) * w + cu + su]];
      const k = (y * 64 + x) * 4;
      px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = c[3];
    }
  }
  cellCache.set(key, im);
  return im;
}

// the same as the map shows it: the HD picture where the look has one
export function tileImage(cell, clut, orient) {
  return cell < OWN_CELL && T.look && T.look.rec(record(cell, clut, orient), 0) || renderCell(cell, clut, orient);
}
const recImage = (tl, off) => T.look && T.look.rec(tl, off) || renderRec(tl, off);

// ---- shared ground canvas ----
export const drawn = { at: new Map(), n: 0 }; // what is drawn over the canvas' picture: tile -> [record, own]; n: counts the changes
export function setGroundImage(img) {
  drawn.at.clear(); drawn.n++;
  if (!T.canvas) T.canvas = document.createElement('canvas');
  T.canvas.width = T.canvas.height = MAP.n * tilePx();
  const x = T.canvas.getContext('2d');
  x.clearRect(0, 0, T.canvas.width, T.canvas.width);
  x.drawImage(img, 0, 0, T.canvas.width, T.canvas.width);
}
export function groundCanvas() { return T.look ? T.look.canvas : T.canvas; }

// the ground canvas' pixels a tile: the atlas' 64, half of it on a bigger map (120 tiles of 64 are too wide a canvas)
export const tilePx = () => (MAP.n > 64 ? 32 : 64);
let small = null;
export function blit(ctx, im, x, z) {
  const px = tilePx();
  if (px === 64) return ctx.putImageData(im, x * 64, z * 64);
  if (!small) { small = document.createElement('canvas'); small.width = small.height = 64; }
  small.getContext('2d').putImageData(im, 0, 0);
  ctx.clearRect(x * px, z * px, px, px);
  ctx.drawImage(small, x * px, z * px, px, px);
}

// render the 28B record at byte offset `off` of `tl` -> ImageData 64x64
export function renderRec(tl, off, own) {
  const dv = new DataView(tl.buffer, tl.byteOffset);
  const u = dv.getUint16(off, true), v = tl[off + 2];
  const d = [dv.getInt8(off + 3), dv.getInt8(off + 4),
             dv.getInt8(off + 5), dv.getInt8(off + 6)];
  const cell = own ? OWN_CELL + (u >> 6) : ((v >> 6) * cellsX()) + (u >> 6);
  let im = renderCell(cell, tl[off + 7], orientIndex(u & 63, v & 63, d));
  // vertex-color modulation (mean of the 4 corners, 128 = neutral) — same
  // as render_ground.py, so the client patch matches the server PNG
  const co = off + 8;
  let mr = 0, mg = 0, mb = 0;
  for (let k = 0; k < 4; k++) { mr += tl[co + k * 4]; mg += tl[co + k * 4 + 1]; mb += tl[co + k * 4 + 2]; }
  mr /= 512; mg /= 512; mb /= 512;
  if (mr !== 1 || mg !== 1 || mb !== 1) {
    const out = new ImageData(new Uint8ClampedArray(im.data), 64, 64);
    const p = out.data;
    for (let k = 0; k < p.length; k += 4) {
      p[k] = p[k] * mr; p[k + 1] = p[k + 1] * mg; p[k + 2] = p[k + 2] * mb;
    }
    im = out;
  }
  return im;
}

// draw an arbitrary record onto canvas cell i (the pad overlay blits records
// at foreign positions; painting is the tl = ed.tiles, off = i*28 case). own: its cell is one of setOwnCells()
export function drawRecAt(i, tl, off, own) {
  if (!T.canvas || !T.atlas) return;
  blit(T.canvas.getContext('2d'), renderRec(tl, off, own), i % MAP.n, i / MAP.n | 0);
  drawn.at.set(i, [tl.slice(off, off + 28), !!own]); drawn.n++;
  if (T.onPatch) T.onPatch(i);
}

export function patchCanvas(i) { drawRecAt(i, store.ed.tiles, i * 28); }

// shade brush: scale the 4 vertex colors of a tile (darken, Alt = lighten)
function shadeTile(i, lighten) {
  const tl = store.ed.tiles, co = i * 28 + 8;
  const f = lighten ? 1.12 : 0.89;
  for (let k = 0; k < 4; k++) for (let c = 0; c < 3; c++) {
    const o = co + k * 4 + c;
    tl[o] = Math.max(16, Math.min(255, Math.round(tl[o] * f)));
  }
  patchCanvas(i);
}

// ---- painting ----
export function readTile(tx, tz) {           // eyedropper
  const i = idxAt(tx, tz);
  if (i < 0) return;
  const tl = store.ed.tiles;
  const dv = new DataView(tl.buffer, tl.byteOffset);
  const u = dv.getUint16(i * 28, true), v = tl[i * 28 + 2];
  T.stamp.cell = ((v >> 6) * cellsX()) + (u >> 6);
  T.stamp.clut = tl[i * 28 + 7];
  T.stamp.autoClut = false;
  T.stamp.orient = orientIndex(u & 63, v & 63,
    [dv.getInt8(i * 28 + 3), dv.getInt8(i * 28 + 4),
     dv.getInt8(i * 28 + 5), dv.getInt8(i * 28 + 6)]);
}

function idxAt(tx, tz) {
  const x = Math.floor(tx), z = Math.floor(tz);
  return (x >= 0 && x < MAP.n && z >= 0 && z < MAP.n) ? z * MAP.n + x : -1;
}

// the record of a tile as the brush puts it: neutral vertex colors, no flags
export function record(cell, clut, orient, across = cellsX()) {      // across: the cells in a row of its atlas
  const r = new Uint8Array(28), dv = new DataView(r.buffer), o = ORIENTS[orient];
  dv.setUint16(0, (cell % across) * 64 + o.u0, true);
  r[2] = (cell / across | 0) * 64 + o.v0;
  o.d.forEach((v, k) => dv.setInt8(3 + k, v));
  r[7] = clut;
  for (let k = 0; k < 4; k++) r.set([128, 128, 128, 0], 8 + k * 4);
  return r;
}
function writeStamp(i) {
  store.ed.tiles.set(record(T.stamp.cell, stampClut(), T.stamp.orient), i * 28);
  if (T.acts) SF.likePicture(i, cellsX());
  patchCanvas(i);
}

function copyTile(src, dst) {
  const tl = store.ed.tiles;
  tl.copyWithin(dst * 28, src * 28, src * 28 + 28);
  SF.kinds(src).forEach((id, q) => SF.put(SF.cellOf(dst, q), id));
  patchCanvas(dst);
}

// ---- what a click would put on the map, shown under the pointer in both views ----
const pasteAt = (c, tx, tz) => [Math.max(0, Math.min(MAP.n - c.w, Math.round(tx - c.w / 2))), Math.max(0, Math.min(MAP.n - c.h, Math.round(tz - c.h / 2)))];
// how much higher the copy goes than where it was taken from: its lowest places come to the ground there, so that a
// wall copied onto a wall stands on the same foot
function lift(c, x0, z0) {
  if (!T.rel) return 0;
  const low = c.hm.reduce((a, b) => Math.min(a, b)), there = [];
  c.hm.forEach((v, k) => { if (v === low) there.push(store.ed.hm[(z0 + (k / (c.w + 1) | 0)) * MAP.c + x0 + k % (c.w + 1)]); });
  there.sort((a, b) => a - b);
  return Math.round((there[there.length >> 1] - low) / 4) * 4;
}
const picture = { key: '', canvas: null, n: 0 };
function pictureOf(key, w, h, cell) {      // cell(x, z): the ImageData of one of its tiles, null for none
  if (picture.key === key) return;
  const c = document.createElement('canvas'), one = document.createElement('canvas'), s = w * h > 256 ? 16 : 64, x = c.getContext('2d');
  c.width = w * s; c.height = h * s;
  one.width = one.height = 64;
  for (let z = 0; z < h; z++) for (let i = 0; i < w; i++) {
    const im = cell(i, z);
    if (!im) continue;
    one.getContext('2d').putImageData(im, 0, 0);
    x.drawImage(one, i * s, z * s, s, s);
  }
  picture.key = key; picture.canvas = c; picture.n++;
}
// tx, tz: the pointer; from, to: the corners of the rectangle being dragged, if one is. Answers {x, z, w, h: in tiles,
// canvas and n: its picture and that picture's number (none: only the outline), hm: its own heights, (w+1) x (h+1)}
export function ghost(tx, tz, from, to) {
  if (T.mode === 'paste' && T.clip) {
    const c = T.clip, [x, z] = pasteAt(c, tx, tz), up = lift(c, x, z);
    if (!c.id) c.id = ++copies;
    pictureOf(`paste ${c.id} ${T.atlasN} ${T.lookN}`, c.w, c.h, (i, j) => recImage(c.recs, (j * c.w + i) * 28));
    return { x, z, w: c.w, h: c.h, canvas: picture.canvas, n: picture.n, hm: c.hm, up, things: CT.pictures(thingsNow(), up) };
  }
  let g;
  if (from) {
    const x = Math.floor(Math.min(from[0], to[0])), z = Math.floor(Math.min(from[1], to[1]));
    g = { x, z, w: Math.min(MAP.n, Math.floor(Math.max(from[0], to[0])) + 1) - x, h: Math.min(MAP.n, Math.floor(Math.max(from[1], to[1])) + 1) - z };
  } else {
    const s = ['paint', 'shade', 'clone'].includes(T.mode) ? T.size : 1, d = (s - 1) / 2;
    g = { x: Math.floor(tx - d), z: Math.floor(tz - d), w: s, h: s };
  }
  const p = T.stamp;
  if (T.mode === 'paint' || T.mode === 'fill') {
    pictureOf(`tile ${p.cell} ${stampClut()} ${p.orient} ${g.w} ${g.h} ${T.atlasN} ${T.lookN}`, g.w, g.h, () => tileImage(p.cell, stampClut(), p.orient));
    Object.assign(g, { canvas: picture.canvas, n: picture.n });
  } else if (T.mode === 'clone' && T.cloneSrc && !T.cloneDelta) {
    const dx = Math.floor(T.cloneSrc[0]) - Math.floor(tx) + g.x, dz = Math.floor(T.cloneSrc[1]) - Math.floor(tz) + g.z;
    picture.key = '';      // the tiles there may have changed
    pictureOf('copy brush', g.w, g.h, (i, j) => { const k = idxAt(dx + i, dz + j); return k < 0 ? null : recImage(store.ed.tiles, k * 28); });
    Object.assign(g, { canvas: picture.canvas, n: picture.n });
  }
  return g;
}
let copies = 0;

export function beginPaintStroke() { T._stroked = new Set(); }

export function paintAt(tx, tz, alt) {
  const st = store.ed;
  let painted = false, animHit = false;
  const half = (T.size - 1) / 2;
  for (let dz = 0; dz < T.size; dz++) for (let dx = 0; dx < T.size; dx++) {
    const i = idxAt(tx - half + dx, tz - half + dz);
    if (i < 0) continue;
    if (T.mode === 'shade') {
      // once per tile per stroke, or a drag would darken to black instantly
      if (T._stroked && T._stroked.has(i)) continue;
      if (T._stroked) T._stroked.add(i);
      shadeTile(i, alt);
    } else if (T.mode === 'clone' && T.cloneDelta) {
      const sx = (i % MAP.n) + T.cloneDelta[0], sz = (i / MAP.n | 0) + T.cloneDelta[1];
      const si = idxAt(sx + 0.5, sz + 0.5);
      if (si < 0 || si === i) continue;
      copyTile(si, i);
    } else {
      writeStamp(i);
    }
    if (T.mode !== 'shade' && store.lvl.animTiles.includes(i)) animHit = true;
    painted = true;
  }
  if (painted) store.apply(s => { s.ed.tilesTouched = true; }, 'tiles');
  SF.done();
  if (animHit) store.say('⚠ There was moving water or an arrow here: it stops moving when you save.', 'undo');
  return painted;
}

export function fillRect(tx0, tz0, tx1, tz1) {
  const x0 = Math.max(0, Math.min(Math.floor(tx0), Math.floor(tx1)));
  const x1 = Math.min(MAP.n - 1, Math.max(Math.floor(tx0), Math.floor(tx1)));
  const z0 = Math.max(0, Math.min(Math.floor(tz0), Math.floor(tz1)));
  const z1 = Math.min(MAP.n - 1, Math.max(Math.floor(tz0), Math.floor(tz1)));
  let animHit = false;
  store.beginGesture();
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    writeStamp(z * MAP.n + x);
    if (store.lvl.animTiles.includes(z * MAP.n + x)) animHit = true;
  }
  store.apply(s => { s.ed.tilesTouched = true; }, 'tiles');
  SF.done();
  store.endGesture();
  if (animHit) store.say('⚠ There was moving water or an arrow here: it stops moving when you save.', 'undo');
}

// refresh the whole canvas from the tile array (after reload from disk)
export function repaintAll() {
  if (!T.atlas || !T.canvas) return;
  for (let i = 0; i < MAP.n * MAP.n; i++) patchCanvas(i);
}

// ---- region copy/paste (tiles + heights, works across levels) ----
export function copyRegion(tx0, tz0, tx1, tz1) {
  const x0 = Math.max(0, Math.min(Math.floor(tx0), Math.floor(tx1)));
  const x1 = Math.min(MAP.n - 1, Math.max(Math.floor(tx0), Math.floor(tx1)));
  const z0 = Math.max(0, Math.min(Math.floor(tz0), Math.floor(tz1)));
  const z1 = Math.min(MAP.n - 1, Math.max(Math.floor(tz0), Math.floor(tz1)));
  const w = x1 - x0 + 1, h = z1 - z0 + 1;
  const tl = store.ed.tiles, hm = store.ed.hm;
  const recs = new Uint8Array(w * h * 28), bare = groundUnderPads();   // a pad's picture stays with its pad
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    const i = (z0 + z) * MAP.n + x0 + x;
    recs.set(bare.get(i) || tl.subarray(i * 28, i * 28 + 28), (z * w + x) * 28);
  }
  const kinds = new Uint8Array(w * h * 4);      // what the ground does there, by half-tiles
  if (store.ed.pth) for (let i = 0; i < kinds.length; i++) kinds[i] = store.ed.pth[(z0 * 2 + (i / (2 * w) | 0)) * MAP.h + x0 * 2 + i % (2 * w)] & 15;
  const ch = new Int16Array((w + 1) * (h + 1));
  for (let z = 0; z <= h; z++) for (let x = 0; x <= w; x++)
    ch[z * (w + 1) + x] = hm[(z0 + z) * MAP.c + x0 + x];
  T.clip = { w, h, recs, hm: ch, kinds, turns: 0, things: CT.take(x0, z0, w, h), from: store.entry };
  T.mode = 'paste';      // what comes next
  store.emit('stamp');
  store.say(`Copied ${w} x ${h} tiles. Click where the copy goes.`);
}

// what a click puts there besides the ground: only on the map it was copied from, where the models are the same ones
export const thingsNow = () => (T.things && T.clip && T.clip.from === store.entry ? T.clip.things : []);

// the copy a quarter turn on, anticlockwise in rows and columns: the views show the rows from the bottom up, so there it
// goes clockwise. Each place takes its heights and what it does along, each tile its picture, turned too, and the way it is split in two
// triangles. (The 4 corner colours are always the same one: the game's, and what Darken makes.)
export function turnedCopy(c) {
  const w = c.h, h = c.w, recs = new Uint8Array(c.recs.length), hm = new Int16Array(c.hm.length);
  const from = new DataView(c.recs.buffer, c.recs.byteOffset), to = new DataView(recs.buffer);
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) {
    const src = x * c.w + c.w - 1 - z, a = src * 28, b = (z * w + x) * 28;
    recs.set(c.recs.subarray(a, a + 28), b);
    // the picture's corners: its south-west one is written, then the ways from there to the south-east and north-west
    const [du, dv, eu, ev] = [3, 4, 5, 6].map(k => from.getInt8(a + k));
    to.setUint16(b, from.getUint16(a, true) + eu, true);
    recs[b + 2] = c.recs[a + 2] + ev;
    [-eu, -ev, du, dv].forEach((v, k) => to.setInt8(b + 3 + k, v));
    const n = x * (c.w + 1) + c.w - 1 - z;       // its north-west corner's height
    if (c.hm[n] + c.hm[n + c.w + 2] !== c.hm[n + 1] + c.hm[n + c.w + 1]) to.setUint32(b + 24, from.getUint32(a + 24, true) ^ 3, true);
  }
  for (let z = 0; z <= h; z++) for (let x = 0; x <= w; x++) hm[z * (w + 1) + x] = c.hm[x * (c.w + 1) + c.w - z];
  const kinds = new Uint8Array(c.kinds.length);
  for (let i = 0; i < kinds.length; i++) kinds[i] = c.kinds[i % (2 * w) * 2 * c.w + 2 * c.w - 1 - (i / (2 * w) | 0)];
  return { w, h, recs, hm, kinds, turns: (c.turns + 1) % 4, things: CT.turnedThings(c.things, c.w), from: c.from };
}

export function pasteRegion(tx, tz) {
  const c = T.clip;
  if (!c) { store.say('Copy an area first.'); return; }
  const [x0, z0] = pasteAt(c, tx, tz), delta = lift(c, x0, z0);
  const tl = store.ed.tiles, hm = store.ed.hm;
  store.beginGesture();
  let animHit = false;
  for (let z = 0; z < c.h; z++) for (let x = 0; x < c.w; x++) {
    const di = (z0 + z) * MAP.n + x0 + x;
    tl.set(c.recs.subarray((z * c.w + x) * 28, (z * c.w + x) * 28 + 28), di * 28);
    if (store.lvl.animTiles.includes(di)) animHit = true;
    patchCanvas(di);
  }
  for (let z = 0; z <= c.h; z++) for (let x = 0; x <= c.w; x++) {
    const v = c.hm[z * (c.w + 1) + x] + delta;
    hm[(z0 + z) * MAP.c + x0 + x] = Math.max(-32768, Math.min(32767, v));
  }
  store.apply(s => { s.ed.tilesTouched = true; }, 'tiles');
  store.apply(s => { s.ed.hmTouched = true; }, 'hm');
  c.kinds.forEach((id, i) => SF.put((z0 * 2 + (i / (2 * c.w) | 0)) * MAP.h + x0 * 2 + i % (2 * c.w), id));
  SF.done();
  const things = thingsNow();
  let n = { put: 0, full: 0 };
  if (things.length) store.apply(() => { n = CT.put(things, x0, z0, delta); });
  store.endGesture();
  store.say((n.put ? `Pasted, with ${n.put} thing${n.put > 1 ? 's' : ''}.` : 'Pasted.') + (n.full ? ` ⚠ The map has no room for ${n.full} more.` : '') + (animHit ? ' ⚠ There was moving water or an arrow here: it stops moving when you save.' : ''), 'undo');
}

// ---- the paint tool's mouse, the same in both views (tile coordinates) ----
// a press: what the drag from there does, 'paint' or 'rect', or null when the click was all
export function press(tx, tz, alt) {
  if (T.mode === 'pick' || alt && T.mode === 'paint') { readTile(tx, tz); T.mode = 'paint'; store.emit('stamp'); return null; }
  if (T.mode === 'fill' || T.mode === 'copy') return 'rect';
  if (T.mode === 'paste') {
    pasteRegion(tx, tz);
    return null;
  }
  if (T.mode === 'clone') {
    if (alt || !T.cloneSrc) {
      T.cloneSrc = [tx, tz];
      store.emit('stamp');
      return null;
    }
    T.cloneDelta = [Math.floor(T.cloneSrc[0]) - Math.floor(tx), Math.floor(T.cloneSrc[1]) - Math.floor(tz)];
  }
  store.beginGesture();
  beginPaintStroke();
  paintAt(tx, tz, alt);
  return 'paint';
}
export function release(a, b) { (T.mode === 'copy' ? copyRegion : fillRect)(a[0], a[1], b[0], b[1]); }
