// The objects and crate zones that a battle's rules are about: what the game takes for a rule's place (follow.js), what
// the page calls it, and choosing another on the map.
import { store } from './store.js';
import * as It from './items.js';
import * as P from './placing.js';
import * as FOLLOW from './follow.js';
import { toCell } from './script.js';
import { neverBreaks } from './statics.js';
import { isFlagPole, isTeamHouse } from './names.js';

const lower = t => t.charAt(0).toLowerCase() + t.slice(1);

// a Death Match and Domination deal the bases out anew at each battle (ENG 80071078), unless the map has them "As
// numbered" (Teams): there a base has only a number
export const basesDealt = () => !!store.msn && (store.msn.mode === 1 || store.msn.mode === 3) && store.ed.teams.starts !== 'fixed';

export function objectName(it) {
  if (!isTeamHouse(it.raw)) return 'the ' + lower(it.lbl);
  const o = It.owner(it);
  return !o || o.base.i !== it.i ? 'a house without a team' : basesDealt() ? 'house ' + (o.team + 1) : `Team ${o.team + 1}'s house`;
}
const capital = t => t.replace(/^the /, '').replace(/^./, c => c.toUpperCase());

// what the game takes for this place of the script: {label, at, i: its item's number, far: tiles away, when too many}
export function objectAt(place) {
  const got = FOLLOW.taken(store.ruleWorld().objects, place, store.ruleWorld().ground), i = got ? store.ed.inst.indexOf(got.thing.row) : -1;
  const it = i < 0 ? null : It.items().find(o => o.k === 'in' && o.i === i);
  return it && { label: objectName(it), at: { x: it.x, z: it.z }, i, far: got.away > FOLLOW.NEAR ? Math.round(got.away / 8) : 0 };
}
// the crate zone the game takes for place k of a rule
export function zoneOf(rule, k) {
  const got = FOLLOW.zonesTaken(store.ruleWorld().zones, rule.zones)[k];
  if (!got) return null;
  const it = It.items().find(o => o.k === 'cz' && o.i === store.ed.s3.indexOf(got.thing.row));
  return { label: 'the crate zone ' + (/^middle/i.test(it.place) ? 'in the ' : 'at the ') + lower(it.place), i: it.i, at: { x: it.x - 32, z: it.z - 32, w: 64, h: 64 }, far: got.away > FOLLOW.NEAR ? Math.round(got.away / 8) : 0 };
}

const thing = it => store.ruleWorld().objects.find(o => o.row === store.ed.inst[it.i]);
const placeOf = it => FOLLOW.placeOf(store.ruleWorld().objects, thing(it), store.ruleWorld().ground);

// the person clicks an object on the map: put(place in the script) gets it. o: {label, how, many, stopped, had(): the
// places in use already, which can't be chosen again}
export function chooseObject(o) {
  const had = () => (o.had ? o.had() : []).map(objectAt).filter(q => q && !q.far).map(q => q.i);
  P.arm({ label: o.label, how: o.how || 'Click an object on the map: it lights up under the pointer.', many: o.many, done: o.many, once: !o.many, stopped: o.stopped, kinds: ['in'],
    name: it => capital(objectName(it)),
    refuse: it => (isFlagPole(it.raw) ? 'the game’s rules can’t be about a flag' : neverBreaks(store.ed.inst[it.i][4]) ? 'it never breaks'
      : had().includes(it.i) ? 'already in the list' : !placeOf(it) ? 'too close to another object, the game could not tell them apart' : ''),
    pick: it => o.put(placeOf(it)) });
}
export function chooseZone(o) {
  P.arm({ label: o.label, how: 'Click a crate zone on the map.', once: true, stopped: o.stopped, kinds: ['cz'], name: it => it.lbl, refuse: () => '',
    pick: it => o.put(toCell(it.x, it.z), it.i) });
}
