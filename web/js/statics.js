// STATICS.BIN in the editor's words (tools/tb_statics.py, docs/FORMATS.md "Static objects"): what an extra-list
// entry really places, and what an object does when it is hit.
import { store } from './store.js';

// the toys' names as the game spells them, in small letters: "BABY ICE TANK FLAME" -> "Baby Ice Tank Flame"
const title = t => String(t).toLowerCase().replace(/(^|[ (])([a-z])/g, (_, a, b) => a + b.toUpperCase());

export const isTurret = type => !!store.cat.staticModels[type] && /^Turret/i.test(store.cat.statics[type] || '');

// ---- the extra list: vehicles and turrets ----
export function placedName(type) {
  if (isTurret(type)) return store.cat.statics[type];
  const v = store.cat.staticVehicles[type];
  return v ? title(v) : 'Nothing certain (' + (store.cat.statics[type] || 'type ' + type) + ')';
}

// what the catalog offers: every turret, and each vehicle once (many types place the same one)
export function placeable() {
  const types = Object.keys(store.cat.staticModels).map(Number).sort((a, b) => a - b);
  const seen = new Set();
  return {
    turrets: types.filter(isTurret),
    vehicles: types.filter(t => {
      const m = store.cat.staticModels[t];
      return !isTurret(t) && !seen.has(m) && seen.add(m);
    }),
  };
}

// With too many different vehicle models, turrets among them, a battle never starts: 2 are always there and 2 come with
// the toys picked in BATTLE SELECT. The exact limit isn't known; 4 kinds on the map worked on every map tried, 5 not
// always. How many of each is free.
export const MAX_KINDS = 4;
export const kindsPlaced = () => new Set((store.ed.extra || []).map(r => store.cat.staticModels[r[5]]).filter(Boolean));
export function tooManyKinds(type) {   // with one of this type added: why not, else ''
  const kinds = kindsPlaced();
  return kinds.has(store.cat.staticModels[type]) || kinds.size < MAX_KINDS ? ''
    : `not placed: this map already has ${kinds.size} kinds of turret or vehicle, and with more than ${MAX_KINDS} the battle may not start. Use one of those kinds again.`;
}

// ---- objects: life and drops ----
const F_NO_DAMAGE = 0x20, F_BASE = 0x80;
const KIND = 0x684;   // a base, or an object with a part of its own in the game: kept apart from the plain ones
const PLAIN = { 62: 'health', 63: 'ammo' };   // SUGAR gives health back

const isBaseModel = name => /^(BSE|BASE)_/i.test(name || '');
// an object with no other of its model to copy from: a base's record for a base, else a small building's
export const defaultProfile = name => (isBaseModel(name) ? 0 : 31);

function dropsText(p) {
  if (p.flags & F_NO_DAMAGE) return 'never breaks';
  if (!p.drops.length || !p.chance) return 'leaves nothing';
  const what = p.drops.map(([toy, n]) => (n > 1 ? n + ' ' : '')
    + (PLAIN[toy] || title(store.cat.toyNames[toy] || 'toy ' + toy))).join(', ');
  return 'leaves ' + what + (p.chance < 4096 ? ` (${Math.round(p.chance / 40.96)}% of the time)` : '');
}

export function profileText(i) {
  const p = store.cat.profiles[i];
  if (!p) return 'unknown record ' + i;
  return (p.flags & F_NO_DAMAGE ? '' : 'life ' + p.hp + ', ') + dropsText(p);
}

const group = p => {
  if (p.flags & F_NO_DAMAGE) return 'Never breaks';
  if (!p.drops.length || !p.chance) return 'Leaves nothing';
  return p.drops.every(([toy]) => PLAIN[toy]) ? 'Leaves ammo or health' : 'Leaves a power-up or a weapon';
};

// the choices for an object: [[group, [record, ...]], ...], by life. Bases keep to the bases' records, and records
// that say the same thing are offered once; the one the object has is always there.
export function profileChoices(current, model) {
  const all = store.cat.profiles, cur = all[current];
  let kind = cur ? cur.flags & KIND : 0;
  if (isBaseModel(model)) kind = F_BASE; else if (kind === F_BASE) kind = 0;
  const seen = new Set(cur ? [key(cur)] : []);
  const out = new Map();
  all.forEach((p, i) => {
    if (i !== current) {
      if ((p.flags & KIND) !== kind || isTurret(i) || seen.has(key(p))) return;
      seen.add(key(p));
    }
    const g = group(p);
    if (!out.has(g)) out.set(g, []);
    out.get(g).push(i);
  });
  for (const l of out.values()) l.sort((a, b) => all[a].hp - all[b].hp || a - b);
  return ['Leaves ammo or health', 'Leaves a power-up or a weapon', 'Leaves nothing', 'Never breaks']
    .filter(g => out.has(g)).map(g => [g, out.get(g)]);
}
const key = p => (p.flags & F_NO_DAMAGE ? 'never'
  : [p.flags, p.hp, p.chance, p.drops.map(d => d.join('x')).sort().join()].join('|'));
