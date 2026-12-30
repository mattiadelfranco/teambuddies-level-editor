// The special things a new map may have, as pictures to tick: for the maps an AI makes (ai.js) and the random ones (random.js),
// each with ticks of its own.
import { store } from './store.js';
import { toyPicture } from './itempicker.js';
import { drawPad } from './recipes.js';

const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text ? { textContent: text } : {});
const PAD = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 34l16-7 16 7-16 8z" fill="#8a8f9e"/><ellipse cx="24" cy="34" rx="7" ry="3" fill="#ff5a3c"/><path d="M24 30V8M16 15l8-8 8 8" fill="none" stroke="#ecc248" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const toyNamed = name => Object.keys(store.cat.toyNames).find(i => store.cat.toyNames[i].toLowerCase() === name);
const SPECIAL = [
  ['manual', 'Turrets to climb on', () => toyPicture(87)], ['auto', 'Automatic turrets', () => toyPicture(100)],
  ['vehicles', 'Vehicles', () => toyPicture(toyNamed('medium tank'))],
  ['jumps', 'Launch pads', () => { const b = el('span', 'toy-pic'); b.innerHTML = PAD; return b; }, 'not in Park, Temple'],
  ['powerups', 'Power-ups', () => toyPicture(toyNamed('shield'))], ['items', 'Items on the ground', () => toyPicture(toyNamed('bazooka')), 'only Bomb Ball'],
  ['bigpads', '3 × 3 pads', () => { const b = el('span', 'toy-pic'); b.append(drawPad(3)); return b; }],
];
export const NAMES = SPECIAL.map(([k]) => k);
export const UNASKED = NAMES.filter(k => k !== 'bigpads');      // ticked until the player says otherwise

// into: their box; count: where it says how many; ticks: {name: on}, kept up to date; changed(name, on): may answer a promise,
// and the tick goes back when that fails
export function drawPicks(into, count, ticks, changed) {
  const say = () => {
    const n = NAMES.filter(k => ticks[k]).length;
    count.textContent = n === NAMES.length ? 'everything' : n ? `${n} of ${NAMES.length}` : 'nothing special';
  };
  into.replaceChildren(...SPECIAL.map(([k, name, pic, only]) => {
    const l = el('label', 'pick'), i = el('input');
    i.type = 'checkbox';
    i.checked = ticks[k];
    const set = on => { ticks[k] = i.checked = on; say(); };
    i.onchange = async () => {
      const on = i.checked;
      set(on);
      try { await changed(k, on); } catch (e) { set(!on); store.say('⚠ ' + e.message); }
    };
    l.append(i, pic(), el('span', '', name));
    if (only) l.append(el('small', '', only));
    return l;
  }));
  say();
}
