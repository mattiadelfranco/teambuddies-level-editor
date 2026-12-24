// Advanced: the places the game uses and few maps change, in plain words, each with a box to show it on the map and a way
// to add one. What each list is comes from the game's code: docs/FORMATS.md, "PLD".
import { store } from './store.js';
import * as It from './items.js';
import * as CAT from './catalog.js';
import { map } from './size.js';

const $ = id => document.getElementById(id);

// sec: the PLD section; n(ed): how many; k: the kind "Add one" places, none for what is only shown
const ROWS = [
  { sec: 1, k: 'fs', name: 'Ending spots', col: '#ffd166', n: ed => ed.pts.s1.length,
    text: 'Where the buddies left gather when the battle ends. With several, the game picks one.' },
  { sec: 15, k: 'hp', name: 'Home posts', col: '#54a0ff', n: ed => ed.pts.s15.length,
    text: 'Where computer buddies wait, near their base. Each takes the nearest free one.' },
  { sec: 14, k: 'fp', name: 'Forward posts', col: '#8c5cf5', n: ed => ed.pts.s14.length, text: 'The same, farther out.' },
  { sec: 7, name: 'Edges to walk around', col: '#a29bfe', n: () => store.lvl.outlines.length, text: 'Made again when you save a new ground shape.' },
  { sec: 4, name: 'Litter', col: '#e84393', n: () => (store.lvl.pld[4].pts || []).length, text: 'Only for the story mission That’s Rubbish.' },
  { sec: 13, name: 'Parachute crates', col: '#81ecec', n: () => store.lvl.parachute.length, text: 'No map of the game has any.' },
];
export const COLOR = Object.fromEntries(ROWS.map(r => [r.sec, r.col]));
export const shownHere = new Set([0, 1, 14, 15]);      // what Advanced shows on the map

function row(r) {
  const on = shownHere.has(r.sec);
  return `<div class="mprow" data-sec="${r.sec}"><label class="tick"><input type="checkbox"${on ? ' checked' : ''}><i class="dot" style="background:${r.col}"></i>
      <b>${r.name}</b> <small>${r.n(store.ed)}</small></label>${r.k ? '<button type="button" class="link" data-add>+ Add</button>' : ''}<p class="hint">${r.text}</p></div>`;
}

let html = '';
export function render() {
  if (!store.ed) return;
  const now = ROWS.map(row).join('');
  if (now === html) return;
  $('ly-secs').innerHTML = html = now;
}
export function wire() {
  const div = $('ly-secs'), of = e => { const el = e.target.closest('.mprow'); return el ? ROWS.find(r => r.sec === +el.dataset.sec) : null; };
  div.onchange = e => {
    const r = of(e);
    if (e.target.checked) shownHere.add(r.sec); else shownHere.delete(r.sec);
    store.apply(s => {
      s.view.sections = new Set(shownHere);
      if (It.selection().some(o => It.SECTION[o.k] === r.sec)) It.clearSelection();   // nothing selected out of sight
    }, 'layers');
  };
  div.onclick = e => {
    if (!e.target.closest('[data-add]')) return;
    const r = of(e);
    shownHere.add(r.sec);
    store.apply(s => { s.view.sections = new Set(shownHere); }, 'layers');
    CAT.armPoint(r.k);
  };
}

// the lines and squares under the markers, for both views: calls line(x0, z0, x1, z1, colour, alpha) and
// dot(x, z, colour), in canvas world units (512)
export function lines(line, dot) {
  const v = store.view, on = s => (v.spot !== null ? v.spot === s : v.sections.has(s));
  const t2w = raw => (map.n / 2 + (raw >= 32768 ? raw - 65536 : raw) / 512) * 8;
  const way = (r, col) => r.pts.forEach((p, j) => {
    const last = j === r.pts.length - 1;
    if (r.pts.length < 2 || last && r.pts.length < 3) return;
    const q = r.pts[last ? 0 : j + 1];
    line(t2w(p[0]), t2w(p[1]), t2w(q[0]), t2w(q[1]), col, last && !r.loop ? 0.25 : 0.9);
  });
  // the routes; where they are not shown, only the one the selected animal or unit walks
  const walked = It.selection().filter(s => s.k === 's6').map(s => store.ed.s6.records[s.i][2] - 1);
  store.ed.pts.s16.forEach((r, n) => { if (on(16) || walked.includes(n)) way(r, It.routeColor(n)); });
  // from each switch to the black crates it drops
  if (on(It.SECTION.sw)) { const own = It.ruleThings(); own.switches.forEach(o => o.crates.forEach(c => line(o.x, o.z, own.crates[c].x, own.crates[c].z, '#7ee04a', 0.8))); }
  if (on(7)) for (const r of store.lvl.outlines) if (r.loop) way(r, COLOR[7]); else
    r.pts.slice(1).forEach((q, j) => line(t2w(r.pts[j][0]), t2w(r.pts[j][1]), t2w(q[0]), t2w(q[1]), COLOR[7], 0.9));
  if (on(4)) for (const p of store.lvl.pld[4].pts) dot(t2w(p[0]), t2w(p[2]), COLOR[4]);
  if (on(13)) for (const p of store.lvl.parachute) dot(p[0] * 8, p[1] * 8, COLOR[13]);
}
