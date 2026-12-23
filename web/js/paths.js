// The Paths section: the routes animals and units walk, and the tunnels buddies take, with who or what each is for.
import { store } from './store.js';
import * as It from './items.js';
import { armRoute, armTunnel } from './catalog.js';
import { placeName, unitName } from './names.js';

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const row = (on, at, also, col, name, text) => `<button type="button" class="item${on ? ' on' : ''}" data-item="${at}"${also ? ` data-also="${also}"` : ''}><i class="dot" style="background:${col}"></i><b>${name}</b><small>${esc(text)}</small></button>`;

function routes() {
  const units = store.ed.s6.records, sel = It.selection();
  return store.ed.pts.s16.map((r, n) => {
    const who = units.filter(u => u[2] === n + 1).map(u => unitName(store.cat.s6Names[u[0]]));
    const on = sel.some(s => s.k === 'wp' && It.wpAt(s.i)[0] === n || s.k === 's6' && units[s.i][2] === n + 1);
    return row(on, 'wp' + It.wpOf(n, 0), '', It.routeColor(n), `Route ${n + 1}`,
      `${who.length ? 'Walked by: ' + who.join(', ') : 'Nobody walks it yet'} · ${r.pts.length} point${r.pts.length === 1 ? '' : 's'}`);
  }).join('');
}

// one row a tunnel, whatever the number of its ends
function tunnels() {
  const s10 = store.ed.s10, all = new Map();
  It.tunnelNames(s10).forEach((name, i) => { const t = name.split(',')[0]; all.set(t, [...(all.get(t) || []), i]); });
  const place = i => placeName((s10[i][2] + s10[i][4]) / 4, (s10[i][3] + s10[i][5]) / 4).toLowerCase();
  const enter = i => s10[i][1] & 0x100;
  return [...all].map(([name, ends]) => {
    const both = ends.length === 2 && ends.every(i => enter(i) && s10[i][0] === ends[0] + ends[1] - i);
    const ins = ends.filter(enter), out = ins.length ? s10[ins[0]][0] : -1;
    const text = !ins.length ? 'No way in' : both ? `${place(ends[0]) === place(ends[1]) ? 'both ends ' + place(ends[0]) : place(ends[0]) + ' and ' + place(ends[1])}, both ways`
      : !s10[out] || out === ins[0] ? 'Leads nowhere yet' : `from ${[...new Set(ins.filter(i => i !== out).map(place))].join(' and ')} to ${place(out)}`;
    return row(ends.some(i => It.isSelected({ k: 'tp', i })), 'tp' + ends[0], ends.slice(1).map(i => 'tp' + i).join(' '), '#c56cf0', name, text.charAt(0).toUpperCase() + text.slice(1));
  }).join('');
}

let html = '';
export function render() {
  if (!store.ed) return;
  const full = store.ed.pts.s16.length >= It.MAX_ROUTES;
  const now = `<div class="box"><h3>Routes</h3><p class="hint">Animals and units walk them. You meet those only in Capture and in story missions.</p>${routes()}
      <button type="button" class="add" data-add="route"${full ? ' disabled' : ''}>+ Draw a route</button>${full ? `<p class="hint">A map has room for ${It.MAX_ROUTES} routes.</p>` : ''}</div>
    <div class="box"><h3>Tunnels</h3><p class="hint">Buddies go in at one end and come out at the other.</p>${tunnels()}
      <button type="button" class="add" data-add="tunnel">+ Add a tunnel</button></div>`;
  if (now !== html) $('pt-list').innerHTML = html = now;
}

export function wire() {
  $('pt-list').addEventListener('click', e => {
    const b = e.target.closest('[data-add]');
    if (b) (b.dataset.add === 'route' ? armRoute : armTunnel)();
  });
}
