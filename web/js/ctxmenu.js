// Right-click on a marker (2D and 3D): a menu with what can be done to it, or to everything selected when it is one of
// them; on empty ground, the selection's own entries.
import { store } from './store.js';
import * as It from './items.js';
import { room } from './teams.js';
import { addTeam, addZone } from './catalog.js';
import { menu as groundMenu } from './ground.js';
import { areaUnder } from './stage.js';
import { duplicate, remove, selectTeam, teamOf } from './card.js';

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

const tell = err => { if (err) store.say('⚠ ' + err); };

// the items like this one: the same kind, and the same model / unit type / turret type
function likeThis(it) {
  const st = store.ed;
  const key = o => o.k === 'in' ? st.inst[o.i][0] : o.k === 's6' ? st.s6.records[o.i][0] : o.k === 'tr' ? st.extra[o.i][5] : o.k === 'ea' ? o.kind : o.k === 'hm' ? o.own.model : 0;
  const k = key(it);
  return It.items().filter(o => o.k === it.k && key(o) === k && (!It.isScenery(o.k) || store.view.layers.obj));
}

// x, y: the page position of the click; it: the item under it (null: empty ground); w: the ground point there
// ([wx, wz] canvas world) for the placing entries
export function openFor(x, y, it, w) {
  const ground = !it && w && groundMenu(...w), area = ground && store.tool === 'select' && areaUnder(...w);
  if (area) {
    store.apply(() => It.setSelection([area]), 'select');
    ground.unshift({ label: 'Duplicate the area', run: duplicate }, { label: 'Delete the area', danger: true, run: remove }, '-');
  }
  if (ground) { openMenu(x, y, ground); return true; }
  if (it && !It.isSelected(it)) {
    if (it.k === 's0') selectTeam(it.i); else store.apply(() => It.setSelection([it]), 'select');
  }
  const n = It.selection().length;
  const team = teamOf(), what = team >= 0 ? ' team' : n > 1 ? ` all ${n}` : '';
  const entries = [];
  if (n && !It.selection().every(s => It.isRules(s.k))) {
    if (team < 0 || room()) entries.push({ label: (team >= 0 ? 'Copy' : 'Duplicate') + what, run: duplicate });
    if (team < 0 || store.ed.s0.length > 1) entries.push({ label: 'Delete' + what, danger: true, run: remove });
    entries.push('-');
  }
  if (it) {
    const like = likeThis(it);
    if (like.length > 1)
      entries.push({ label: `Select all ${like.length} like this`, run: () => store.apply(s => {
        s.group = like.map(o => ({ k: o.k, i: o.i })); s.sel = { k: it.k, i: it.i };
      }, 'select') });
  }
  if (n) entries.push({ label: 'Deselect', run: () => store.apply(() => It.clearSelection(), 'select') });
  if (!it && w) {
    if (entries.length) entries.push('-');
    if (room()) entries.push({ label: 'Add a team here', run: () => tell(addTeam(w[0], w[1])) });
    entries.push({ label: 'Add a crate zone here', run: () => tell(addZone(w[0], w[1])) });
  }
  if (!entries.length) return false;
  if (entries[entries.length - 1] === '-') entries.pop();
  openMenu(x, y, entries);
  return true;
}
