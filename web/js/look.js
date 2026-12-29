// The graphics a map is made for: the original ones, or HD (BETA). One choice for the whole map, saved in its package at
// once ("graphics" in docs/TBMAP_FORMAT.md): asked when a new map opens, changed in Map info and in Create with AI.
// It is what the map is designed with; the game plays it with the player's own graphics.
import { store } from './store.js';
import { api } from './api.js';
import { HD, update } from './hdground.js';

const $ = id => document.getElementById(id);
const KINDS = [
  { id: 'sd', name: 'Original', text: 'The pictures of the PlayStation game.' },
  { id: 'hd', name: 'HD', beta: true, text: 'The ground, the pads and the things on the map redrawn. The few things the game has no HD drawing of keep their original one.' },
];
const SIZES = [64, 72, 80, 88, 96, 104, 112, 120];
const onlyHd = () => !!store.lvl && !!store.lvl.onlyHd;      // the original pictures are not here: there is nothing to choose
let now = 'sd', isNew = false, isEmpty = false, entry = '', turn = 0; // turn: one more at every map and every choice, so that what was read before a choice doesn't undo it

function render() {
  document.querySelectorAll('.look-pick').forEach((box, n) => {
    box.innerHTML = KINDS.map(k => `<label class="look"><input type="radio" name="look${n}" value="${k.id}"${k.id === now ? ' checked' : ''}>
      <b>${k.name}${k.beta ? ' <i>BETA</i>' : ''}</b><small>${k.text}</small></label>`).join('');
  });
  document.querySelectorAll('.look-choice').forEach(box => { box.hidden = onlyHd(); });
  $('hd-mark').hidden = now !== 'hd';
}
function show(kind) {
  now = kind;
  HD.on = store.view.hd = kind === 'hd';
  render();
  update();
  store.emit('look');
}
async function load() {
  const of = entry = store.entry, mine = ++turn;
  let s = {};
  try { s = await api.tbmap(of); } catch (e) { /* no package: the original look */ }
  if (of !== store.entry || mine !== turn) return;
  isNew = !!s.new;
  isEmpty = isNew && !!s.empty && !new URLSearchParams(location.search).has('go');      // Random map and Create with AI have their own Map size
  show(s.graphics === 'hd' || onlyHd() ? 'hd' : 'sd');
  if (asked) ask();
}
export async function choose(kind, size) {
  const was = now;
  turn++;
  show(kind);
  try {
    await api.graphics(store.entry, kind, size);
    isNew = false;
    if (size) location.reload();      // another level now, all of it
  } catch (e) { show(was); store.say('⚠ ' + e.message); }
}

let asked = false;
export function ask() { // a map just made: before anything else
  asked = true;
  if (!isNew || entry !== store.entry || $('look-ask').open) return;
  if (onlyHd() && !isEmpty) { choose('hd'); return; }
  $('look-size-row').hidden = !isEmpty;
  $('look-title').textContent = isEmpty ? 'Your new map' : 'How should this map look?';
  $('look-ask').showModal();
}
export function wire() {
  render();
  document.addEventListener('change', e => { if (e.target.closest('.look-pick')) $('look-ask').open ? show(e.target.value) : choose(e.target.value); });
  $('look-size').append(...SIZES.map(n => new Option(`${n} × ${n} tiles${n === 64 ? ' (the game’s own)' : ''}`, n)));
  $('look-go').onclick = () => $('look-ask').close();
  $('look-ask').addEventListener('close', () => { if (isNew) choose(now, isEmpty && +$('look-size').value !== 64 ? +$('look-size').value : undefined); });
  HD.onReady = () => store.emit('look');
  HD.tell = (text, bad) => {
    $('hd-wait').textContent = text;
    $('hd-wait').hidden = !text;
    if (bad) store.say('⚠ ' + bad);
  };
  store.onChange(what => { if (what === 'level') load(); });
}
