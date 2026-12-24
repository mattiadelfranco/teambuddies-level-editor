// The objects and crate zones that the rules of a battle are about. The game keeps only a place for each, and when the
// battle starts it takes the nearest one (docs/FORMATS.md, "Mission script"): so here a rule's place is written where the
// game finds the right one, and goes after it when it is moved. No page and no store here, so node can test it.
//
// thing: {row: its record in store.ed.inst or .s3, x, z: canvas world (512), y: height in the same units}, those the game
// looks at only (not the flag poles). ground(x, z): the ground's height there, same units
import { objectSpot, ofType, toCell, toObject } from './script.js';
import { map as MAP } from './size.js';

export const NEAR = 24;      // farther than 3 tiles from its place, a rule was not made for that thing: the page says so

// the thing the game takes for this place of the script (ENG 800abd20: the nearest, its height too, the first of equals)
export function taken(things, [px, pz], ground) {
  const at = objectSpot(px, pz), y = ground(at.x, at.z);
  let best = null, dist = Infinity;
  for (const t of things) {
    const d = (t.x - at.x) ** 2 + (t.z - at.z) ** 2 + (t.y - y) ** 2;
    if (d < dist) { dist = d; best = t; }
  }
  return best && { thing: best, away: Math.hypot(best.x - at.x, best.z - at.z) };
}

// the place to write for this thing: its own, or beside it when something else is nearer to that one. null: there is none
export function placeOf(things, thing, ground) {
  const [cx, cz] = toObject(thing.x, thing.z), tries = [];
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const x = cx + dx, z = cz + dz, at = objectSpot(x, z);
    if (x >= 0 && z >= 0 && x < MAP.h && z < MAP.h) tries.push([Math.hypot(at.x - thing.x, at.z - thing.z), x, z]);
  }
  tries.sort((a, b) => a[0] - b[0]);
  const found = tries.find(([, x, z]) => taken(things, [x, z], ground).thing.row === thing.row);
  return found ? [found[1], found[2]] : null;
}

// the zones the game takes for a rule's places, in their order: the nearest it does not have yet (null: none left)
export function zonesTaken(zones, places) {
  const had = new Set();
  return places.map(([x, z]) => {
    let best = null, dist = Infinity;
    for (const t of zones) {
      const d = (t.x - x * 4) ** 2 + (t.z - (MAP.h - 1 - z) * 4) ** 2;
      if (d < dist && !had.has(t.row)) { dist = d; best = t; }
    }
    if (best) had.add(best.row);
    return best && { thing: best, away: Math.sqrt(dist) };
  });
}

// what the script's records are about: [{row, x, y, z, ri, list, k, p: the place}], list: 'objs' or 'zones' of a rule,
// null for a type 11
export function links(m, w) {
  const out = [], add = (got, ri, list, k) => {
    const r = m.records[ri];
    if (got && got.away <= NEAR) out.push({ row: got.thing.row, x: got.thing.x, y: got.thing.y, z: got.thing.z, ri, list, k, p: list ? r[list][k] : [r.x, r.z] });
  };
  for (const { r, ri } of ofType(m, 1)) {
    r.objs.forEach((p, k) => add(taken(w.objects, p, w.ground), ri, 'objs', k));
    zonesTaken(w.zones, r.zones).forEach((got, k) => add(got, ri, 'zones', k));
  }
  for (const { r, ri } of ofType(m, 11)) add(taken(w.objects, [r.x, r.z], w.ground), ri, null, 0);
  return out;
}

// the script once the things are where w has them now; was: links() before. {model: null when nothing changes, lost: the
// links whose thing is gone, close: those of a thing so near another that no place is its own}
export function follow(m, was, w) {
  let now = null;
  const lost = [], close = [], write = (l, p) => {
    const old = l.list ? m.records[l.ri][l.list][l.k] : [m.records[l.ri].x, m.records[l.ri].z];
    if (old[0] === p[0] && old[1] === p[1]) return;
    now = now || JSON.parse(JSON.stringify(m));
    const r = now.records[l.ri];
    if (l.list) r[l.list][l.k] = p.slice(); else { r.x = p[0]; r.z = p[1]; }
  };
  for (const l of was) {
    const t = (l.list === 'zones' ? w.zones : w.objects).find(q => q.row === l.row);
    if (!t) { lost.push(l); continue; }
    const moved = t.x !== l.x || t.z !== l.z || t.y !== l.y;
    // back where it was, or never moved: the place it had, unless another thing has come nearer to it
    if (!moved && (l.list !== 'objs' || taken(w.objects, l.p, w.ground).thing.row === l.row)) { write(l, l.p); continue; }
    if (l.list === 'zones') { write(l, toCell(t.x, t.z)); continue; }
    const p = l.list ? placeOf(w.objects, t, w.ground) : toObject(t.x, t.z);      // a type 11 has to be at its object's place
    if (!p) close.push(l);
    write(l, p || toObject(t.x, t.z));
  }
  return { model: now, lost, close };
}
