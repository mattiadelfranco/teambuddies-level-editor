// The teams of the level: one per pad, in the pads' order (no DOM here: the list itself is teamlist.js).
//
// A pad's record in store.ed.s0 is the file's four numbers and two of the editor's own, which so follow the pad when it
// is copied, moved up the list or undone: [x, z, w, h, WAS, SIDE]. WAS: the team it was when the level was read (none:
// a new one), for the goals in the battle's script; SIDE: its side when the alliances are sides.
// store.ed.teams (from /api/teams): room (the most teams on this map), wrong (what the
// map said when it was read, if more teams than it has pads; else 0), starts ('fixed'
// or 'shuffled'), buddies (the most a team can have, 4 to 12), allies ('none', 'sides' or 'custom': made by hand in the script), battles (their names), and
// alliesTouched.
import { store, tos16, CORNER } from './store.js';
import * as It from './items.js';
import { COLOURS } from './teamcolours.js';
import { map } from './size.js';

export const WAS = 4, SIDE = 5;
// The pads' colours: the game's numbers of the ones its first four players have, then of the others as a battle gives them
const OF_PADS = [0, 7, 2, 8, 1, 4, 5, 6, 10, 11, 12, 13];
export const COLORS = OF_PADS.map(n => COLOURS[n].cloth);
const DARK = 80;         // a colour less bright than this, of 255, has its number in white
const brightness = c => [[1, .3], [3, .59], [5, .11]].reduce((sum, [at, part]) => sum + part * parseInt(c.slice(at, at + 2), 16), 0);
export const colourOf = i => OF_PADS[i % OF_PADS.length];      // the game's number of a team's colour
export const chipStyle = i => `background:${COLORS[i % COLORS.length]}${brightness(COLORS[i % COLORS.length]) < DARK ? ';color:#fff' : ''}`;      // of the square with a team's number
export const SIDE_NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];
const FAR = 24 * 8;      // the farthest a base has its nearest crate zone in the game's own maps: 23 tiles

export const count = () => Math.min(store.ed.s0.length, store.ed.teams.room);
const tag = s0 => s0.forEach((p, i) => { p[WAS] = i; });

// the level's teams as the server has them; the pads get their two extra numbers
export function start(ed, t) {
  tag(ed.s0);
  const sides = Array.isArray(t.sides) ? t.sides : null;
  if (sides) ed.s0.forEach((p, i) => { p[SIDE] = sides[i] === undefined ? i % 2 : sides[i]; });
  const n = Math.min(ed.s0.length, t.room);
  ed.teams = { room: t.room, wrong: t.set !== null && t.set > n ? t.set : 0, starts: t.starts, buddies: t.buddies, battles: t.battles,
    allies: sides ? 'sides' : t.sides === 'custom' ? 'custom' : 'none', alliesTouched: false };
}

// what /api/save needs of them
export function edits(ed) {
  const t = ed.teams, n = count(), seen = new Set();
  const order = ed.s0.slice(0, n).map(p => {
    const was = p[WAS];
    if (was === undefined || seen.has(was)) return -1;   // a copy: its first one is the team it was
    seen.add(was);
    return was;
  });
  const out = { order, starts: t.starts, buddies: t.buddies };
  const sides = sidesNow();
  if (n > 1 && (t.alliesTouched || sides)) out.sides = sides;
  return out;
}
export function saved(ed) {
  tag(ed.s0);
  ed.teams.wrong = 0;
  ed.teams.alliesTouched = false;
}

// ---- alliances ----
// a side per team, null when everyone is on their own or the script's are kept
export function sidesNow() {
  if (store.ed.teams.allies !== 'sides') return null;
  const s = store.ed.s0.slice(0, count()).map(p => p[SIDE] || 0);
  return new Set(s).size > 1 ? s : null;
}
export function setAllies(kind) {
  const t = store.ed.teams;
  t.allies = kind;
  t.alliesTouched = true;
  if (kind === 'sides') store.ed.s0.forEach((p, i) => { p[SIDE] = i % 2; });
}
// team i to a side; an error text when it would leave nobody to fight
export function setSide(i, side) {
  const s = store.ed.s0.slice(0, count()).map(p => p[SIDE] || 0);
  s[i] = side;
  if (new Set(s).size < 2) return 'One side needs somebody to fight: move another team first.';
  store.ed.s0[i][SIDE] = side;
  store.ed.teams.alliesTouched = true;
  return null;
}

// ---- what each team has ----
const isHouse = r => /^BSE/i.test(store.lvl.models[r[0]] || '');
const isFlag = r => store.lvl.models[r[0]] === 'base_flag';
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// [{pad, house, flag, zone}] by team, items or null: each pad in its turn takes the nearest house and flag pole no
// other has taken (GAME 800E3214); crates come from the nearest zone, which teams may share
export function parts() {
  const all = It.items(), st = store.ed, used = new Set();
  const nearest = (from, list) => list.reduce((b, o) => (!b || near(from, o) < near(from, b) ? o : b), null);
  const take = (pad, is) => {
    const got = nearest(pad, all.filter(o => o.k === 'in' && !used.has(o.i) && is(st.inst[o.i])));
    if (got) used.add(got.i);
    return got;
  };
  return all.filter(o => o.k === 's0').map(pad => ({
    pad, house: take(pad, isHouse), flag: take(pad, isFlag), zone: nearest(pad, all.filter(o => o.k === 'cz')),
  }));
}
// the game's number of the colour that a battle gives to each house and flag pole, by its place in the level's list; one that no
// team takes is not there
export function coloursOfThings() {
  const of = new Map();
  parts().forEach(({ house, flag }, team) => { for (const thing of [house, flag]) if (thing) of.set(thing.i, colourOf(team)); });
  return of;
}
export const cratesNear = p => !!p.zone && near(p.pad, p.zone) <= FAR;
// Bomb Ball alone needs no crates: none of the game's maps for it has a zone
export const wantsCrates = () => !(store.ed.teams.battles.length && store.ed.teams.battles.every(b => b === 'bombball'));

// the items that are team i's alone: its zone only when no other team's crates come from it
export function ownParts(i) {
  const all = parts(), p = all[i];
  const own = [p.pad, p.house, p.flag].filter(Boolean);
  if (cratesNear(p) && !all.some((q, j) => j !== i && q.zone && q.zone.i === p.zone.i)) own.push(p.zone);
  return own;
}

// ---- changes (inside store.apply) ----
export function moveTeam(from, to) {
  const s0 = store.ed.s0;
  if (from === to || !s0[from] || to < 0 || to >= s0.length) return;
  s0.splice(to, 0, s0.splice(from, 1)[0]);
  store.sel = { k: 's0', i: to };
  store.group = [];
}
export function makePlayer1(i) {
  moveTeam(i, 0);
  store.ed.teams.starts = 'fixed';
}

// every pad to the size of 2 x 2 or 3 x 3 crates. The first has its middle where four tiles meet, the other on a tile's:
// a pad goes half a tile towards the middle of the map, away from its house, and back out when it is made small again
export function setPadSize(size) {
  const ed = store.ed, was = ed.padSize;
  if (size === was) return;
  const to = raw => {
    const first = Math.floor(map.m + tos16(raw) / 512), middle = first + was / 2;
    const now = size === 3 ? (middle <= map.m ? first : first - 1) : (middle <= map.m + .5 ? first : first + 1);
    return (Math.max(0, Math.min(map.n - size, now)) - map.m) * 512 + CORNER[size] & 0xffff;
  };
  const tile = p => (map.m + Math.floor(tos16(p[1]) / 512)) * map.n + map.m + Math.floor(tos16(p[0]) / 512);
  const raw = t => (t - map.m) * 512 + CORNER[2] & 0xffff;
  for (const p of ed.s0) {
    const old = p.slice(0, 2), saved = (store.lvl.smallPads || {})[tile(p)];
    const back = size === 2 && (ed.smallPads[tile(p)] || (saved != null && [raw(saved % map.n), raw(saved / map.n | 0)]));
    [p[0], p[1]] = back || old.map(to);              // one that was not moved goes back exactly
    if (size === 3) ed.smallPads[tile(p)] = old;
  }
  ed.padSize = size;
}

export function deleteTeam(i) {
  if (store.ed.s0.length <= 1) return 'A map needs at least one team.';
  let own = ownParts(i);
  if (store.ed.s3.length <= 1) own = own.filter(o => o.k !== 'cz');
  It.setSelection(own.map(o => ({ k: o.k, i: o.i })));
  const err = It.deleteSelection();
  const st = store.ed;
  if (st.teams.allies === 'sides' && !sidesNow()) setAllies('none');   // one side was left
  return err;
}

// a copy of team i, its parts where they are around its pad, with the pad at (wx, wz)
export function copyTeam(i, wx, wz) {
  if (!room()) return FULL();
  const own = ownParts(i), pad = own[0], st = store.ed, made = [];
  const list = { s0: st.s0, in: st.inst, cz: st.s3 };
  for (const o of own) {
    const rec = list[o.k][o.i].slice();
    if (o.k === 's0') rec.length = 4;
    if (o.k === 'cz') {
      if (rec.length < 3) rec[2] = o.i;   // the server copies this zone's shape
      st.zcfg.push(st.zcfg[o.i] ? st.zcfg[o.i].slice() : null);
      st.zcfgTouched = true;
    }
    list[o.k].push(rec);
    const it = { ...o, i: list[o.k].length - 1 };
    It.moveItem(it, clamp(o.x + wx - pad.x), clamp(o.z + wz - pad.z));
    ground(it);
    made.push({ k: it.k, i: it.i });
  }
  joinSide();
  It.setSelection(made);
  return null;
}

// what a team is missing, put by its pad: 'house', 'flag' or 'crates'; an error text when the level has none to copy
export function addPart(i, what) {
  const st = store.ed, pad = parts()[i].pad;
  if (what === 'crates') {
    if (!It.addZone()) return 'This map has no crate zone to copy the shape of.';
    const z = { k: 'cz', i: st.s3.length - 1 }, d = Math.hypot(map.w / 2 - pad.x, map.w / 2 - pad.z) || 1;
    It.moveItem(z, pad.x + (map.w / 2 - pad.x) / d * 64, pad.z + (map.w / 2 - pad.z) / d * 64);   // 8 tiles towards the middle
    store.group = [];
    store.sel = z;
    return null;
  }
  const from = st.inst.find(what === 'house' ? isHouse : isFlag);
  if (!from) return `This map has no ${what} to copy. Take one from another map: Things, From other maps.`;
  st.inst.push(from.slice());
  const it = { k: 'in', i: st.inst.length - 1 };
  It.moveItem(it, clamp(pad.x + (what === 'house' ? 32 : 16)), clamp(pad.z + (what === 'house' ? 0 : 16)));
  ground(it);
  store.group = [];
  store.sel = it;
  return null;
}

export const room = () => store.ed.s0.length < store.ed.teams.room;
export const FULL = () => `This map has room for ${store.ed.teams.room} teams.`;

// the newest team goes to the side with the fewest
export function joinSide() {
  const st = store.ed;
  if (st.teams.allies !== 'sides') return;
  const size = [0, 0];
  for (const p of st.s0.slice(0, -1)) size[p[SIDE] || 0] = (size[p[SIDE] || 0] || 0) + 1;
  st.s0[st.s0.length - 1][SIDE] = size.indexOf(Math.min(...size));
}

const clamp = v => Math.max(8, Math.min(map.w - 8, v));
function ground(it) {
  if (it.k !== 'in') return;
  const r = store.ed.inst[it.i];
  r[2] = Math.round(It.heightAt(r[1] / 8, (8 * map.n - r[3]) / 8) * 8);
}
