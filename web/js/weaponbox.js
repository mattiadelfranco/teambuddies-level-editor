// "Your weapons", in the Crates section: the weapons of the player's that this map has, which crates build each, and how to add one.
import { cfg } from './api.js';
import { FIRST_OWN, store } from './store.js';
import { PILES, mapToys } from './recipes.js';
import { toyName, toyPicture } from './itempicker.js';
import { openWorkshop, putInMap, takeOut, weapons } from './mapweapons.js';
import { button, choose, el } from './dialogs.js';

const $ = id => document.getElementById(id);
const crateName = (i, j) => `${PILES[i].name}, ${j ? 'with a blue one' : 'all red'}`;
const builtBy = toy => mapToys().flatMap((p, i) => p.map((t, j) => (t === toy ? crateName(i, j) : null)).filter(Boolean));

function picture(w) {
  if (!w.png) return toyPicture(w.picture, el('span', 'pic'));
  const box = el('span', 'pic');
  box.append(Object.assign(new Image(), { src: 'data:image/png;base64,' + w.png, alt: '' }));
  return box;
}

async function chooseCrates(w, toy) {      // which pile of this map's crates builds it
  const things = mapToys().flatMap((p, i) => p.map((t, j) => ({ i, j, t })).filter(x => !(PILES[x.i].needs === 'buddy' && !x.j))
    .map(({ j, t }) => ({ id: i * 2 + j, name: crateName(i, j), text: t === toy ? 'Builds it already' : `Now: ${toyName(t)}`, toy: t, on: t === toy })));
  const k = await choose({ name: `Which crates build ${w.name}?`, sub: 'In this map only. You can change every pile in “What they build”.', things, what: 'pile', picture: t => toyPicture(t.toy, el('span', 'pic')) });
  if (k === null) return;
  store.apply(s => { s.ed.crates = mapToys().map((p, i) => p.map((t, j) => (i * 2 + j === k ? toy : t))); s.ed.cratesTouched = true; });
  store.say(`${crateName(k >> 1, k & 1)}: builds ${w.name} now. Save the map to keep it.`);
}

async function add(others) {
  const k = await choose({
    name: 'Add a weapon of yours', sub: 'It goes into this map, and whoever plays the map finds it, online too.', things: others.map((w, i) => ({ id: i, name: w.name, text: w.place === null ? '' : `In place of the ${toyName(w.place)}` })),
    picture: t => picture(others[t.id]),
  });
  if (k === null) return;
  const w = others[k], toy = await putInMap(w.id);
  if (toy === null) return;
  if (toy >= FIRST_OWN) await chooseCrates(w, toy); else store.say(`${w.name} is in this map, in place of the ${toyName(toy)}. Save the map to keep it.`);
}

function row(w) {
  const by = w.toy >= FIRST_OWN ? builtBy(w.toy) : null, at = el('div', 'ow-row'), text = el('div', 'grow'), act = el('div', 'ow-act');
  text.append(el('b', '', w.name), !by ? el('small', '', `In place of the ${toyName(w.toy)}`) : by.length ? el('small', '', `Built by: ${by.join('; ')}`) : el('small', 'warn', 'No crates build it yet, so nobody would find it'));
  if (w.id === null) text.append(el('small', '', 'Not among your weapons: it came with the map, or you deleted or renamed it since'));
  if (w.changed) text.append(el('small', 'warn', 'You have changed it since: this map has it as it was'));
  if (w.changed) act.append(button('Update it', 'pill main', async () => { if (await putInMap(w.id, w.toy) !== null) store.say(`This map has ${w.name} as it is now. Save the map to keep it.`); }));
  if (w.id !== null) act.append(button('Change it ↗', 'pill', () => openWorkshop(w.id)));
  if (by) act.append(button(by.length ? 'Another pile…' : 'Choose its crates…', by.length || w.changed ? 'pill' : 'pill main', () => chooseCrates(w, w.toy)));
  act.append(button('Take it out', 'pill', async () => { if (await takeOut(w.toy)) store.say(`This map doesn’t have ${w.name} any more. Save the map to keep it so.`); }));
  at.append(picture(w), text, act);
  return at;
}

let shown = null, asked = 0;
async function render() {
  const n = ++asked, box = $('cr-weapons'), rows = [el('h3', '', 'Your weapons')];
  let all = [];
  try {
    all = await weapons();
    const here = all.filter(w => w.toy !== null), others = all.filter(w => w.toy === null);
    if (n !== asked) return;
    rows.push(el('p', 'hint', all.length ? 'The weapons you made can be found in this map, by everybody who plays it.' : 'Weapons that you make yourself can be found in this map too. You have made none yet.'), ...here.map(row));
    if (others.length) rows.push(button('+ Add a weapon of yours', 'add', () => add(others)));
  } catch (e) {
    if (n !== asked) return;
    rows.push(el('p', 'rc-warn', '⚠ Your weapons could not be read: ' + e.message));
  }
  rows.push(button('Make a new weapon ↗', all.length ? 'pill' : 'pill main', () => openWorkshop()),
    el('p', 'hint', `The Weapon workshop opens in a page of its own, and this map stays open here. Save the weapon there, come back, and it is among yours.${cfg.port ? '' : ' For the PC game: an ISO can’t have them.'}`));
  box.replaceChildren(...rows);
}

export function wire() {
  store.onChange(what => {
    if (!store.ed || what === 'log') return;
    const now = JSON.stringify([store.entry, store.ed.weapons, mapToys()]);
    if (now === shown) return;
    shown = now;
    render();
  });
  window.addEventListener('focus', () => { if (store.ed) render(); });      // back from the workshop, with weapons made or changed there
}
