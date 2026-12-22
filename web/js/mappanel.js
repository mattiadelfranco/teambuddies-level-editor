// "What's on this map" (Layers tab): the level's PLD lists in plain words, each with the battles it works in, a box to
// show it on the map and a way to add to it. What each list is comes from the game's code: docs/FORMATS.md, "PLD".
import { store } from './store.js';
import * as It from './items.js';
import * as CAT from './catalog.js';

const $ = id => document.getElementById(id);

// sec: the PLD section; n(ed): how many; add: what "+ add" does; warn(ed): a line in yellow, or nothing
const GROUPS = [
  ['Teams', [
    { sec: 0, name: 'Team pads', col: '#ff4757', where: 'all battles', n: ed => ed.s0.length,
      text: 'Where each team starts and stacks its crates.', add: () => CAT.armQuick('kit') },
    { sec: 1, name: 'Finale spot', col: '#ffd166', where: 'all battles', n: ed => ed.pts.s1.length,
      text: 'Where the surviving buddies gather when the battle ends. With several, the game picks one at random.' },
  ]],
  ['Crates and items', [
    { sec: 3, name: 'Crate drop zones', col: '#ff9f1a', where: 'all battles', n: ed => ed.s3.length,
      text: 'Where crates fall from the sky.', add: () => CAT.armQuick('zone') },
    { sec: 2, name: 'Hidden weapons', col: '#7bed9f', where: 'story, bomb ball', n: ed => ed.pts.s2.length,
      text: 'A weapon crate already lying on the map.' },
    { sec: 12, name: 'Timed power-ups', col: '#1dd1a1', where: 'all battles', n: ed => ed.pts.s12.length,
      title: 'Off in the story missions of Battle Hill, Quarrelsome Quarry, Sphinx Jinx, Flock Rocking Bleats and Ice Scream.',
      text: 'A power-up drops here, once or every so often.',
      warn: ed => {
        const n = ed.pts.timers.filter(t => !t).length;
        return n ? `${n} of them ${n > 1 ? 'have' : 'has'} nothing to drop: click one to choose what.` : '';
      } },
  ]],
  ['Units', [
    { sec: 6, name: 'Placed units', col: '#f9ca24', where: 'story, capture', n: ed => ed.s6.records.length,
      text: 'Animals and story units already on the map.',
      add: () => { document.querySelector('#tabs [data-tab=catalog]').click(); store.say('pick a unit, then click the map'); } },
    { sec: 16, name: 'Unit routes', col: '#ff6bd6', where: 'with their unit', n: ed => ed.pts.s16.length,
      text: 'The way a placed unit walks. A unit takes one in its Inspector.' },
  ]],
  ['Computer players', [
    { sec: 15, name: 'Home posts', col: '#54a0ff', where: 'all battles', n: ed => ed.pts.s15.length,
      text: 'Where computer buddies wait, mostly near their base. Each takes the nearest free one.' },
    { sec: 14, name: 'Forward posts', col: '#8c5cf5', where: 'all battles', n: ed => ed.pts.s14.length,
      text: 'The same, mostly farther out.' },
  ]],
  ['Passages', [
    { sec: 10, name: 'Tunnels and teleporters', col: '#c56cf0', where: 'all battles', n: ed => ed.s10.length,
      text: 'Walk into one, come out of the one it leads to.', add: () => CAT.armQuick('tunnel') },
  ]],
];

const ADVANCED = [
  { sec: 7, name: 'Obstacle outlines', col: '#a29bfe', n: () => store.lvl.outlines.length,
    text: 'The edges units walk around. Made again by the editor when you save new heights: nothing to set.' },
  { sec: 4, name: 'Litter', col: '#e84393', n: () => (store.lvl.pld[4].pts || []).length,
    text: "The rubbish to clear in the story mission That's Rubbish. Ignored on every other map." },
  { sec: 13, name: 'Special parachute crate', col: '#81ecec', n: () => store.lvl.parachute.length,
    text: 'The game can drop one more crate at a random point of this list; no level of the game has any.' },
];
export const COLOR = {};
for (const r of [...GROUPS.flatMap(g => g[1]), ...ADVANCED]) COLOR[r.sec] = r.col;

function row(r) {
  const on = store.view.sections.has(r.sec), n = r.n(store.ed), warn = r.warn ? r.warn(store.ed) : '';
  const add = !ADVANCED.includes(r);
  return `<div class="mprow" data-sec="${r.sec}"${r.title ? ` title="${r.title}"` : ''}>
    <label><input type="checkbox"${on ? ' checked' : ''}><span class="sw" style="background:${r.col}"></span>
      <b>${r.name}</b><span class="mpn">${n}</span></label>
    ${add ? '<button class="mpadd" title="Add to the map">+ add</button>' : ''}
    <div class="mptext">${r.text}${r.where ? ` <span class="mpwhere">${r.where}</span>` : ''}</div>
    ${warn ? `<div class="mpwarn">${warn}</div>` : ''}</div>`;
}

let html = '', hid = -1;   // hid: the row just unticked, not shown again while the pointer is still on it
export function render() {
  if (!store.ed) return;
  const div = $('ly-secs');
  const open = !!div.querySelector('details[open]');
  const now = GROUPS.map(([t, rows]) => `<h4>${t}</h4>` + rows.map(row).join('')).join('')
    + `<details${open ? ' open' : ''}><summary>Advanced</summary>${ADVANCED.map(row).join('')}
      <div class="mptext">The file has 4 more lists (5, 8, 9 and 11): empty in every level, and the game never reads them.</div></details>`;
  if (now === html && div.firstChild) return;   // the same: a row under the pointer stays as it is
  div.innerHTML = html = now;
  const rows = new Map([...GROUPS.flatMap(g => g[1]), ...ADVANCED].map(r => [r.sec, r]));
  div.querySelectorAll('.mprow').forEach(el => {
    const r = rows.get(+el.dataset.sec);
    el.onmouseenter = () => {
      if (r.sec !== hid) store.apply(s => { s.view.spot = r.sec; }, 'spot');
    };
    el.onmouseleave = () => { hid = -1; store.apply(s => { s.view.spot = null; }, 'spot'); };
    el.querySelector('input').onchange = e => store.apply(s => {
      if (e.target.checked) s.view.sections.add(r.sec);
      else {
        s.view.sections.delete(r.sec);
        s.view.spot = null;
        hid = r.sec;
        if (It.selection().some(o => It.SECTION[o.k] === r.sec)) It.clearSelection();   // nothing selected out of sight
      }
    }, 'layers');
    const add = el.querySelector('.mpadd');
    if (add) add.onclick = () => {
      $('t_select').click();
      store.apply(s => { s.view.sections.add(r.sec); s.view.spot = null; }, 'spot');
      if (r.add) r.add(); else CAT.armPoint(It.kindOf(r.sec), r.name.toLowerCase());
    };
  });
}

// the lines and squares under the markers, for both views: calls line(x0, z0, x1, z1, colour, alpha) and
// dot(x, z, colour), in canvas world units (512)
export function lines(line, dot) {
  const v = store.view, on = s => (v.spot !== null ? v.spot === s : v.sections.has(s));
  const t2w = raw => (32 + (raw >= 32768 ? raw - 65536 : raw) / 512) * 8;
  const way = (r, col) => r.pts.forEach((p, j) => {
    const last = j === r.pts.length - 1;
    if (r.pts.length < 2 || last && r.pts.length < 3) return;
    const q = r.pts[last ? 0 : j + 1];
    line(t2w(p[0]), t2w(p[1]), t2w(q[0]), t2w(q[1]), col, last && !r.loop ? 0.25 : 0.9);
  });
  if (on(16)) for (const r of store.ed.pts.s16) way(r, COLOR[16]);
  if (on(7)) for (const r of store.lvl.outlines) if (r.loop) way(r, COLOR[7]); else
    r.pts.slice(1).forEach((q, j) => line(t2w(r.pts[j][0]), t2w(r.pts[j][1]), t2w(q[0]), t2w(q[1]), COLOR[7], 0.9));
  if (on(4)) for (const p of store.lvl.pld[4].pts) dot(t2w(p[0]), t2w(p[2]), COLOR[4]);
  if (on(13)) for (const p of store.lvl.parachute) dot(p[0] * 8, p[1] * 8, COLOR[13]);
}
