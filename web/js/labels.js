// The names on the map: a tag over each team, crate zone, tunnel end and thing to pick up, in both views, and the name
// under the pointer. A tag stands for its item: clicking or dragging it is clicking or dragging the item. The views give
// the places on the screen (at) each time they draw.
import { store } from './store.js';
import { AREAS, heightAt, isSelected, shown, wpAt } from './items.js';
import { crateIcon, isOn, GAME_DEFAULT } from './zonecard.js';
import { COLORS } from './teams.js';
import { dropPics, fillPics } from './hiddenpicker.js';

const TAGGED = ['s0', 'cz', 'tp', 'hw', 'pu', 'fs', 'sw', 'bc', 'ea'];
const box = () => document.getElementById('tags');
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

let tags = [], html = '', rev = -1;       // [{it, el, w, h, x, y}]

function text(it) {
  if (it.k === 's0') {
    const t = store.ed.teams, first = it.i === 0 && (!t.battles.length || t.starts === 'fixed');
    return `<i class="chip" style="background:${COLORS[it.i % COLORS.length]}">${it.i + 1}</i>${it.lbl}${first ? ' <em>★</em>' : ''}`;
  }
  if (it.k === 'cz') {
    const row = store.ed.zcfg[it.i] || GAME_DEFAULT, on = [0, 1].filter(k => isOn(row, k));
    return on.map(k => crateIcon(k, 13)).join('') + esc(it.place) + (on.length ? '' : ' (off)');
  }
  if (it.k === 'bc') return crateIcon(2, 13) + esc(it.lbl.split(':')[0]) + dropPics(it);
  return (it.k === 'hw' || it.k === 'pu' ? dropPics(it) : `<i class="dot" style="background:${it.col}"></i>`) + esc(it.k === 'wp' || it.k === 'tp' && it.lbl.endsWith('both ways') ? it.lbl.split(',')[0] : it.k === 'hw' || it.k === 'pu' ? it.lbl.split(':')[0] : it.k === 'ea' ? AREAS[it.kind].name : it.lbl);
}

// the tags made again when what they say changed; at(x, z, y) gives a point's place on the page's map
function make() {
  if (rev === store.rev) return;
  rev = store.rev;
  const list = store.ed ? shown().filter(it => TAGGED.includes(it.k) || it.k === 'wp' && !wpAt(it.i)[1]) : [];      // a route's is at its first point
  const now = list.map(it => `<span class="tag${isSelected(it) ? ' on' : ''}">${text(it)}</span>`).join('');
  if (now !== html || tags.length !== list.length) {
    box().innerHTML = html = now;
    fillPics(box());
    tags = list.map((it, n) => { const el = box().children[n]; return { el, w: el.offsetWidth, h: el.offsetHeight }; });
  }
  list.forEach((it, n) => { tags[n].it = it; });
}

export function place(at) {
  if (!store.ed) return;
  make();
  const put = [];
  for (const t of tags) {
    const p = at(t.it.x, t.it.z, heightAt(t.it.x / 8, t.it.z / 8) + (t.it.k === 's0' ? 1.6 : 0.6));
    t.el.style.visibility = p ? '' : 'hidden';
    if (!p) { t.x = -1e4; continue; }
    t.x = p[0] - t.w / 2;
    t.y = p[1] - t.h - 6;
    for (let n = 0; n < 6; n++) {           // one that would cover another goes above it
      const o = put.find(q => t.x < q.x + q.w && q.x < t.x + t.w && t.y < q.y + q.h && q.y < t.y + t.h);
      if (!o) break;
      t.y = o.y - t.h - 2;
    }
    put.push(t);
    t.el.style.transform = `translate(${Math.round(t.x)}px,${Math.round(t.y)}px)`;
  }
}

// the item whose tag is at this place of the map
export function hit(x, y) {
  const t = [...tags].reverse().find(q => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
  return t ? t.it : null;
}

// ---- the name under the pointer ----
export function hover(it, x, y) {
  const tip = document.getElementById('tip');
  tip.style.display = it ? 'block' : 'none';
  if (!it) return;
  tip.textContent = it.lbl;
  tip.classList.toggle('bad', !!it.bad);
  tip.style.left = x + 14 + 'px';
  tip.style.top = y + 16 + 'px';
}
