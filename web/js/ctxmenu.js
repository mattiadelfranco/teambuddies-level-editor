// Right-click on a marker (2D and 3D): a menu with what can be done to it, or to everything selected when it is one of
// them; on empty ground, the selection's own entries.
import { store, ZONE_PRESETS } from './store.js';
import * as It from './items.js';
import { room, FULL } from './teams.js';

let el = null;

export function closeMenu() { if (el) { el.remove(); el = null; } }

export function openMenu(x, y, entries) {
  closeMenu();
  el = document.createElement('div');
  el.className = 'ctxmenu';
  for (const e of entries) {
    if (e === '-') { el.appendChild(document.createElement('hr')); continue; }
    const b = document.createElement('button');
    b.textContent = e.label;
    if (e.danger) b.className = 'danger';
    b.onclick = ev => { ev.stopPropagation(); closeMenu(); e.run(); };
    el.appendChild(b);
  }
  document.body.appendChild(el);
  const r = el.getBoundingClientRect();
  el.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
  el.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
}

window.addEventListener('mousedown', e => { if (el && !el.contains(e.target)) closeMenu(); }, true);
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
window.addEventListener('blur', closeMenu);

const say = err => { if (err) store.say(err); };

function del() {
  const list = It.selection();
  if (list.some(s => s.k === 's0') && !confirm(list.length > 1
    ? `Delete ${list.length} items, pads among them? Each pad is a team.`
    : 'Delete this pad? Its team goes, and the teams after it move up one number. (Level tab, Teams: Delete team takes its house and flag too.)')) return;
  let err;
  store.apply(() => { err = It.deleteSelection(); });
  say(err);
}

// the items like this one: the same kind, and the same model / unit type / turret type
function likeThis(it) {
  const st = store.ed;
  const key = o => o.k === 'in' ? st.inst[o.i][0] : o.k === 's6' ? st.s6.records[o.i][0] : o.k === 'tr' ? st.extra[o.i][5] : 0;
  const k = key(it);
  return It.items().filter(o => o.k === it.k && key(o) === k && (o.k !== 'in' || store.view.layers.obj));
}

const STANDARD = 'standard (3 at start, every 150)';

// quick placing at a ground point (canvas world): the team kit and a crate zone ready to play (also B / C)
export function addKit(wx, wz) {
  if (!room()) { store.say(FULL()); return; }
  let parts;
  store.apply(() => { parts = It.addTeamAt(wx, wz); });
  store.say(`new team ${store.ed.s0.length}: pad` + (parts.length ? ' + ' + parts.join(' + ') : '')
    + ' here, selected together: drag one to move the kit. The teams are listed in the Level tab.');
}
export function addCrates(wx, wz) {
  let ok;
  store.apply(() => { ok = It.addZoneAt(wx, wz, ZONE_PRESETS[STANDARD]); });
  store.say(ok ? 'new crate zone here (3 crates at the start, then one every 150): drag it near the pad it serves; its settings are in the Inspector.'
               : 'this level has no crate zone to copy the shape of');
}

// x, y: the page position of the click; it: the item under it (null: empty ground); w: the ground point there
// ([wx, wz] canvas world) for the placing entries
export function openFor(x, y, it, w) {
  if (it && !It.isSelected(it)) store.apply(s => { s.sel = { k: it.k, i: it.i }; s.group = []; }, 'select');
  const n = It.selection().length;
  const what = n > 1 ? ` (${n})` : '';
  const entries = [];
  if (n) {
    entries.push({ label: '⧉ Duplicate' + what, run: () => store.apply(() => It.duplicateSelection()) });
    entries.push({ label: '🗑 Delete' + what, danger: true, run: del });
    entries.push('-');
  }
  if (it) {
    const like = likeThis(it);
    if (like.length > 1)
      entries.push({ label: `Select all like this (${like.length})`, run: () => store.apply(s => {
        s.group = like.map(o => ({ k: o.k, i: o.i })); s.sel = { k: it.k, i: it.i };
      }, 'select') });
  }
  if (n) entries.push({ label: 'Deselect', run: () => store.apply(() => It.clearSelection(), 'select') });
  if (!it && w) {
    if (entries.length) entries.push('-');
    entries.push({ label: '➕ Team kit here (pad + base + flag + crates)   B', run: () => addKit(w[0], w[1]) });
    entries.push({ label: '📦 Crate zone here   C', run: () => addCrates(w[0], w[1]) });
  }
  if (!entries.length) return false;
  if (entries[entries.length - 1] === '-') entries.pop();
  openMenu(x, y, entries);
  return true;
}
