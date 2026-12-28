// STATICS.BIN in the editor's words (tools/tb_statics.py, docs/FORMATS.md "Static objects"): what an extra-list
// entry really places, and what an object does when it is hit.
import { store } from './store.js';
import { turretName } from './names.js';
import { room } from './limits.js';

// the toys' names as the game spells them, in small letters: "BABY ICE TANK FLAME" -> "Baby Ice Tank Flame"
export const title = t => String(t).toLowerCase().replace(/(^|[ (])([a-z])/g, (_, a, b) => a + b.toUpperCase());

// the maps as the launcher names them, by their number (entry - 512); a level's own file name has no spaces
const MAPS = (
  "Battle Hill|That's Rubbish (story)|Bow Wow Kapow|Piggy in the Middle|Rong Bros|Countryvile|Quarrelsome "
  + "Quarry|A Nile-ation (story)|Sphinx Jinx|Camel Strain|Who'ra|Flock Rocking Bleats|Camouflage Sabotage|Nursery"
  + " Crimes|Ewe Fiend|Sub Zero Hero|Herdie Birdie|Ice Scream|Kill 'Em 'n' Scarpa|Chinese Burn (story)|Return to "
  + "Sender|Chocks Wahay!|Mad Mechs|Inflammable Cannibals|Fumble in the Jungle|Temple Tantrum|In for a Pound|On "
  + "Yer Bike|Gangstar|Lava Palaver|Bossa Nova|Space City|Tutorial||Footie Loose|Virtual Brutality|A Nile-"
  + "ation|Chinese Burn|The Running Lamb|Radjy Goo Goo Choppa|Hot Doggie|Pork Scratchin'|Flog Raw|Slippery Pop "
  + "Shot|Moon Goes Boom|That's Rubbish").split('|');
export const mapName = m => {
  const l = store.cat.levels.find(x => +x.entry === 512 + m);
  return MAPS[m] || title(l ? l.name : 'map ' + m);
};

export const isTurret = type => !!store.cat.staticModels[type] && /^Turret/i.test(store.cat.statics[type] || '');

// ---- the extra list: vehicles and turrets ----
// The tank that follows the toys: a 1 in the record's last field makes the game put there the vehicle this battle's
// crates build. Its type says what stays when they build none, and what a game that doesn't know the field shows.
const TOYS_TANK_TYPE = 6;   // a baby tank
export const TOYS_TANK = -1;   // its id in the catalog, where the others have their type
export const followsToys = r => r[9] === 1;
// Any other vehicle: OWN + its index in the last field (the port's docs/TBMAP_FORMAT.md), the same type under it. Its id
// in the catalog is that number too, past every type.
const OWN = 0x100, VEHICLES = 84, FIRST_MODEL = 1120;   // vehicle v's model: DAT entry 1120 + v
const ownVehicle = r => (r[9] >= OWN && r[9] < OWN + VEHICLES ? r[9] - OWN : -1);
export const placesVehicle = r => followsToys(r) || ownVehicle(r) >= 0;
export const newRecord = (id, x, z, team) => [0, 0, x, 16, z, id === TOYS_TANK || id >= OWN ? TOYS_TANK_TYPE : id, 0, 512, team,
  id === TOYS_TANK ? 1 : id >= OWN ? id : 0];
export const recordId = r => (followsToys(r) ? TOYS_TANK : ownVehicle(r) >= 0 ? r[9] : r[5]);
// the model (DAT entry) of what a record places
export const recordModel = r => (ownVehicle(r) >= 0 ? FIRST_MODEL + ownVehicle(r) : store.cat.staticModels[r[5]]);
export const recordName = r => {
  if (followsToys(r)) return 'Tank from the toys';
  if (ownVehicle(r) < 0) return placedName(r[5]);
  const toy = store.cat.toys.findIndex(t => t.vehicle && t.model === recordModel(r));
  return title(store.cat.toyNames[toy] || 'Vehicle ' + ownVehicle(r));
};
// the ids of the vehicles the catalog offers, by name
export const vehicles = () => [...new Set(store.cat.toys.filter(t => t.group === 'vehicle' && t.model).map(t => OWN + t.model - FIRST_MODEL))]
  .sort((a, b) => recordName(newRecord(a, 0, 0, 0)).localeCompare(recordName(newRecord(b, 0, 0, 0))));

export function placedName(type) {
  if (isTurret(type)) return turretName(store.cat.statics[type]);
  const v = store.cat.staticVehicles[type];
  return v ? title(v) : 'Nothing certain (' + (store.cat.statics[type] || 'type ' + type) + ')';
}

// the turrets the catalog offers. The few types that place one fixed vehicle are left out: vehicles() has them all, and
// maps made with those types keep them
export const turrets = () => Object.keys(store.cat.staticModels).map(Number).filter(isTurret).sort((a, b) => a - b);

// The game on the disc lists the vehicles a battle needs in an array of 8, with no check: with a ninth the battle never
// starts (docs/FORMATS.md, "Crate recipes"). The PC game has room for 32 on a custom map, and leaves out those past it
// (limits.js). Each crate pile that builds a vehicle or a turret takes a place, even for the
// same one twice; so do the base map's two toys, unless the hidden crates have others and none picks them, and each
// vehicle in a hidden crate that crates don't build; then each kind the map places that isn't there yet. The tank that
// follows the toys is one of the crates' own, so it takes none, unless the recipes build no vehicle.
//
// And a battle holds so many vehicles and turrets at once (limits.js, standing), copies included, for the map's and for
// those that crates build meanwhile: the map's past the last are missing, and with all of them standing a pile leaves
// health and ammo in the vehicle's place
export const standing = () => (store.ed.extra || []).filter(recordModel).length;
const TOYS_ROW = 2;   // the most a choice of BATTLE SELECT's TOYS row takes
const vehicleModels = ids => ids.map(id => store.cat.toys[id]).filter(t => t && t.vehicle).map(t => t.model);
function turretModels() {
  return new Set(turrets().map(t => store.cat.staticModels[t]));
}
// The toys the hidden crates have of their own (items.js OWN_TOY), without those the crates build anyway: each takes one
// of the places the game's list of toys has left, 4 (the PC game adds 46, 13 of them for a 3 x 3 pad's piles), and the base map's own 2 when no crate picks one of them: a hidden
// one, or a black one that the rules shown drop (the port, from protocol 33). They lie on the map only in the story and in
// Bomb Ball, so the rules of the other battles take no place from them
export const OWN_TOY = 100;
const BIG_PILES = 13;
const rulesPickMapOwn = () => !!(store.msn && store.msn.model) && store.script().records.some(r => r.t === 1 && r.crates.some(q => q[3] < 2));
const hiddenPicksMapOwn = () => store.ed.pts.s2.some(p => p[2] < 2);
export function ownToys(pairs = store.ed.crates) {
  const all = [...new Set(store.ed.pts.s2.map(p => p[2]).filter(w => w >= OWN_TOY).map(w => w - OWN_TOY))];
  const built = new Set((pairs || []).flat());
  return { all: all.length, toys: all.filter(t => !built.has(t)),
    most: (hiddenPicksMapOwn() || (store.msn && [0, 4].includes(store.msn.mode) && rulesPickMapOwn()) ? 4 : 6)
      + Math.max(0, room().toys - (store.ed.padSize === 3 ? BIG_PILES : 0)) };
}
// The recipes of the piles only a pad of 3 x 3 crates has can't stop a battle: the game leaves out the toys it has no
// room for (leftOut()), so what counts for that is the first 6
export const basePiles = () => store.ed.crates && store.ed.crates.slice(0, 6);
export const vehiclePlaces = (pairs, more) => vehicleList(pairs, more).length;
// how many different ones, for the room their pictures take
export const differentVehicles = () => new Set(vehicleList(store.ed.crates).filter(Boolean)).size;
// the model of each place taken, null when only the battle's choice of toys says it. more: records to be placed too
function vehicleList(pairs = basePiles(), more = []) {
  const built = vehicleModels((pairs || []).flat()), turret = turretModels();
  const own = ownToys(pairs);
  const special = own.all && !hiddenPicksMapOwn() && !rulesPickMapOwn() ? [] : store.cat.specialToys[store.mission()] || [];
  const listed = [...built, ...vehicleModels(special), ...vehicleModels(own.toys.filter(t => !special.includes(t)))];
  const fromToys = !pairs || built.some(m => !turret.has(m));   // every choice of the TOYS row has a vehicle
  const placed = new Set([...(store.ed.extra || []), ...more].filter(r => !(fromToys && followsToys(r)))
    .map(recordModel).filter(Boolean));
  return [...listed, ...Array(pairs ? 0 : TOYS_ROW).fill(null), ...[...placed].filter(m => !listed.includes(m))];
}
// the places that toys of a group take, those of weapons or of buddies: every pile's, the map's own and the hidden ones
const MOST_IN_A_WORLD = 6;     // weapons in any choice of BATTLE SELECT's TOYS row
export function toysOf(group, pairs = store.ed.crates, built = pairs) {   // built: the piles whose toys hidden crates need no place for
  const others = [...(store.cat.specialToys[store.mission()] || []), ...ownToys(built).toys];
  const all = [...(pairs || []).flat(), ...others].filter(t => t !== null && (store.cat.toys[t] || {}).group === group);
  return all.length + (pairs ? 0 : MOST_IN_A_WORLD);
}
// The toys of the larger pads' piles the game would leave out, ["pile-blue", ...]: those past the vehicles and
// turrets, buddies or weapons a battle has room for, counting every pile, the map's own toys and what is on the map (the port's big_pad.cpp)
export function leftOut(pairs = store.ed.crates) {
  const left = pairs.map(p => p.slice()), out = [];
  const full = id => {
    const { vehicle, group } = store.cat.toys[id] || {};
    if (vehicle) return vehiclePlaces(left) > room().kinds;
    const places = { weapon: room().weapons, buddy: room().buddies }[group];
    return !!places && toysOf(group, left, pairs) > places;
  };
  for (let i = left.length - 1; i >= 6; i--) for (const j of [1, 0]) if (full(left[i][j])) { left[i][j] = null; out.push(i + '-' + j); }
  return out;
}
export function tooManyKinds(id) {   // with one of these added: why not, else ''
  const n = vehiclePlaces(undefined, [newRecord(id, 0, 0, 0)]);
  return n <= room().kinds || n === vehiclePlaces() ? ''
    : `A battle has room for ${room().kinds} kinds of vehicle and turret, those that crates build included${room().starts ? '' : ', and with more it never starts'}. Use a kind already on the map${store.ed.crates ? ', or let the crates build fewer vehicles (Crates, What they build)' : ''}.`;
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

export const neverBreaks = i => !!store.cat.profiles[i] && !!(store.cat.profiles[i].flags & F_NO_DAMAGE);
export function profileText(i) {
  const p = store.cat.profiles[i];
  if (!p) return 'not known';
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
