// The one way things get put on the map by a click, in both views: what is armed, the banner that says so, and how to
// stop. One click places once and the mode ends, unless "Keep placing more" is ticked. The views draw armed.ghost under
// the pointer and call placeAt() on a click.
import { store } from './store.js';
import { COLORS, count } from './teams.js';
import { snapped } from './grid.js';
import { repeated } from './symmetry.js';
import { map } from './size.js';

const $ = id => document.getElementById(id);

// {label, how: the line under it, img: a picture or a promise of one, ghost: [part], put(wx, wz): puts it there (an
//  error text when it can't be), many: every click is one more until stopped, once: never more than one,
//  team: 'tr' or 's6' to ask whose it is, stopped(): when the person stops it, done: true for a "Done" button in place of
//  "Stop", middle: what grid.js's snapped() asks of a thing that stands only on whole tiles, alone: true for
//  what symmetry does not repeat (a path, a place of a rule)}. To have a thing of the map chosen instead: {kinds: the kinds of item, name(it), refuse(it): why not this one,
//  else '', pick(it): it was clicked}; the views light up the one under the pointer (lit)
// a part of the ghost, dx, dz tiles from the pointer: {square: half its side, col}, {model: name}, {dat: entry}
// or {own: how one of the level's own HD models stands there (ownmodels.js)}
export let armed = null;
export let lit = null;
export const isLit = it => !!lit && lit.k === it.k && lit.i === it.i;
export const choosing = k => !!(armed && armed.kinds && armed.kinds.includes(k));
export const team = { tr: 0, s6: 0 };      // whose the next turret (0: the nearest base's) and unit are

const show = () => {
  $('placebar').hidden = !armed;
  document.body.classList.toggle('placing', !!armed);
  lit = null;
  if (!armed) { $('ghost').hidden = true; return; }
  $('placebar-txt').textContent = armed.label;
  $('placebar-how').textContent = armed.how || 'Click the map to put it down.';
  $('placebar-stop').firstElementChild.style.display = armed.done ? 'none' : '';
  $('placebar-stop').children[1].textContent = armed.done ? 'Done' : 'Stop';
  $('placebar-keep').hidden = !!(armed.many || armed.once || armed.kinds);
  $('placebar-keep').querySelector('input').checked = false;
  pickTeam();
  const box = $('placebar-img'), mine = armed;
  box.replaceChildren();
  $('ghost').removeAttribute('src');
  Promise.resolve(armed.img).then(u => {
    if (armed !== mine || !u) return;
    const im = new Image();
    im.alt = '';
    im.src = u;
    box.replaceChildren(im);
    if ((armed.ghost || []).some(p => p.model || p.dat || p.own)) $('ghost').src = u;
  }).catch(() => {});
};

function pickTeam() {
  const box = $('placebar-team'), k = armed.team;
  box.hidden = !k;
  if (!k) return;
  const n = Math.max(2, count());
  const opts = [...(k === 'tr' ? [[0, 'Nearest base']] : []), ...Array.from({ length: n }, (_, i) => [k === 'tr' ? i + 1 : i, String(i + 1)])];
  if (!opts.some(o => o[0] === team[k])) team[k] = opts[0][0];
  box.innerHTML = '<span>Team</span>' + opts.map(([v, t]) => `<button data-v="${v}" aria-pressed="${v === team[k]}"${
    t.length < 3 ? ` style="--c:${COLORS[(+t - 1) % COLORS.length]}" class="num"` : ''}>${t}</button>`).join('');
}

export function arm(o) {
  stop();
  armed = o;
  store.apply(s => { s.sel = null; s.group = []; }, 'select');
  show();
  store.emit('placing');
}

// ends it; whether something was being placed
export function stop() {
  const was = armed;
  if (!was) return false;
  armed = null;
  show();
  if (was.stopped) was.stopped();
  store.emit('placing');
  return true;
}

// ends it without telling who armed it: it has all it needs
export function finish() { armed = null; show(); store.emit('placing'); }

// where what is being placed goes with the pointer at (wx, wz): on the map, and on the grid when things land on it
export const spot = (wx, wz) => snapped(...[wx, wz].map(v => Math.max(0, Math.min(map.w, v))), armed.middle);

// its ghost there, and on the map's other parts when they get one too: [[ghost, x, z]]
export const ghosts = (wx, wz) => (armed.alone ? [[armed.ghost || [], ...spot(wx, wz)]] : repeated(armed.ghost || [], ...spot(wx, wz)));

export function placeAt(wx, wz) {
  if (!armed) return;
  const p = armed, again = p.many || !p.once && $('placebar-keep').querySelector('input').checked;
  const at = spot(wx, wz);
  if (!again) finish();
  const err = p.put(...at);
  if (typeof err === 'string' && err) { if (armed === p) finish(); store.say('⚠ ' + err); }
}

// the thing under the pointer while one is being chosen; what the tip beside the pointer says of it
export function point(it) {
  const why = it && armed.refuse(it);
  lit = it && !why ? it : null;
  return it && { lbl: armed.name(it) + (why ? ': ' + why : ''), bad: !!why };
}
export function choose(it) {
  const why = it ? armed.refuse(it) : `Click on ${armed.kinds.includes('cz') ? 'a crate zone' : 'an object'}: it lights up under the pointer.`;
  if (why) { store.say(it ? `${armed.name(it)}: ${why}` : why); return; }
  const p = armed;
  if (!p.many) finish();
  p.pick(it);
}

$('placebar-stop').onclick = () => stop();
$('placebar-team').onclick = e => {
  const b = e.target.closest('button');
  if (b && armed) { team[armed.team] = +b.dataset.v; pickTeam(); }
};
