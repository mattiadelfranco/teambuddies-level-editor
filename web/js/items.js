// Unified marker items + move logic, shared by the 2D and 3D views.
//
// Canvas world space = 512 units (8 per tile), same frame as the ground PNG
// (row = z, col = x). From the engine (FUN_800a7fbc + FUN_800a79f4):
//   instances AND extra list: canvas (x, 8 * map.n - z)   [z mirrored, x not]
//   s0 / s6 raw values:       world units -> canvas (raw_x/... via tile*8)
import { store, tos16, CORNER, snapPad } from './store.js';
import { OWN_TOY, recordName, newRecord, defaultProfile, title } from './statics.js';
import { modelName, ownModelName, placeNames, unitName } from './names.js';
import { specials } from './specials.js';
import { areas, copyArea, removeArea, zoneKind } from './script_edit.js';
import { moveTo, zoneSpot, toZone } from './script.js';
import { COLORS, addPart, cratesNear, joinSide, parts as teamParts, wantsCrates } from './teams.js';
import { map } from './size.js';

const t2w = raw => (map.n / 2 + tos16(raw) / 512) * 8;          // s0/s6 raw -> canvas
// PLD section of each kind of marker (mappanel.js shows and hides them by it); 'in' and 'tr' are not in the PLD
export const SECTION = { s0: 0, fs: 1, hw: 2, cz: 3, s6: 6, tp: 10, pu: 12, fp: 14, hp: 15, wp: 16, bc: 20, sw: 20, ea: 100 };
// 20 and 100 are none of the PLD's, they are in the mission script: the black crates and their switches (specials.js), and
// 'ea', the areas that hurt, heal or freeze
export const isRules = k => k === 'bc' || k === 'sw';
// the markers that are one point of a list in store.ed.pts, and that list
const LIST = { fs: 's1', hw: 's2', pu: 's12', fp: 's14', hp: 's15' };
// the records of the things of kind k, in the items' order; those of the script and the waypoints have no list of their own
export function rowsOf(k) {
  const st = store.ed;
  return { s0: st.s0, cz: st.s3, in: st.inst, tr: st.extra, s6: st.s6.records, tp: st.s10, hm: st.scene.placed }[k] || st.pts[LIST[k]];
}
const COL = { fs: '#ffd166', hw: '#7bed9f', pu: '#1dd1a1', fp: '#8c5cf5', hp: '#54a0ff' };
const WP = 1000;         // a waypoint's index: route * WP + its place in the route
export const wpAt = i => [Math.floor(i / WP), i % WP];
export const wpOf = (r, j) => r * WP + j;
// each route has its colour, the same in the lists, in the cards and on the map
const ROUTE_COL = ['#ff6bd6', '#4fd0ff', '#ffb13d', '#b6f04a', '#b79bff', '#ff8a7a', '#3fe0b0', '#f4f4f4', '#e0c08a', '#7f9bff'];
export const routeColor = r => ROUTE_COL[r % ROUTE_COL.length];

// an area's index: its record in the script * AREA + which of its rectangles (at most 4)
const AREA = 8;
export const areaAt = i => [Math.floor(i / AREA), i % AREA];
export const areaIndex = (ri, k) => ri * AREA + k;
export const AREAS = { hurts: { name: 'Hurts', col: '#ff5a5a' }, heals: { name: 'Heals', col: '#5fe08a' }, freezes: { name: 'Freezes', col: '#8fdcff' } };

const w2raw = w => Math.round((w / 8 - map.n / 2) * 2 * 256) & 0xffff;

const toCentre = () => CORNER[store.ed.padSize] / 64;   // from a pad's record to its middle
export const padHalf = () => store.ed.padSize / 4;       // half its square of crates, in tiles
export const onWholeTiles = k => k === 's0' || k === 'cz';      // pads and crate zones move from tile to tile (moveItem)
export const padMiddle = () => store.ed.padSize % 2 * 4;        // how far a pad's middle is from the line between two tiles

export function items() {
  const st = store.ed, l = store.lvl, cat = store.cat, out = [];
  if (!st) return out;
  st.s0.forEach((p, i) => out.push({
    // the record's x, z are the CORNER of the pad's one-tile square (GAME 800E2F24: [x, x + 512) x [z, z + 512), its
    // centre x + 256; the file's w, h are replaced by 512): the marker sits at the centre, half a tile on. Pads of
    // 3 x 3 crates: a tile and a half, its centre 384 on
    k: 's0', i, x: t2w(p[0]) + toCentre(), z: t2w(p[1]) + toCentre(),
    lbl: `Team ${i + 1}`, col: COLORS[i % COLORS.length],
  }));
  const places = placeNames(st.s3);
  st.s3.forEach((p, i) => out.push({
    k: 'cz', i, x: p[0] * 8, z: p[1] * 8, place: places[i],
    lbl: 'Crate zone, ' + places[i].toLowerCase(), col: '#ff9f1a',
  }));
  if (store.msn && store.msn.model) for (const { ri, r, k, z } of areas(store.script())) {
    const s = zoneSpot(z), kind = zoneKind(r);
    out.push({ k: 'ea', i: areaIndex(ri, k), x: s.x + s.w / 2, z: s.z + s.h / 2, w: s.w, h: s.h, kind, lbl: 'Area that ' + kind, col: AREAS[kind].col });
  }
  const tunnel = tunnelNames(st.s10);
  // teleport zones (s10): rect stored in HALF-tiles -> canvas world = v*4
  st.s10.forEach((r, i) => {
    const entrance = !!(r[1] & 0x100);
    out.push({
      k: 'tp', i, x: (r[2] + r[4]) * 2, z: (r[3] + r[5]) * 2,
      w: (r[4] - r[2]) * 4, h: (r[5] - r[3]) * 4, dest: r[0], entrance,
      lbl: tunnel[i],
      col: entrance ? '#c56cf0' : '#7f8fa6',
    });
  });
  st.s6.records.forEach((r, i) => out.push({
    k: 's6', i, x: t2w(r[3]), z: t2w(r[4]),
    lbl: unitName(cat.s6Names[r[0]]),
    col: '#f9ca24',
  }));
  if (st.extra) st.extra.forEach((r, i) => out.push({
    k: 'tr', i, x: r[2], z: 8 * map.n - r[4], rot: r[7],
    lbl: recordName(r), col: '#00d2d3',
  }));
  for (const k of Object.keys(LIST)) st.pts[LIST[k]].forEach((p, i) => out.push({
    k, i, x: t2w(p[0]), z: t2w(p[1]), col: COL[k], lbl: pointLabel(k, i),
  }));
  st.pts.s16.forEach((r, ri) => r.pts.forEach((p, j) => out.push({
    k: 'wp', i: ri * WP + j, x: t2w(p[0]), z: t2w(p[1]), col: routeColor(ri), small: true,
    lbl: `Route ${ri + 1}, point ${j + 1} of ${r.pts.length}`,
  })));
  const own = ruleThings();
  own.switches.forEach((o, i) => out.push({ k: 'sw', i, x: o.x, z: o.z, w: o.w, h: o.h, col: '#7ee04a', to: o.crates, lbl: 'Switch' + (own.switches.length > 1 ? ' ' + (i + 1) : '') }));
  own.crates.forEach((o, i) => out.push({ k: 'bc', i, x: o.x, z: o.z, col: '#4a4d57',
    lbl: `Black crate${own.crates.length > 1 ? ' ' + (i + 1) : ''}: ${hiddenWeapon(o.kind) || 'nothing in it'}` }));
  st.inst.forEach((r, i) => out.push({
    k: 'in', i, x: r[1], z: 8 * map.n - r[3], alt: r[2], rot: r[5], m: r[0],
    raw: l.models[r[0]] || '', lbl: modelName(l.models[r[0]]), col: '#a29bfe', small: true,
  }));
  // the level's own HD models that decorate (scene.js): only on a map made for the HD graphics, the only ones that show them
  if (store.view.hd) st.scene.placed.forEach((p, i) => out.push({
    k: 'hm', i, x: p.at[0] * 8, z: 8 * (map.n - p.at[1]), own: p, lbl: ownModelName(p.model), col: '#ff9ee5', small: true,
  }));
  return out;
}
// what stands on the map as scenery, shown and hidden together
export const isScenery = k => k === 'in' || k === 'hm';

// the black crates and switches of the battle whose rules are shown (store.msn)
let things = null, thingsRev = -1;
export function ruleThings() {
  if (thingsRev !== store.rev || !things) {
    things = store.msn && store.msn.model ? specials(store.script()) : { crates: [], switches: [] };
    thingsRev = store.rev;
  }
  return things;
}

// "Tunnel 1, way in" and "way out": the two ends that lead to each other share a number
export function tunnelNames(s10) {
  const group = s10.map(() => 0);
  let n = 0;
  s10.forEach((r, i) => {
    if (!(r[1] & 0x100) || group[i]) return;
    const to = s10[r[0]] && r[0] !== i ? r[0] : -1;
    group[i] = (to >= 0 && group[to]) || ++n;
    if (to >= 0) group[to] = group[i];
  });
  return s10.map((r, i) => {
    const both = r[1] & 0x100 && s10[r[0]] && s10[r[0]][1] & 0x100 && s10[r[0]][0] === i;
    return group[i] ? `Tunnel ${group[i]}, ${both ? 'both ways' : r[1] & 0x100 ? 'way in' : 'way out'}` : 'Way out of no tunnel';
  });
}

// the items the section open (ui.js) has on the map now: what the views draw and pick (models: with the objects' ones,
// also while a row of the panel shows its own list alone)
export function shown(models = false) {
  const v = store.view;
  return items().filter(it => {
    const s = SECTION[it.k];
    if (v.spot !== null) return s === v.spot || models && s === undefined;
    return s === undefined || v.sections.has(s);
  });
}

const toy = id => title((store.cat.toyNames || {})[id] || 'toy ' + id);

// a hidden crate's weapon, by the record's choice 0-9 (ENG FUN_80071650): the map's own two, or a crate recipe's
const RECIPE = [null, null, [0, 0], [1, 0], [3, 0], [0, 1], [1, 1], [3, 1], [5, 0], [5, 1]];
// (or, OWN_TOY + n, toy n of the whole list, the port's addition)
// where it comes from: {own: the map's, or pile and blue: what that pile of crates builds, toy: null when not known here}
export function hiddenSource(which) {
  if (which >= OWN_TOY) return { own: true, toy: which - OWN_TOY };
  if (which < 2) {
    const own = ((store.cat.mapWeapons || {})[store.mission()] || [])[which];
    return { own: true, toy: own === undefined ? null : own };
  }
  const [pile, blue] = RECIPE[which] || [0, 0];
  const pair = store.ed.crates && store.ed.crates[pile];   // without its own recipes, whoever starts the battle picks them
  return { pile, blue, toy: pair ? pair[blue] : null };
}
export function hiddenWeapon(which) {
  const s = hiddenSource(which);
  if (s.own || s.toy !== null) return s.toy === null ? null : toy(s.toy);
  return pileBuilds(s);
}
export function pileBuilds({ pile: r, blue: mega }) {
  return `What ${['1 crate builds', '2 crates side by side build', '2 stacked crates build', '4 flat crates build', '4 crates as a wall build', '8 crates build'][r]}${mega ? ', blue' : ''}`;
}
export const HIDDEN_CHOICES = RECIPE.length;

export function powerupText(t) {
  if (!t) return 'nothing yet';
  const what = t.items.length > 1 ? `one of ${t.items.length} items` : toy(t.items[0]);
  return t.once ? `${what}, once after ${t.start} s` : `${what}, every ${t.every + PERIOD} s`;
}
// the engine adds 400 ticks to the time between two drops: 16 seconds at the European disc's 25 a second
export const PERIOD = 16;

function pointLabel(k, i) {
  const p = store.ed.pts;
  if (k === 'fs') return 'Ending spot ' + (i + 1);
  if (k === 'hw') return 'Item at the start: ' + (hiddenWeapon(p.s2[i][2]) || 'not chosen');
  if (k === 'pu') return 'Power-up: ' + powerupText(p.timers[i]);
  return (k === 'fp' ? 'Forward post ' : 'Home post ') + (i + 1);
}

// move an item to canvas world (wx, wz); mutates store.ed (call via store.apply)
export function moveItem(it, wx, wz) {
  const st = store.ed;
  if (it.k === 's0') {   // the marker is the pad's centre, the record its corner (items)
    wx = Math.max(16, Math.min(map.w - 16, wx));   // its painted square and the ground around it stay on the map (else the art is left out)
    wz = Math.max(16, Math.min(map.w - 16, wz));
    st.s0[it.i][0] = snapPad(w2raw(wx - toCentre()), st.padSize);
    st.s0[it.i][1] = snapPad(w2raw(wz - toCentre()), st.padSize);
  } else if (it.k === 'cz') {
    st.s3[it.i][0] = Math.max(4, Math.min(map.n - 5, Math.round(wx / 8)));
    st.s3[it.i][1] = Math.max(4, Math.min(map.n - 5, Math.round(wz / 8)));
  } else if (it.k === 's6') {
    st.s6.records[it.i][3] = w2raw(wx);
    st.s6.records[it.i][4] = w2raw(wz);
  } else if (LIST[it.k]) {
    const p = st.pts[LIST[it.k]][it.i];
    p[0] = w2raw(wx); p[1] = w2raw(wz);
  } else if (it.k === 'wp') {
    const [r, j] = wpAt(it.i);
    st.pts.s16[r].pts[j] = [w2raw(wx), w2raw(wz)];
  } else if (it.k === 'tr') {
    st.extra[it.i][2] = Math.round(wx) & 0xffff;
    st.extra[it.i][4] = Math.round(8 * map.n - wz) & 0xffff;
  } else if (it.k === 'in') {
    st.inst[it.i][1] = Math.round(wx);
    st.inst[it.i][3] = Math.round(8 * map.n - wz);
  } else if (it.k === 'hm') {
    st.scene.placed[it.i].at = decorationAt(wx, wz);
  } else if (it.k === 'tp') {
    const r = st.s10[it.i];
    const w = r[4] - r[2], h = r[5] - r[3];
    const cx = Math.round(wx / 4), cz = Math.round(wz / 4);   // half-tiles
    r[2] = Math.max(0, Math.min(2 * map.n - w, cx - (w >> 1)));
    r[3] = Math.max(0, Math.min(2 * map.n - h, cz - (h >> 1)));
    r[4] = r[2] + w; r[5] = r[3] + h;
  } else if (isRules(it.k)) {      // a place of the script; a switch painted on the ground stays where its picture is
    const own = ruleThings(), o = (it.k === 'bc' ? own.crates : own.switches)[it.i];
    if (!o || o.painted) return;
    const m = JSON.parse(JSON.stringify(store.script()));
    moveTo(m, `records.${o.ri}.${it.k === 'bc' ? 'crates' : 'zones'}.${o.k}`, wx, wz);
    st.scripts[store.msn.mode] = { ...st.scripts[store.msn.mode], model: m };
    things = null;
  } else if (it.k === 'ea') {
    const [ri, k] = areaAt(it.i), z = store.ownScript().records[ri].zones[k], [x, y] = toZone(wx, wz, z[2], z[3]);
    z[0] = Math.max(0, Math.min(2 * map.n - z[2], x)); z[1] = Math.max(0, Math.min(2 * map.n - 1 - z[3], y));
  }
}

// pad->base claiming preview (engine: each pad claims, in order and
// exclusively, the nearest BSE_* base; extra objects take the team of the
// nearest claimed base). Tile frame: base V = (x/8, 64 - z/8) = marker/8.
export function owner(it) {
  const st = store.ed, l = store.lvl;
  const bases = [];
  st.inst.forEach((r, i) => {
    if ((l.models[r[0]] || '').toUpperCase().startsWith('BSE'))
      bases.push({ i, x: r[1] / 8, z: (8 * map.n - r[3]) / 8 });
  });
  if (!bases.length) return null;
  const taken = new Set(), claimed = [];
  st.s0.forEach((p, ti) => {
    const px = t2w(p[0]) / 8, pz = t2w(p[1]) / 8;
    let bb = null, bd = 1 / 0;
    for (const b of bases) {
      if (taken.has(b.i)) continue;
      const d = (b.x - px) ** 2 + (b.z - pz) ** 2;
      if (d < bd) { bd = d; bb = b; }
    }
    if (bb) { taken.add(bb.i); claimed.push({ team: ti, base: bb }); }
  });
  let best = null, bd = 1 / 0;
  for (const c of claimed) {
    const d = (c.base.x - it.x / 8) ** 2 + (c.base.z - it.z / 8) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return best;   // {team, base:{i, x(tile), z(tile)}}
}


// Animated tiles (water, pad arrows) under a pad's 2x2 tiles. Dropping a
// pad on water is a trap: the save repaints those tiles and drops their water
// animation, so the pool stops being drawn while the terrain keeps behaving
// like liquid — invisible zones that kill you.
export function padWaterWarning(wx, wz) {
  const l = store.lvl;
  if (!l || !l.animTiles || !l.animWater) return '';
  const n = store.ed.padSize, cx = Math.round(wx / 8 - n / 2), cz = Math.round(wz / 8 - n / 2);
  const hits = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const t = (cz + j) * map.n + (cx + i);
    if (l.animWater.includes(t)) hits.push([cx + i, cz + j]);
  }
  return hits.length
    ? 'This team stands on water. The water would stop being drawn but still kill whoever walks there: move the team onto dry land.'
    : '';
}

export function heightAt(tx, tz) {
  const hm = store.hm;
  if (!hm) return 0;
  const x = Math.max(0, Math.min(map.n - .001, tx)), z = Math.max(0, Math.min(map.n - .001, tz));
  const i = x | 0, j = z | 0, fx = x - i, fz = z - j;
  const V = map.n + 1;
  return (hm[j * V + i] * (1 - fx) * (1 - fz) + hm[j * V + i + 1] * fx * (1 - fz)
        + hm[(j + 1) * V + i] * (1 - fx) * fz + hm[(j + 1) * V + i + 1] * fx * fz) / 8;
}

// ---- mutations used by the Catalog (call via store.apply) ----
// wx/wz are optional canvas-world coordinates (512 units); default = center.

export function addUnit(type, team, wx, wz) {
  const st = store.ed;
  st.s6.records.push([type, team, 0,
    wx !== undefined ? w2raw(wx) : 0, wz !== undefined ? w2raw(wz) : 0]);
  countSides();
  store.sel = { k: 's6', i: st.s6.records.length - 1 };
}

// the number of sides the placed units are of, next to their count in the file: at least the ones used
export function countSides() {
  const s6 = store.ed.s6;
  s6.extra = Math.max(s6.extra || 0, ...s6.records.map(r => r[1] + 1));
}

// ---- the lists of points (store.ed.pts) ----
export const MOST = { fs: 32, hw: 32, pu: 32, fp: 64, hp: 64 };   // tools/tb_pld.py POINTS
export const ONE = { fs: 'an ending spot', hw: 'an item', pu: 'a power-up', fp: 'a forward post', hp: 'a home post' };
export const MAX_ROUTES = 10, MAX_WAYPOINTS = 128;
const POWERUP = { once: false, every: 14, start: 10, end: 0, items: [66] };   // a drop every 30 s, first after 10

// a point of kind k at canvas world (wx, wz); an error text when it can't be
export function addPoint(k, wx, wz) {
  const p = store.ed.pts, list = p[LIST[k]];
  if (list.length >= MOST[k]) return `A map has room for ${MOST[k]} of these.`;
  const at = [w2raw(wx), w2raw(wz)];
  if (k === 'hw') at.push(2);
  list.push(at);
  if (k === 'pu') { p.timers.push({ ...POWERUP, items: POWERUP.items.slice() }); p.timersTouched = true; }
  store.sel = { k, i: list.length - 1 };
  store.group = [];
  return null;
}

// a waypoint at the end of route r, or the first of a new route (r < 0); returns the route's index, or an error text
export function addWaypoint(r, wx, wz) {
  const rs = store.ed.pts.s16;
  if (r < 0) {
    if (rs.length >= MAX_ROUTES) return `A map has room for ${MAX_ROUTES} routes.`;
    rs.push({ loop: true, pts: [] });
    r = rs.length - 1;
  }
  if (rs[r].pts.length >= MAX_WAYPOINTS) return `A route has room for ${MAX_WAYPOINTS} points.`;
  rs[r].pts.push([w2raw(wx), w2raw(wz)]);
  store.sel = { k: 'wp', i: r * WP + rs[r].pts.length - 1 };
  store.group = [];
  return r;
}

export function deleteRoute(r) {
  const st = store.ed;
  st.pts.s16.splice(r, 1);
  for (const u of st.s6.records) {   // a unit names its route by its place in the list, from 1
    if (u[2] === r + 1) u[2] = 0;
    else if (u[2] > r + 1) u[2]--;
  }
}

export function addObject(modelIdx, wx, wz) {
  const st = store.ed;
  const tpl = st.inst.find(r => r[0] === modelIdx);
  const r = tpl ? tpl.slice() : [modelIdx, 0, 0, 0, defaultProfile(store.lvl.models[modelIdx]), 0, 0];
  r[1] = wx !== undefined ? Math.round(wx) : 4 * map.n;
  r[3] = wz !== undefined ? Math.round(8 * map.n - wz) : 4 * map.n;
  // snap the altitude to the terrain (vanilla objects sit exactly on it)
  r[2] = Math.round(heightAt(r[1] / 8, (8 * map.n - r[3]) / 8) * 8);
  st.inst.push(r);
  store.sel = { k: 'in', i: st.inst.length - 1 };
  return !!tpl;
}

// one of the level's own HD models as a decoration
const decorationAt = (wx, wz) => [wx / 8, map.n - wz / 8].map(v => Math.round(Math.max(0, Math.min(map.n, v)) * 100) / 100);
export const MOST_DECORATIONS = 8192;
export function addDecoration(model, wx, wz) {
  const list = store.ed.scene.placed;
  if (list.length >= MOST_DECORATIONS) return `A map has room for ${MOST_DECORATIONS} decorations.`;
  list.push({ model, at: decorationAt(wx, wz), shadow: 1 });
  store.sel = { k: 'hm', i: list.length - 1 };
  return null;
}

export function addExtra(type, team = 0, wx, wz) {
  const st = store.ed;
  st.extra.push(newRecord(type, wx !== undefined ? Math.round(wx) & 0xffff : 4 * map.n,
    wz !== undefined ? Math.round(8 * map.n - wz) & 0xffff : 4 * map.n, team));
  store.sel = { k: 'tr', i: st.extra.length - 1 };
}

export function addTeam() {
  const st = store.ed, l = store.lvl, parts = [];
  st.s0.push([CORNER[st.padSize], CORNER[st.padSize], 0x200, 0x200]);   // near center
  const p = st.s0[st.s0.length - 1];
  const px = t2w(p[0]) / 8, pz = t2w(p[1]) / 8;   // pad tile
  const bi = st.inst.findIndex(r => (l.models[r[0]] || '').toUpperCase().startsWith('BSE'));
  if (bi >= 0) {
    const b = st.inst[bi].slice();
    b[1] = Math.round(8 * (px + 4)); b[3] = Math.round(8 * map.n - 8 * pz);
    st.inst.push(b); parts.push('base');
  }
  const fi = st.inst.findIndex(r => (l.models[r[0]] || '') === 'base_flag');
  if (fi >= 0) {
    const f = st.inst[fi].slice();
    f[1] = Math.round(8 * (px + 2)); f[3] = Math.round(8 * map.n - 8 * (pz + 2));
    st.inst.push(f); parts.push('flag');
  }
  store.sel = { k: 's0', i: st.s0.length - 1 };
  return parts;
}

export function addZone() {
  const st = store.ed;
  if (!st.s3.length) return false;
  st.s3.push([map.n / 2, map.n / 2]);
  st.zcfg.push(st.zcfg[0] ? st.zcfg[0].slice() : null);
  st.zcfgTouched = true;
  store.sel = { k: 'cz', i: st.s3.length - 1 };
  return true;
}

export function addDefenses(type) {
  const st = store.ed, l = store.lvl;
  const all = items();
  const bases = all.filter(o => o.k === 'in'
    && (l.models[st.inst[o.i][0]] || '').toUpperCase().startsWith('BSE'));
  if (!bases.length) return 0;
  const pads = all.filter(o => o.k === 's0');
  const done = new Set();
  let n = 0;
  for (const s of pads) {
    let bb = null, bd = 1 / 0;
    for (const b of bases) {
      const d = (b.x - s.x) ** 2 + (b.z - s.z) ** 2;
      if (d < bd) { bd = d; bb = b; }
    }
    if (!bb || done.has(bb.i)) continue;
    done.add(bb.i);
    for (const [dx, dz] of [[28, -28], [-28, 28]]) {
      st.extra.push(newRecord(type, Math.round(bb.x + dx) & 0xffff, Math.round(8 * map.n - (bb.z + dz)) & 0xffff, s.i + 1));
      n++;
    }
  }
  return n;
}

// new teleport PAIR: entrance + paired exit, both 1x1 half-tile, linked
export function addTeleportPair(wx, wz) {
  const st = store.ed, n = st.s10.length;
  const hx = Math.max(0, Math.min(2 * map.n - 2, Math.round(wx / 4)));
  const hz = Math.max(0, Math.min(2 * map.n - 2, Math.round(wz / 4)));
  st.s10.push([n + 1, 0x103, hx, hz, hx + 1, hz + 1]);              // entrance
  st.s10.push([n, 0x003, Math.min(2 * map.n - 2, hx + 8), hz, Math.min(2 * map.n - 1, hx + 9), hz + 1]); // exit
  store.sel = { k: 'tp', i: n };
  return n;
}

export function duplicateSel() {
  const st = store.ed, sel = store.sel;
  if (!sel) return;
  if (isRules(sel.k)) { store.sel = null; return; }
  if (sel.k === 's6') {
    const r = st.s6.records[sel.i].slice(); r[3] = (r[3] + 1024) & 0xffff;
    st.s6.records.push(r); store.sel = { k: 's6', i: st.s6.records.length - 1 };
  } else if (sel.k === 'tr') {
    const r = st.extra[sel.i].slice(); r[2] = (r[2] + 8) & 0xffff;
    st.extra.push(r); store.sel = { k: 'tr', i: st.extra.length - 1 };
  } else if (sel.k === 'in') {
    const r = st.inst[sel.i].slice(); r[1] -= 8;
    st.inst.push(r); store.sel = { k: 'in', i: st.inst.length - 1 };
  } else if (sel.k === 'hm') {
    const list = st.scene.placed, p = list[sel.i];
    if (list.length >= MOST_DECORATIONS) { store.sel = null; return; }
    list.push({ ...p, at: [p.at[0] >= map.n - 1 ? p.at[0] - 1 : p.at[0] + 1, p.at[1]] });
    store.sel = { k: 'hm', i: list.length - 1 };
  } else if (sel.k === 'cz') {
    const r = st.s3[sel.i].slice();
    if (r.length < 3) r[2] = sel.i;   // il server clona la FORMA di questa zona
    r[0] = Math.min(59, r[0] + 4);
    st.s3.push(r);
    st.zcfg.push(st.zcfg[sel.i] ? st.zcfg[sel.i].slice() : null);
    st.zcfgTouched = true;
    store.sel = { k: 'cz', i: st.s3.length - 1 };
  } else if (sel.k === 'ea') {
    try { store.sel = { k: 'ea', i: areaIndex(copyArea(store.ownScript(), ...areaAt(sel.i)), 0) }; } catch (e) { store.sel = null; }      // no room
  } else if (sel.k === 's0') {
    // beside it, clear of the first one and all on the map (moveItem)
    const it = items().find(o => o.k === 's0' && o.i === sel.i), i = st.s0.length;
    st.s0.push(st.s0[sel.i].slice());
    moveItem({ k: 's0', i }, it.x + (it.x + 32 <= map.w - 16 ? 32 : -32), it.z);
    store.sel = { k: 's0', i };
  } else if (LIST[sel.k]) {
    const list = st.pts[LIST[sel.k]];
    if (list.length >= MOST[sel.k]) { store.sel = null; return; }
    const p = list[sel.i].slice();
    p[0] = (p[0] + 1024) & 0xffff;
    list.push(p);
    if (sel.k === 'pu') {
      const t = st.pts.timers[sel.i];
      st.pts.timers.push(t ? { ...t, items: t.items.slice() } : null);
      st.pts.timersTouched = true;
    }
    store.sel = { k: sel.k, i: list.length - 1 };
  } else if (sel.k === 'wp') {   // a waypoint more, half way to the next one
    const [r, j] = wpAt(sel.i), pts = st.pts.s16[r].pts;
    if (pts.length >= MAX_WAYPOINTS) { store.sel = null; return; }
    const a = pts[j], b = pts[(j + 1) % pts.length];
    pts.splice(j + 1, 0, pts.length > 1 ? [0, 1].map(c => Math.round((tos16(a[c]) + tos16(b[c])) / 2) & 0xffff)
      : [(a[0] + 1024) & 0xffff, a[1]]);
    store.sel = { k: 'wp', i: sel.i + 1 };
  }
}

export const OF_RULES = 'A black crate and its switch belong to a rule: copy it or take it out in Rules.';
export function deleteSel() {
  const st = store.ed, sel = store.sel;
  if (!sel) return null;
  if (isRules(sel.k)) return OF_RULES;
  if (sel.k === 's6') st.s6.records.splice(sel.i, 1);
  else if (sel.k === 'tr') st.extra.splice(sel.i, 1);
  else if (sel.k === 'in') st.inst.splice(sel.i, 1);
  else if (sel.k === 'hm') st.scene.placed.splice(sel.i, 1);
  else if (sel.k === 'ea') {
    try { removeArea(JSON.parse(JSON.stringify(store.script())), ...areaAt(sel.i)); } catch (e) { return e.message[0].toUpperCase() + e.message.slice(1) + '.'; }
    removeArea(store.ownScript(), ...areaAt(sel.i));
  }
  else if (sel.k === 'cz') {
    if (st.s3.length <= 1) return 'A map needs at least one crate zone.';
    st.s3.splice(sel.i, 1); st.zcfg.splice(sel.i, 1); st.zcfgTouched = true;
  } else if (sel.k === 's0') {
    if (st.s0.length <= 1) return 'A map needs at least one team.';
    st.s0.splice(sel.i, 1);
  } else if (LIST[sel.k]) {
    if (sel.k === 'fs' && st.pts.s1.length <= 1) return 'A map needs at least one ending spot.';
    st.pts[LIST[sel.k]].splice(sel.i, 1);
    if (sel.k === 'pu') { st.pts.timers.splice(sel.i, 1); st.pts.timersTouched = true; }
  } else if (sel.k === 'wp') {
    const [r, j] = wpAt(sel.i);
    st.pts.s16[r].pts.splice(j, 1);
    if (!st.pts.s16[r].pts.length) deleteRoute(r);
  } else if (sel.k === 'tp') {
    // remove the zone AND anything pointing at it, then renumber dest
    const drop = new Set([sel.i]);
    st.s10.forEach((r, k) => { if (r[0] === sel.i) drop.add(k); });
    const keep = st.s10.filter((_, k) => !drop.has(k));
    const remap = new Map();
    let n = 0;
    st.s10.forEach((_, k) => { if (!drop.has(k)) remap.set(k, n++); });
    for (const r of keep) r[0] = remap.has(r[0]) ? remap.get(r[0]) : 0;
    st.s10 = keep;
  }
  store.sel = null;
  return null;
}

// ---- several items at once (the Select tool: a rectangle dragged from empty ground, Shift+click) ----
// store.group holds them ({k, i}) when there are two or more; store.sel is then one of them (the Inspector's).

// the items selected now: the group, or the one selected
export function selection() {
  if (store.group && store.group.length) return store.group;
  return store.sel ? [store.sel] : [];
}

export function isSelected(it) {
  return selection().some(s => s.k === it.k && s.i === it.i);
}

export function setSelection(list) {
  store.group = list.length > 1 ? list.map(s => ({ k: s.k, i: s.i })) : [];
  store.sel = list.length ? { k: list[0].k, i: list[0].i } : null;
}

// Shift+click: the item in or out of the selection
export function toggleSelected(it) {
  const cur = selection().slice();
  const j = cur.findIndex(s => s.k === it.k && s.i === it.i);
  if (j >= 0) cur.splice(j, 1); else cur.push({ k: it.k, i: it.i });
  setSelection(cur);
}

// the items whose marker is inside the rectangle (canvas world units); add: to the selection there is
export function selectRect(x0, z0, x1, z1, add, showObjects = true) {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1), az = Math.min(z0, z1), bz = Math.max(z0, z1);
  const hit = shown().filter(it => (showObjects || !isScenery(it.k))
    && it.x >= ax && it.x <= bx && it.z >= az && it.z <= bz);
  const cur = add ? selection().slice() : [];
  for (const it of hit) if (!cur.some(s => s.k === it.k && s.i === it.i)) cur.push({ k: it.k, i: it.i });
  setSelection(cur);
  return hit.length;
}

export function clearSelection() { setSelection([]); }

// a drag of the selection: where each item was when it started (moveSelectionBy moves them from there)
export function selectionStart() {
  const all = items();
  return selection().map(s => all.find(o => o.k === s.k && o.i === s.i)).filter(Boolean)
    .map(it => ({ it, x: it.x, z: it.z }));
}

export function moveSelectionBy(start, dx, dz) {
  for (const s of start)
    moveItem(s.it, Math.max(0, Math.min(8 * map.n, s.x + dx)), Math.max(0, Math.min(8 * map.n, s.z + dz)));
}

// Duplicate / Delete on everything selected (the Inspector's buttons, Ctrl+D, Delete)
export function duplicateSelection() {
  const list = selection().slice(), made = [];
  list.sort((a, b) => b.i - a.i);   // a new waypoint moves the ones after it on
  for (const s of list) {
    store.sel = { k: s.k, i: s.i };
    duplicateSel();
    if (!store.sel) continue;
    if (s.k === 'wp') for (const m of made)
      if (m.k === 'wp' && wpAt(m.i)[0] === wpAt(s.i)[0]) m.i++;
    made.push(store.sel);
  }
  setSelection(made);
}

export function deleteSelection() {
  const list = selection().slice();
  if (list.length <= 1) { const e = deleteSel(); store.group = []; return e; }
  const st = store.ed, notes = [];
  // highest index first in each list, so the others keep theirs; teleports together (they point at each other)
  const tps = new Set(list.filter(s => s.k === 'tp').map(s => s.i));
  const rest = list.filter(s => s.k !== 'tp').sort((a, b) => b.i - a.i);
  for (const s of rest) {
    if (s.k === 's0' && st.s0.length <= 1) { notes.push('A map needs at least one team: one is kept.'); continue; }
    if (s.k === 'cz' && st.s3.length <= 1) { notes.push('A map needs at least one crate zone: one is kept.'); continue; }
    store.sel = { k: s.k, i: s.i };
    const e = deleteSel();
    if (e) notes.push(e);
  }
  if (tps.size) {
    const drop = new Set(tps);
    st.s10.forEach((r, k) => { if (tps.has(r[0])) drop.add(k); });
    const remap = new Map();
    let n = 0;
    st.s10.forEach((_, k) => { if (!drop.has(k)) remap.set(k, n++); });
    const keep = st.s10.filter((_, k) => !drop.has(k));
    for (const r of keep) r[0] = remap.has(r[0]) ? remap.get(r[0]) : 0;
    st.s10 = keep;
  }
  setSelection([]);
  return notes.length ? [...new Set(notes)].join(' ') : null;
}

// ---- quick placing (B / C at the pointer, right-click on the ground): a team kit or a crate zone where you point ----
// wx, wz: canvas world (512 units). The new pieces come out selected together, so one drag moves them all.
export function addTeamAt(wx, wz) {
  const st = store.ed, nInst = st.inst.length;
  const parts = addTeam();
  const all = items();
  const pad = all.find(o => o.k === 's0' && o.i === st.s0.length - 1);
  const dx = wx - pad.x, dz = wz - pad.z;
  const made = [{ k: 's0', i: pad.i }];
  for (let i = nInst; i < st.inst.length; i++) made.push({ k: 'in', i });
  for (const s of made) {
    const it = items().find(o => o.k === s.k && o.i === s.i);
    moveItem(it, Math.max(8, Math.min(map.w - 8, it.x + dx)), Math.max(8, Math.min(map.w - 8, it.z + dz)));
  }
  joinSide();
  if (wantsCrates() && !cratesNear(teamParts()[pad.i]) && !addPart(pad.i, 'crates')) {
    made.push({ k: 'cz', i: st.s3.length - 1 });
    parts.push('crate zone');
  }
  store.group = made.length > 1 ? made : [];
  store.sel = made[0];
  return parts;
}

// a crate zone with the usual settings (3 crates at the start, then one every 6 s) at the pointer
export function addZoneAt(wx, wz, preset) {
  const st = store.ed;
  if (!addZone()) return false;
  const i = st.s3.length - 1;
  moveItem({ k: 'cz', i }, wx, wz);
  if (preset) { st.zcfg[i] = preset.slice(); st.zcfgTouched = true; }
  store.group = [];
  store.sel = { k: 'cz', i };
  return true;
}
