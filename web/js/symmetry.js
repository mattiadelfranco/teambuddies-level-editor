// Symmetry: what is done on a part of the map happens on the others too, so that every team has the same ground. It does not
// know the tools: after each change (store.apply) it looks at what is not as it was, and does the same where the map's
// other parts have that place. So it holds for whatever changes the ground and the things, and one Undo takes all of it back.
// What the rules say, the paths and the areas that hurt or heal are left alone. How places move is in turns.js.
import { store } from './store.js';
import * as It from './items.js';
import { joinSide, room } from './teams.js';
import { patchCanvas } from './tiles.js';
import { groundUnderPads } from './padoverlay.js';
import { BLOCKED } from './aiwalk.js';
import { GAME_DEFAULT } from './zonecard.js';
import { LEFT_RIGHT, TOP_BOTTOM, QUARTER, HALF, THREE, cellTo, cornerTo, facing, isBent, moved, movedRecord, movedTile, swaps } from './turns.js';
import { map } from './size.js';

// by name, the ways from a part of the map to each of the others
export const WAYS = {
  off: [], sides: [LEFT_RIGHT], ends: [TOP_BOTTOM], half: [HALF],
  mirrored: [LEFT_RIGHT, TOP_BOTTOM, HALF], turned: [QUARTER, HALF, THREE],
};
export const ways = () => WAYS[store.view.symmetry];
export const on = () => ways().length > 0;
export const tilesLike = i => ways().map(way => cellTo(way, i, map.n));

// ---- the ground ----
const KIND = 15 | BLOCKED;      // of a half-tile: what the ground does, and whether computer players are kept out
const bentAt = i => { const k = Math.floor(i / map.n) * map.c + i % map.n, hm = store.ed.hm; return isBent(hm[k], hm[k + 1], hm[k + map.c], hm[k + map.c + 1]); };
function layTile(way, i, record = store.ed.tiles.subarray(i * 28, i * 28 + 28)) {
  const to = cellTo(way, i, map.n);
  store.ed.tiles.set(movedTile(way, record, bentAt(i)), to * 28);
  patchCanvas(to);
}
function layKind(way, i) {
  const g = store.ed.pth, to = cellTo(way, i, map.h);
  g[to] = g[to] & ~KIND | g[i] & KIND;
}
// the corners in this order: each gives its height to the others like it, and one that got its own gives no more
function layHeights(corners) {
  const hm = store.ed.hm, done = new Set();
  for (const i of corners) {
    if (done.has(i)) continue;
    done.add(i);
    for (const way of ways()) { const to = cornerTo(way, i); if (!done.has(to)) { hm[to] = hm[i]; done.add(to); } }
  }
}
// the places changed go to those like them that were not changed at the same time: these are as the person wants them
function layChanged(changed, side, lay) {
  const mine = new Set(changed);
  for (const i of changed) for (const way of ways()) if (!mine.has(cellTo(way, i, side))) lay(way, i);
}
const differing = (now, was) => { const out = []; for (let i = 0; i < now.length; i++) if (now[i] !== was[i]) out.push(i); return out; };
const GROUND = {
  hm() {      // a brush over the middle changes both sides: the most it did counts
    const { hm } = store.ed, by = i => Math.abs(hm[i] - before.hm[i]);
    layHeights(differing(hm, before.hm).sort((a, b) => by(b) - by(a) || a - b));
  },
  tiles() { layChanged([...new Set(differing(store.ed.tiles, before.tiles).map(k => Math.floor(k / 28)))], map.n, layTile); },
  pth() { if (store.ed.pth) layChanged(differing(store.ed.pth, before.pth), map.h, layKind); },
};

// ---- the things ----
const KINDS = ['s0', 'in', 'tr', 's6', 'cz', 'fs', 'hw', 'pu', 'fp', 'hp', 'hm', 'tp'];      // the teams' pads first: the others ask whose they are
const NEAR = { cz: 12, s0: 12 }, near = k => NEAR[k] || 4;      // how far, in the world's units, one is still in a place: these stand on whole tiles
const far = (a, [x, z]) => Math.hypot(a.x - x, a.z - z);
const nearest = (list, at) => list.reduce((best, t) => (!best || far(t, at) < far(best, at) ? t : best), null);
const place = (way, t) => moved(way, t.x, t.z, map.w);

// all but its place, and but what only the thing itself has: its number, its side, its route
function facts({ k, i }) {
  const r = It.rowsOf(k)[i], st = store.ed;
  if (k === 'in') return [r[0], r[2], r[4], r[5], r[6]];
  if (k === 'tr') return r.filter((_, c) => c !== 2 && c !== 4);
  if (k === 's6') return r.slice(0, 2);
  if (k === 'cz') return st.zcfg[i];
  if (k === 'pu') return st.pts.timers[i];
  if (k === 'hw') return r[2];
  if (k === 'hm') return { ...r, at: null };
  if (k === 'tp') return [r[1], r[4] - r[2], r[5] - r[3]];
  return null;
}
const SORT = { in: r => r[0], tr: r => r[5] + ' ' + r[9], s6: r => r[0], hm: r => r.model };
// the things of the map: {k, i, row: its record, x, z, sort: only two of the same are each other's image, facts}
const things = () => It.items().filter(t => KINDS.includes(t.k)).map(({ k, i, x, z }) => {
  const row = It.rowsOf(k)[i];
  return { k, i, row, x, z, sort: k + ' ' + (SORT[k] ? SORT[k](row) : ''), facts: JSON.stringify(facts({ k, i })) };
});

// the team (from 0) that is to the other part what team t is to this one
function teamThere(way, t) {
  const pads = It.items().filter(o => o.k === 's0');
  if (!pads[t]) return t;
  const at = place(way, pads[t]), there = nearest(pads, at);
  return far(there, at) <= near('s0') ? there.i : t;
}
const groundAt = (x, z) => It.heightAt(x / 8, z / 8) * 8;

// record j of t's kind becomes t's image
function lay(way, t, j) {
  const st = store.ed, rows = It.rowsOf(t.k), from = rows[t.i], to = rows[j], [x, z] = place(way, t), it = { k: t.k, i: j };
  const become = r => to.splice(0, to.length, ...r);
  if (t.k === 'in') {
    become(movedRecord(way, 'in', from));
    to[2] = Math.round(groundAt(x, z) + from[2] - groundAt(t.x, t.z));      // as high over the ground there
  } else if (t.k === 'tr') {
    become(movedRecord(way, 'tr', from));
    if (from[8] > 0) to[8] = teamThere(way, from[8] - 1) + 1;
  } else if (t.k === 's6') {
    to[0] = from[0]; to[1] = teamThere(way, from[1]);
  } else if (t.k === 'hw') {
    to[2] = from[2];
  } else if (t.k === 'pu') {
    st.pts.timers[j] = JSON.parse(JSON.stringify(st.pts.timers[t.i] || null)); st.pts.timersTouched = true;
  } else if (t.k === 'hm') {
    const turn = facing(way, from.turn || 0, 360);
    for (const key of Object.keys(to)) delete to[key];
    Object.assign(to, JSON.parse(JSON.stringify(from)));
    if (turn) to.turn = turn > 180 ? turn - 360 : turn; else delete to.turn;
  } else if (t.k === 'cz') {
    const row = st.zcfg[t.i];
    if (row) {
      for (let i = 0; i < j; i++) if (!st.zcfg[i]) st.zcfg[i] = GAME_DEFAULT.slice();      // only the last ones can have none
      st.zcfg[j] = row.slice(); st.zcfgTouched = true;
    }
    [x, z].forEach((v, c) => { to[c] = Math.max(4, Math.min(map.n - 5, v / 8)); });      // it can be between two tiles
    return;
  } else if (t.k === 'tp') {
    const size = [from[4] - from[2], from[5] - from[3]];
    if (swaps(way)) size.reverse();
    to[1] = from[1];
    [x, z].forEach((v, c) => { to[2 + c] = Math.max(0, Math.min(map.h - size[c], Math.round(v / 4 - size[c] / 2))); to[4 + c] = to[2 + c] + size[c]; });
    return;
  }
  It.moveItem(it, x, z);
}

// t's image, new on the map: its number in the list, or -1 when the map has no room for it
function add(way, t) {
  const st = store.ed, rows = It.rowsOf(t.k), from = rows[t.i], j = rows.length;
  if (t.k === 's0' && !room() || j >= (t.k === 'hm' ? It.MOST_DECORATIONS : It.MOST[t.k] || Infinity)) return -1;
  if (t.k === 'hm') rows.push({ ...from });
  else if (t.k === 's0') rows.push(from.slice(0, 4));
  else if (t.k === 'cz') { rows.push(movedRecord(way, 'cz', [from[0], from[1], from.length < 3 ? t.i : from[2], from[3] || 0])); st.zcfg.push(null); st.zcfgTouched = true; }      // the shape the server copies, and its turns
  else if (t.k === 's6') rows.push([...from.slice(0, 2), 0, ...from.slice(3)]);      // it walks freely
  else rows.push(from.slice());
  if (t.k === 'pu') st.pts.timers.push(null);
  lay(way, t, j);
  if (t.k === 's0') joinSide();
  if (t.k === 's6') It.countSides();
  return j;
}
const say = missing => { if (missing) queueMicrotask(() => store.say(`⚠ The map has no room for ${missing} of the copies on the other parts.`, 'undo')); };      // after what the page says of the change itself

function remove(rows) {
  if (!rows.length) return;
  It.setSelection(rows.map(({ k, row }) => ({ k, i: It.rowsOf(k).indexOf(row) })));
  It.deleteSelection();
}

function repeatThings() {
  const now = things(), was = before.things, had = new Map(was.map(t => [t.row, t])), rows = new Set(now.map(t => t.row));
  const added = now.filter(t => !had.has(t.row)), gone = was.filter(t => !rows.has(t.row));
  const changed = now.filter(t => { const w = had.get(t.row); return w && (w.x !== t.x || w.z !== t.z || w.facts !== t.facts); });
  if (!added.length && !gone.length && !changed.length) return;
  const mine = new Set([...added, ...gone, ...changed].map(t => t.row));      // the person's own doing: left as it is
  // the image a thing had before the change. One in the middle is its own; two that met there still are each other's
  const image = (way, t) => {
    const at = place(way, t), it = nearest(was.filter(o => o.sort === t.sort && o.row !== t.row), at);
    return it && far(it, at) <= near(t.k) && far(it, at) <= far(t, at) && !mine.has(it.row) && rows.has(it.row) ? it : null;
  };
  for (const t of changed) for (const way of ways()) {
    const it = image(way, had.get(t.row));
    if (it) lay(way, t, It.rowsOf(t.k).indexOf(it.row));
  }
  remove([...new Set(gone.flatMap(t => ways().map(way => image(way, t)).filter(Boolean)))]);
  let missing = 0;
  const ends = [];      // of tunnels: {way, i, j: its image}
  for (const t of added) for (const way of ways()) {
    const at = place(way, t), there = things().filter(o => o.sort === t.sort);
    if (t.k !== 'tp' && there.some(o => far(o, at) <= near(t.k))) continue;      // in the middle, or put there by the same change
    const j = add(way, t);
    if (j < 0) missing++; else if (t.k === 'tp') ends.push({ way, i: t.i, j });
  }
  for (const { way, i, j } of ends) {      // and they lead to each other as the first ones do
    const to = ends.find(o => o.way === way && o.i === It.rowsOf('tp')[i][0]);
    if (to) It.rowsOf('tp')[j][0] = to.j;
  }
  say(missing);
}

// ---- after each change ----
let before = null, resting = false;      // the map as it was after the last one
function note() {
  const { ed } = store;
  before = on() && ed ? { hm: ed.hm.slice(), tiles: ed.tiles.slice(), pth: ed.pth && ed.pth.slice(), things: things() } : null;
}
function repeat(what) {
  if (!before || resting) return;
  if (GROUND[what]) { GROUND[what](); before[what] = store.ed[what] && store.ed[what].slice(); } else { repeatThings(); before.things = things(); }
}
// a change of the whole map, which symmetry leaves as it is
export function alone(change) {
  resting = true;
  try { return change(); } finally { resting = false; note(); }
}
export function choose(name) {
  store.apply(s => { s.view.symmetry = name; }, 'view');
  note();
}
export function wire() {
  store.repeat = repeat;
  store.onChange(what => { if (['level', 'saved', 'undo', 'atlas', 'tiles-restored', 'hm-restored'].includes(what)) note(); });
}

// ---- a map already begun: one part of it laid over the others ----
// part: [x, z], -1 or 1 the side it is on, 0 both. What stands on the others takes the places of its things, and what is left over goes
const spread = ([sx, sz]) => {
  const { ed } = store, inside = (x, z, side) => sx * (x - side / 2) >= 0 && sz * (z - side / 2) >= 0;
  const cells = (side, middle) => Array.from({ length: side * side }, (_, i) => i).filter(i => inside(i % side + middle, Math.floor(i / side) + middle, middle ? side : map.n));
  const bare = groundUnderPads(), squares = cells(map.n, 0.5);      // a pad's picture goes with its pad
  layHeights(cells(map.c, 0));
  for (const way of ways()) {
    for (const i of squares) layTile(way, i, bare.get(i));
    if (ed.pth) for (const i of cells(map.h, 0.5)) layKind(way, i);
  }
  let missing = 0;
  const left = [];
  for (const k of KINDS.filter(q => q !== 'tp')) {
    const all = things().filter(t => t.k === k), mine = all.filter(t => inside(t.x, t.z, map.w)), free = all.filter(t => !mine.includes(t));
    for (const t of mine) for (const way of ways()) {
      const at = place(way, t);
      if (things().some(o => o.sort === t.sort && !free.some(f => f.row === o.row) && far(o, at) <= near(k))) continue;      // in the middle
      const like = free.filter(o => o.sort === t.sort), it = nearest(like.length ? like : free, at);
      if (!it) { if (add(way, t) < 0) missing++; continue; }
      free.splice(free.indexOf(it), 1);
      lay(way, t, It.rowsOf(k).indexOf(it.row));
    }
    left.push(...free);
  }
  remove(left);
  It.clearSelection();
  Object.assign(ed, { hmTouched: true, tilesTouched: true, pthTouched: !!ed.pth });
  say(missing);
};
export function evenOut(part) {
  alone(() => {
    store.beginGesture();
    store.apply(() => spread(part));
    store.endGesture();
  });
  for (const what of ['hm-restored', 'tiles-restored', 'pth']) store.emit(what);
}

// ---- what is being placed, on the other parts too ----
// list: placing.js's ghost at canvas world (x, z). The same for every place it will be in: [[list, x, z]]
export function repeated(list, x, z) {
  const out = [[list, x, z]];
  for (const way of ways()) {
    const at = moved(way, x, z, map.w);
    if (Math.hypot(at[0] - x, at[1] - z) <= near()) continue;
    out.push([list.map(g => {
      const [dx, dz] = moved(way, g.dx, g.dz, 0);
      const turn = g.rot !== undefined ? { rot: movedRecord(way, 'in', [0, 0, 0, 0, 0, g.rot])[5] } : { yaw: facing(way, g.yaw === undefined ? g.dat ? Math.PI : 0 : g.yaw, 2 * Math.PI) };
      return { ...g, dx, dz, ...turn };
    }), ...at]);
  }
  return out;
}
