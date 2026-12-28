// Live pad visuals: when a pad/spawn (s0) marker moves, the painted pad ART
// follows it on the shared ground canvas (2D view, 3D texture, minimap).
// The art is the 2x2 coloured square with its arrows, nothing else: the ground
// around it (a frame included) stays where it is. The old spot gets the ground
// the server says fits there (lvl.padUnder). Pure VISUAL overlay computed from
// saved baseline (lvl.s0) vs current state (ed.s0): store.ed.tiles is never
// touched — the server performs the real move on save (_repaint_pads) and the
// reloaded baseline turns this into a no-op. Mirrors the server rules: the
// ground on every old spot first, then art on the new ones; out-of-bounds
// moves are skipped; added pads show a copy of the first pad's art; deleted
// pads leave the ground. And as the save (tb_padart.py settle): a pad and its
// picture (the 2x2 coloured square, lvl.padArt) are one thing, so a square
// painted over is drawn again on its pad, and one with no pad is not drawn.
import { store, tos16 } from './store.js';
import { b64u8 } from './api.js';
import * as TL from './tiles.js';
import { map as MAP } from './size.js';

let applied = [];      // canvas cells currently owned by the overlay
let sig = null;
let entry = null;

const ct = raw => MAP.m + tos16(raw) / 512;          // s0 raw -> tile center x.5
function blockOf(cx, cz) {
  const x = Math.round(cx - 0.5) - 1, z = Math.round(cz - 0.5) - 1;
  const b = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) b.push([x + i, z + j]);
  return b;
}
// the pad's painted art: its 2x2 tiles, the same as the server's _pad_center
function centerOf(cx, cz) {
  const x = Math.round(cx - 0.5), z = Math.round(cz - 0.5);
  return [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]];
}
// ---- pads of 3 x 3 crates: one of them here now, or in what was read ----
// Simpler than the moves below, as the save does it: what was a pad becomes the ground the server says fits there,
// and every pad gets its picture. The larger one's cells may not be in the atlas before the first save (art.cells), nor
// the smaller one's after it (art.small).
const NINE = () => [0, 1, 2, MAP.n, MAP.n + 1, MAP.n + 2, 2 * MAP.n, 2 * MAP.n + 1, 2 * MAP.n + 2];
const firstTile = p => (Math.floor(ct(p[1])) << 6) + Math.floor(ct(p[0]));
function sized(base, cur, was, size) {
  const span = n => (n === 3 ? NINE() : QUAD()), draw = [];
  const at = cur.map(firstTile), stay = t => was === size && at.includes(t);
  for (const p of base) {
    const t = firstTile(p), under = (store.lvl.padUnder || {})[t];
    if (under && !stay(t)) { const rec = b64u8(under); span(was).forEach((q, k) => draw.push([t + q, rec, rec.length > 28 ? k * 28 : 0, false])); }
  }
  const a = padArt();
  if (a) at.forEach((t, i) => {
    const from = size === 3 ? a.big : a.small || a.recs, recs = from.get(i) || from.values().next().value;
    if (recs && !(size === 2 && a.bare.has(t))) span(size).forEach((q, k) => draw.push([t + q, recs, k * 28, size === 3 ? a.own : !!a.small]));
  });
  return draw;
}

const inb = b => b.every(([x, z]) => x >= 0 && x < MAP.n && z >= 0 && z < MAP.n);

// most common record of the block's ring (the local ground around the pad
// art): for a square with no pad, as the server's settle()
function ringFillerOff(tl, cx, cz) {
  const ctr = new Set(blockOf(cx, cz).map(([x, z]) => z * MAP.n + x));
  const seen = new Map();
  const [x0, z0] = blockOf(cx, cz)[0];
  const ring = [];
  for (let j = -1; j < 5; j++) for (let k = -1; k < 5; k++) ring.push([x0 + k, z0 + j]);
  for (const [x, z] of ring) {
    const i = z * MAP.n + x;
    if (ctr.has(i) || x < 0 || x >= MAP.n || z < 0 || z >= MAP.n) continue;
    let key = '';
    for (let k = 0; k < 28; k++) key += String.fromCharCode(tl[i * 28 + k]);
    const e = seen.get(key);
    if (e) e.n++; else seen.set(key, { i, n: 1 });
  }
  let best = { i: 0, n: 0 };                      // of as many, the first met, as the server
  for (const e of seen.values()) if (e.n > best.n) best = e;
  return best.i * 28;
}

const QUAD = () => [0, 1, MAP.n, MAP.n + 1];                     // the square's tiles, from its first one
let art = null, artOf = null;                     // the level's padArt decoded, and the level data it is from
function padArt() {
  if (artOf === store.lvl) return art;
  artOf = store.lvl;
  const a = store.lvl.padArt;
  art = null;
  if (!a) return art;
  const recs = new Map(Object.entries(a.recs).map(([i, b]) => [+i, b64u8(b)]));
  if (a.cells) TL.setOwnCells(a.cells);
  art = { recs, small: a.small && new Map(Object.entries(a.small).map(([i, b]) => [+i, b64u8(b)])), own: !!a.cells, big: new Map(Object.entries(a.big || {}).map(([i, b]) => [+i, b64u8(b)])), first: recs.values().next().value, bare: new Set(a.bare),
          looks: QUAD().map((_, k) => [...recs.values()].map(r => r.subarray(k * 28, k * 28 + 7))) };
  return art;
}
// the tiles whose cell is one of TL.setOwnCells(), as records: a save puts those cells into the atlas
export function ownTiles() {
  const a = padArt(), out = [];
  for (const recs of a && a.own ? [...a.big.values(), ...(a.small ? a.small.values() : [])] : []) for (let o = 0; o < recs.length; o += 28) out.push(recs.slice(o, o + 28));
  return out;
}
// first tile of a pad's square; -1: off the tile grid or the map
function squareOf([cx, cz]) {
  const x = cx - 0.5, z = cz - 0.5;
  return Number.isInteger(x) && Number.isInteger(z) && x >= 0 && z >= 0 && x < MAP.n - 1 && z < MAP.n - 1 ? z * MAP.n + x : -1;
}
const looksLike = (tl, i, k) => art.looks[k].some(l => { for (let b = 0; b < 7; b++) if (tl[i * 28 + b] !== l[b]) return false; return true; });
const painted = (tl, t) => t >= 0 && QUAD().every((q, k) => looksLike(tl, t + q, k));

// squares to draw as local ground ([tile, square]) and pads whose square is missing ([pad, square])
function loose(tl, base, cur, acts) {
  const fills = [], pads = [];
  if (!padArt()) return { fills, pads };
  const now = cur.map(p => squareOf([ct(p[0]), ct(p[1])]));
  const own = new Set(), moved = new Set();       // tiles of the pads' squares; tiles the moves above draw
  for (const t of now) if (t >= 0) for (const q of QUAD()) own.add(t + q);
  for (const a of acts) for (const c of [a.oc, a.nc]) if (c) for (const [x, z] of centerOf(...c)) moved.add(z * MAP.n + x);
  const free = i => !own.has(i) && !moved.has(i);
  for (let t = 0; t < (MAP.n - 1) * MAP.n; t++)
    if (t % MAP.n < MAP.n - 1 && looksLike(tl, t, 0) && painted(tl, t) && QUAD().every(q => free(t + q)))
      for (const q of QUAD()) fills.push([t + q, t]);
  for (const p of base) {                         // what is left of a square painted over, its pad gone from there
    const t = squareOf([ct(p[0]), ct(p[1])]);
    if (t >= 0) QUAD().forEach((q, k) => { if (free(t + q) && looksLike(tl, t + q, k)) fills.push([t + q, t]); });
  }
  const drawn = new Set(acts.filter(a => a.nc).map(a => a.i));
  now.forEach((t, i) => {
    if (t < 0 || drawn.has(i) || art.bare.has(t)) return;
    if (!painted(tl, t) || QUAD().some(q => moved.has(t + q))) pads.push([i, t]);
  });
  return { fills, pads };
}

// what is under the pads' pictures painted in the level's tiles: tile -> its ground's record. A copy of the ground takes
// that: a picture goes nowhere without its pad, and turned it would not even be known as one
export function groundUnderPads() {
  const out = new Map(), tl = store.ed.tiles;
  if (!padArt()) return out;
  if (store.lvl.padSize === 3) {                  // the larger picture: where the save put it, as sized() does
    for (const p of store.lvl.s0) {
      const t = firstTile(p), under = (store.lvl.padUnder || {})[t], rec = under && b64u8(under);
      if (rec) NINE().forEach((q, k) => { const off = rec.length > 28 ? k * 28 : 0; out.set(t + q, rec.slice(off, off + 28)); });
    }
    return out;
  }
  const put = (t, q) => {
    const under = (store.lvl.padUnder || {})[t], off = under ? 0 : ringFillerOff(tl, t % MAP.n + 0.5, (t / MAP.n | 0) + 0.5);
    out.set(t + q, under ? b64u8(under) : tl.slice(off, off + 28));
  };
  for (let t = 0; t < (MAP.n - 1) * MAP.n; t++) if (t % MAP.n < MAP.n - 1 && painted(tl, t)) for (const q of QUAD()) put(t, q);
  for (const p of store.lvl.s0) {                 // one painted over in part
    const t = squareOf([ct(p[0]), ct(p[1])]);
    if (t >= 0) QUAD().forEach((q, k) => { if (looksLike(tl, t + q, k)) put(t, q); });
  }
  return out;
}

// recompute the overlay; returns true if the ground canvas changed
export function update(force) {
  if (!store.ed || !store.lvl) return false;
  if (entry !== store.entry) {          // level switch: canvas gets replaced,
    entry = store.entry;                // forget foreign cells without repaint
    applied = [];
    sig = null;
    force = true;
  }
  if (!TL.T.canvas || !TL.T.atlas || TL.T.entry !== store.entry) return false;
  const base = store.lvl.s0, cur = store.ed.s0, was = store.lvl.padSize, size = store.ed.padSize;
  if (was === 3 || size === 3) {
    const now = [was, size, base.map(firstTile), cur.map(firstTile)].join(';');
    if (!force && now === sig) return false;
    sig = now;
    for (const i of applied) TL.patchCanvas(i);
    applied = [];
    for (const [i, tl, off, own] of sized(base, cur, was, size)) { TL.drawRecAt(i, tl, off, own); applied.push(i); }
    return true;
  }
  const acts = [];                      // {i, oc:[cx,cz]?, sc:[cx,cz]?, nc:[cx,cz]?}
  const tl = store.ed.tiles;
  // a level whose pads' picture is not known: as if it were there
  const has = c => !padArt() || painted(tl, squareOf(c));
  for (let i = 0; i < Math.min(base.length, cur.length); i++) {
    const oc = [ct(base[i][0]), ct(base[i][1])];
    const nc = [ct(cur[i][0]), ct(cur[i][1])];
    if ((oc[0] !== nc[0] || oc[1] !== nc[1])
        && inb(centerOf(...oc)) && inb(centerOf(...nc)) && has(oc)) acts.push({ i, oc, nc });
  }
  for (let i = cur.length; i < base.length; i++) {         // deleted pads
    const oc = [ct(base[i][0]), ct(base[i][1])];
    if (inb(centerOf(...oc)) && has(oc)) acts.push({ i, oc });
  }
  const from = base.slice(0, cur.length).findIndex(p => has([ct(p[0]), ct(p[1])]));
  if (cur.length > base.length && from >= 0) {             // added pads
    const sc = [ct(base[from][0]), ct(base[from][1])];
    for (let i = base.length; i < cur.length; i++) {
      const nc = [ct(cur[i][0]), ct(cur[i][1])];
      if (inb(centerOf(...sc)) && inb(centerOf(...nc))) acts.push({ i, sc, nc });
    }
  }
  const { fills, pads } = loose(tl, base, cur, acts);
  const s = fills.map(f => 'f' + f[0]).join() + pads.map(p => 'p' + p).join() + '|' + acts.map(a => (a.oc ? 'o' + a.oc : '') + (a.sc ? 's' + a.sc : '')
                        + (a.nc ? 'n' + a.nc : '')).join(';');
  if (!force && s === sig) return false;
  sig = s;
  for (const i of applied) TL.patchCanvas(i);   // restore the base tiles
  applied = [];
  for (const a of acts) {                        // local-ground caps first
    if (!a.oc) continue;
    const under = (store.lvl.padUnder || {})[squareOf(a.oc)];
    const rec = under ? b64u8(under) : tl, off = under ? 0 : ringFillerOff(tl, ...a.oc);
    for (const [x, z] of centerOf(...a.oc)) {
      TL.drawRecAt(z * MAP.n + x, rec, off);
      applied.push(z * MAP.n + x);
    }
  }
  for (const a of acts) {                        // then the pad art
    if (!a.nc) continue;
    const src = centerOf(...(a.sc || a.oc));
    const dst = centerOf(...a.nc);
    for (let k = 0; k < src.length; k++) {
      const i = dst[k][1] * MAP.n + dst[k][0];
      TL.drawRecAt(i, tl, (src[k][1] * MAP.n + src[k][0]) * 28);
      applied.push(i);
    }
  }
  for (const [i, t] of fills) {
    TL.drawRecAt(i, tl, ringFillerOff(tl, t % MAP.n + 0.5, (t / MAP.n | 0) + 0.5));
    applied.push(i);
  }
  for (const [i, t] of pads) {
    const recs = art.recs.get(i) || art.first;
    QUAD().forEach((q, k) => { TL.drawRecAt(t + q, recs, k * 28); applied.push(t + q); });
  }
  return true;
}
