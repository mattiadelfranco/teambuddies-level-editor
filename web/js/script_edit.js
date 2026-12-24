// Goals and rules added to, copied in and taken out of a mission script (store.script()'s model). A record names
// another by its place among the records of its own type (docs/FORMATS.md, "Mission script"), so new ones go at the
// end and taking one out renumbers what names the later ones. No page here: ui.js asks for the places on the map.
import { counted, ofType, isAction, toObject, toCell, toZone, wanted } from './script.js';
import { map as MAP } from './size.js';

const EMPTY_RULE = () => ({
  t: 1, mode: -1, ownerPoints: 0, otherPoints: 0, unread: [0, 0], zones: [], unitsRandom: [], unitsAt: [], conds: [],
  objs: [], props: [], crates: [], anims: [], rearm: [], strengths: [], spawnProps: [],
});
const EMPTY_SENSOR = () => ({
  t: 3, id: 0, mode: 0, scope: 0, enabled: -1, strength: 0, owner: -1, units: [], teams: [], props: [], items: [], zones: [],
});
const EMPTY_ENDING = () => ({
  t: 5, conds: [], teams: [0], unlocks: [], missions: [], loseMsg: 255, winMsg: 255, screen: 255, unread: [255, 255],
});
const MAX_START = 4;     // the loader's room for start actions (ENG 8006fda8)
// about twice the longest lists of the game's own scripts: the engine's memory for more was not tried
const MAX_RECORDS = { 1: 36, 3: 34, 4: 100, 5: 12, 6: 12 };
const NAMES = { 1: 'rules', 3: 'zones, clocks and counters', 4: 'conditions', 5: 'goals', 6: 'goals' };
const EVERY_TEAM = [[0, 0], [1, 0], [2, 0], [3, 0]];
const side = mode => (mode === 4 ? 4 : 8);     // a new zone's, half-tiles: Domination's zones are 4

const clone = v => JSON.parse(JSON.stringify(v));

// ---- records ----
export function add(m, rec) {
  const n = ofType(m, rec.t).length;
  if (n >= (MAX_RECORDS[rec.t] || 100)) throw new Error(`no room for more ${NAMES[rec.t] || 'records'} in this script`);
  if (rec.t === 3) rec.id = n;
  m.records.push(rec);
  return n;
}
export const sensor = (m, o) => add(m, { ...EMPTY_SENSOR(), ...o });
export const cond = (m, a, op, value = -1) => add(m, { t: 4, a, op, value, b: -1 });
const rule = (m, o) => add(m, { ...EMPTY_RULE(), ...o });
export const ending = (m, o) => add(m, { ...EMPTY_ENDING(), ...o });
const counter = m => sensor(m, {});
const clock = m => sensor(m, { mode: 5 });
// p: its middle, and its size w x h in half-tiles when it has one of its own
function zoneAt(m, mode, p, o = {}) {
  const w = p.w || side(mode), h = p.h || side(mode);
  return sensor(m, { mode, scope: 1, teams: clone(EVERY_TEAM), zones: [[...toZone(p.x, p.z, w, h), w, h]], ...o });
}
function atStart(m, c) {
  if (m.start.length >= MAX_START) throw new Error(`this script already does ${MAX_START} things at the start, the most there is room for`);
  m.start.push(c);
}

// every place that names a record of type t: fn(number) gives the new number, or null to drop the mention
function renumber(m, t, fn) {
  const list = (o, k) => { o[k] = o[k].map(fn).filter(n => n !== null); };
  const one = (o, k) => { if (o[k] >= 0) { const n = fn(o[k]); o[k] = n === null ? -1 : n; } };
  if (t === 4) list(m, 'start');
  if (t === 3) one(m, 'hudSensor');
  for (const r of m.records) {
    if (t === 4 && r.conds) list(r, 'conds');
    if (t === 1 && r.t === 1) list(r, 'rearm');
    if (t === 10 && r.t === 1) list(r, 'anims');
    if (t === 3 && r.t === 4) { one(r, 'a'); one(r, 'b'); }
    if (t === 3 && r.t === 1) r.strengths = r.strengths.map(([s, v]) => [fn(s), v]).filter(([s]) => s !== null);
  }
}
function drop(m, t, n) {
  m.records.splice(ofType(m, t)[n].ri, 1);
  renumber(m, t, k => (k === n ? null : k > n ? k - 1 : k));
  if (t === 3) ofType(m, 3).forEach(({ r }, i) => { r.id = i; });
}

const readers = (m, c) => m.records.filter(r => r.conds && r.conds.includes(c)).length + (m.start.includes(c) ? 1 : 0);

// GAME 800efa10: a rule that gives points looks for the zone in its own conditions, else in another rule that has one
// and shares its clock; with none it reads through a null pointer
export function lacksZone(m, r) {
  if (!r.ownerPoints && !r.otherPoints) return false;
  const conds = ofType(m, 4), sensors = ofType(m, 3);
  const own = x => x.conds.map(c => conds[c].r);
  if (own(r).some(c => c.op === 13 || c.op === 0 && c.a >= 0 && sensors[c.a].r.zones.length)) return false;
  const clocks = own(r).map(c => c.a).filter(a => a >= 0 && sensors[a].r.mode === 5);
  return !ofType(m, 1).some(({ r: x }) => x !== r && own(x).some(c => c.op === 13) && own(x).some(c => clocks.includes(c.a)));
}

// a goal or rule goes, with the conditions, zones, clocks and counters that only it used
export function removeRecord(m, ri) {
  const rec = m.records[ri], n = ofType(m, rec.t).findIndex(x => x.ri === ri);
  const mine = [...new Set(rec.conds)], fine = new Set(ofType(m, 1).filter(x => !lacksZone(m, x.r)).map(x => x.r));
  drop(m, rec.t, n);
  const sensors = new Set();
  for (const c of mine.sort((a, b) => b - a)) {       // from the last: the others keep their numbers
    if (readers(m, c)) continue;
    const { r } = ofType(m, 4)[c];
    for (const s of [r.a, r.b]) if (s >= 0) sensors.add(s);
    drop(m, 4, c);
  }
  for (const s of [...sensors].sort((a, b) => b - a)) {
    const { r } = ofType(m, 3)[s];
    if ([2, 3, 6].includes(r.mode)) continue;      // it does something by itself
    const users = ofType(m, 4).map((x, c) => ({ r: x.r, c })).filter(x => x.r.a === s || x.r.b === s);
    const startOnly = c => isAction(ofType(m, 4)[c].r.op) && m.start.includes(c) && readers(m, c) === 1;
    if (!users.every(x => startOnly(x.c)) || ofType(m, 1).some(x => x.r.strengths.some(q => q[0] === s))) continue;
    for (const { c } of users.reverse()) drop(m, 4, c);
    drop(m, 3, s);
  }
  const broken = ofType(m, 1).findIndex(x => fine.has(x.r) && lacksZone(m, x.r));
  if (broken >= 0) throw new Error('another rule gives points for the zone that this one watches: remove that one first');
}

// what the page shows as one goal or event: with it go the rules that count its objects, when nothing else reads the count
export function removeWhole(m, ri) {
  const alone = Object.values(counted(m)).filter(g => g.whole && g.readers.length === 1 && g.readers[0] === ri).flatMap(g => g.objs.map(o => m.records[o.ri]));
  removeRecord(m, ri);
  for (const r of alone) removeRecord(m, m.records.indexOf(r));
}

// ---- the objects of an event: "when 2 of these 4 are destroyed" (script.js counted) ----
// a place is one of the script's, [x, z]. The tests that wait for all of them go on waiting for all; none waits for more
// than there are
function recount(m, a, change) {
  const readers = ofType(m, 4).map(x => x.r).filter(r => !isAction(r.op) && r.a === a && wanted(r) !== null), was = counted(m)[a].objs.length;
  change();
  const now = counted(m)[a].objs.length;
  for (const r of readers) if (wanted(r) === was || wanted(r) > now) r.value += now - wanted(r);
  if (m.hudSensor === a) m.hudTotal = now;
}
function addCounted(m, a, place) {
  const plus = ofType(m, 4).findIndex(({ r }) => r.a === a && r.op === 4 && r.value === 1);
  rule(m, { objs: [place], conds: [plus >= 0 ? plus : cond(m, a, 4, 1)] });
}
export const addToCount = (m, a, place) => recount(m, a, () => addCounted(m, a, place));
export function takeFromCount(m, a, k) {
  const { objs } = counted(m)[a];
  if (objs.length < 2) throw new Error('an event needs an object: delete the event, or choose another object');
  recount(m, a, () => removeRecord(m, objs[k].ri));
}
// an event about one object gets a second: from then on it counts them, and waits for both
export function addToRule(m, ri, place) {
  const r = m.records[ri], c = counter(m), [first] = r.objs;
  r.objs = [];
  r.conds.push(cond(m, c, 2, 1));
  addCounted(m, c, first);
  addCounted(m, c, place);
}

// a zone that hurts, heals or freezes, which no rule or goal uses
export function removeZone(m, ri) {
  const s = ofType(m, 3).findIndex(x => x.ri === ri);
  if (usedZone(m, s)) throw new Error('a rule or a goal uses this area: remove that first');
  drop(m, 3, s);
}
export const usedZone = (m, s) => m.hudSensor === s || ofType(m, 4).some(x => x.r.a === s || x.r.b === s)
  || ofType(m, 1).some(x => x.r.strengths.some(q => q[0] === s));

// a copy with values and places of its own; clocks and counters stay the same ones, and so does a zone others use
export function copyRecord(m, ri) {
  const from = m.records[ri], rec = clone(from), n = ofType(m, rec.t).findIndex(x => x.ri === ri);
  const zones = {};
  rec.conds = from.conds.map(c => {
    const r = clone(ofType(m, 4)[c].r), s = r.a >= 0 ? ofType(m, 3)[r.a].r : null;
    if (from.t === 1 && s && (s.mode === 1 || s.mode === 4)) {
      const only = ofType(m, 4).every((x, k) => (x.r.a !== r.a && x.r.b !== r.a) || (from.conds.includes(k) && readers(m, k) === 1));
      if (zones[r.a] === undefined) zones[r.a] = only ? add(m, clone(s)) : r.a;
      r.a = zones[r.a];
    }
    return add(m, r);
  });
  const at = add(m, rec);
  if (rec.t === 1) rec.rearm = rec.rearm.map(k => (k === n ? at : k));
  return m.records.length - 1;
}

// ---- templates ----
// {label, places: what to click on the map, in order ({say, object: an object of the map, many: until "Done"}),
//  make(m, places, ctx)}; a place is {x, z} in the 2D view's world, or [x, z] of the script for an object. ctx: {battle, teams}
const OBJECT = { say: 'the object to destroy', object: true };
const winners = ctx => [...Array(ctx.battle ? Math.min(4, Math.max(2, ctx.teams)) : 1).keys()];

// the clock that runs from the start of the battle and that nothing stops or restarts
function battleClock(m) {
  const conds = ofType(m, 4).map((x, c) => ({ r: x.r, c }));
  const found = ofType(m, 3).findIndex(({ r }, s) => {
    const acts = conds.filter(x => x.r.a === s && isAction(x.r.op));
    return r.mode === 5 && r.enabled && acts.length && acts.every(x => (x.r.op === 15 || x.r.op === 17) && m.start.includes(x.c) && readers(m, x.c) === 1);
  });
  if (found >= 0) return found;
  const s = clock(m);
  atStart(m, cond(m, s, 17));
  return s;
}

export const GOALS = {
  destroy: {
    label: 'Win: destroy objects', places: [{ ...OBJECT, say: 'an object to destroy', many: true }],
    make(m, places) {
      const c = counter(m), plus = cond(m, c, 4, 1);
      for (const p of places) rule(m, { objs: [p], conds: [plus] });
      ending(m, { conds: [cond(m, c, 0, places.length)] });
      if (m.hudSensor < 0) { m.hudSensor = c; m.hudTotal = places.length; }
    },
  },
  protect: {
    label: 'Lose: an object is destroyed', places: [{ ...OBJECT, say: 'the object to protect' }],
    make(m, [p]) {
      const c = counter(m);
      rule(m, { objs: [p], conds: [cond(m, c, 4, 1)] });
      ending(m, { t: 6, conds: [cond(m, c, 0, 1)] });
    },
  },
  survive: {
    label: 'Win: stay alive for a time', places: [],
    make(m) { ending(m, { conds: [cond(m, battleClock(m), 0, 180000)] }); },
  },
  hold: {
    label: 'Win: hold a zone for a time', places: [{ say: 'the zone to hold' }],
    // one clock, started again whenever the zone changes hands: each team's rule runs once, until another team's
    // makes it ready again, so leaving the zone and coming back to one's own does not start it over
    make(m, [p], ctx) {
      const z = zoneAt(m, 4, p), k = clock(m), again = cond(m, k, 17), due = cond(m, k, 0, 60000);
      const teams = [0, 1, 2, 3], first = ofType(m, 1).length;
      const owned = teams.map(t => cond(m, z, 14, t));
      for (const t of teams) rule(m, { conds: [owned[t], again], rearm: teams.filter(u => u !== t).map(u => first + u) });
      for (const t of winners(ctx)) ending(m, { teams: [t], conds: [owned[t], due] });
    },
  },
  points: {
    label: 'Win: reach a score by holding a zone', places: [{ say: 'the zone that gives points' }],
    make(m, [p], ctx) {
      const z = zoneAt(m, 4, p), k = clock(m), again = cond(m, k, 17), due = cond(m, k, 2, 5000);
      atStart(m, again);
      for (const t of winners(ctx)) {
        const c = counter(m);
        rule(m, { conds: [due, cond(m, z, 14, t), cond(m, c, 4, 1), again], rearm: [ofType(m, 1).length] });
        ending(m, { teams: [t], conds: [cond(m, c, 0, 20)] });
        if (!ctx.battle && m.hudSensor < 0) { m.hudSensor = c; m.hudTotal = 20; }
      }
    },
  },
  eliminate: {
    label: 'Win: eliminate a team', places: [],
    make(m) { ending(m, { conds: [cond(m, sensor(m, { teams: [[1, 0]] }), 0, 0)] }); },
  },
};

// the zones that act by themselves, without a rule: on the map they are "areas" (items.js, effects.js)
export const ZONES = {
  hurts: { label: 'A zone that hurts', places: [{ say: 'the zone that hurts' }], make: (m, [p]) => zoneAt(m, 2, p, { strength: -5 }) },
  heals: { label: 'A zone that heals', places: [{ say: 'the zone that heals' }], make: (m, [p]) => zoneAt(m, 2, p, { strength: 5 }) },
  freezes: { label: 'A zone that freezes', places: [{ say: 'the zone that freezes' }], make: (m, [p]) => zoneAt(m, 3, p, { strength: -80 }) },
};
export const zoneKind = r => (r.mode === 3 ? 'freezes' : r.strength > 0 ? 'heals' : 'hurts');
// every rectangle of theirs: {ri: the record, r: it, k: which of its rectangles, z: [x, z, w, h]}
export const areas = m => m.records.flatMap((r, ri) => (r.t === 3 && (r.mode === 2 || r.mode === 3) ? r.zones.map((z, k) => ({ ri, r, k, z })) : []));
export function removeArea(m, ri, k) {
  if (m.records[ri].zones.length > 1) m.records[ri].zones.splice(k, 1); else removeZone(m, ri);
}
// a copy of one rectangle, a zone of its own beside the first; the new record's place
export function copyArea(m, ri, k) {
  const r = clone(m.records[ri]), z = r.zones[k];
  r.zones = [[z[0] + z[2] * 2 <= MAP.h ? z[0] + z[2] : Math.max(0, z[0] - z[2]), ...z.slice(1)]];
  r.enabled = -1;      // no rule switches the copy on or off
  add(m, r);
  return m.records.length - 1;
}

// ---- a new event, from what the page's steps asked (eventguide.js) ----
// {when: 'destroyed', objects: [[x, z] of the script], need: how many of them | 'enters', zone: {x, z} | 'time', time: ms,
//  then: 'crate', at: {x, z}, kind: what is in it | 'zone', crates: [x, z] of the crate zone, for the script | 'units', at, unit, count}
export function addEvent(m, e) {
  const r = EMPTY_RULE();
  if (e.when === 'destroyed' && e.objects.length === 1) r.objs = [e.objects[0]];
  if (e.when === 'destroyed' && e.objects.length > 1) {
    const c = counter(m);
    for (const p of e.objects) addCounted(m, c, p);
    r.conds.push(cond(m, c, 2, e.need - 1));      // "more than": two that break at the same instant are not missed
  }
  if (e.when === 'enters') r.conds.push(cond(m, zoneAt(m, 1, e.zone), 2, 0));
  if (e.when === 'time') r.conds.push(cond(m, battleClock(m), 0, e.time === m.timeLimit ? e.time - 1 : e.time));
  if (e.then === 'crate') r.crates = [[...toCell(e.at.x, e.at.z), 0, e.kind]];
  if (e.then === 'zone') { r.mode = 0; r.zones = [e.crates]; }
  if (e.then === 'units') { r.mode = 2; r.unitsAt = [[e.unit, e.count, ...toObject(e.at.x, e.at.z)]]; }
  add(m, r);
}

// The types a rule can send in: a new unit joins the group of the level's placed units of its type (GAME 800eeb08,
// ENG 8006f5e4), which the game only sets up in missions and in Capture. Without one it would join Team 1.
export const unitsToSend = (mode, placed) => (mode === 0 || mode === 2 ? [...new Set(placed)] : []);
