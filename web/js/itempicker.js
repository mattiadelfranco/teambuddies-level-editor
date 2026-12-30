// The toys (what a pile of crates turns into), shown so they can be told apart, and the big window that picks one.
// Pictures come from the player's disc through the server: weapons and power-ups by their icon, buddies and vehicles
// by their 3D model (tools/tb_toys.py says which toy has what).
import { api } from './api.js';
import { store } from './store.js';
import { globalThumb } from './thumbs.js';
import { title } from './statics.js';

export const GROUPS = { weapon: 'Weapons', buddy: 'Buddies', vehicle: 'Vehicles', turret: 'Turrets', powerup: 'Power-ups' };
const ABOUT = {
  weapon: 'Lands on the ground, for whoever picks it up.',
  buddy: 'Joins the team. A team that already has all its buddies gets health and ammo instead.',
  vehicle: 'Ready to drive. With too many vehicles on the map, health and ammo come out instead.',
  turret: 'Counts as a vehicle: with too many on the map, health and ammo come out instead.',
  powerup: 'Lands on the ground, for whoever picks it up.',
};

export const toyName = id => ((store.cat.toys[id] || {}).own ? store.cat.toyNames[id] : title(store.cat.toyNames[id] || 'Toy ' + id));
export const toyGroup = id => (store.cat.toys[id] || {}).group || '';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

// a picture without the empty space around it
const trimmed = new Map();
function trim(key, picture) {
  if (!trimmed.has(key)) trimmed.set(key, picture().then(u => u && new Promise(res => {
    const im = new Image();
    im.onerror = () => res(u);
    im.onload = () => {
      const c = document.createElement('canvas');
      const w = c.width = im.width, h = c.height = im.height;
      const x = c.getContext('2d');
      x.drawImage(im, 0, 0);
      const px = x.getImageData(0, 0, w, h).data;
      let l = w, t = h, r = -1, b = -1;
      for (let i = 3, n = 0; i < px.length; i += 4, n++) if (px[i]) {
        l = Math.min(l, n % w); r = Math.max(r, n % w); t = Math.min(t, n / w | 0); b = n / w | 0;
      }
      if (r < 0) return res(u);
      c.width = r - l + 1; c.height = b - t + 1;
      x.drawImage(im, -l, -t);
      res(c.toDataURL());
    };
    im.src = u;
  })));
  return trimmed.get(key);
}

export function toyPicture(id, box = el('span', 'toy-pic')) {
  const t = store.cat.toys[id] || {};
  const show = (u, px) => {
    if (!u) { box.textContent = 'no picture'; box.title = 'The game has no picture of it'; return; }
    const im = new Image();
    im.alt = '';
    im.src = u;
    if (px) im.className = 'px';
    box.replaceChildren(im);
  };
  const icon = () => trim('i' + id, () => api.toyIcons().then(all => all[id])).then(u => show(u, true)).catch(() => show(null));
  if (t.png) show('data:image/png;base64,' + t.png, false);
  else if (t.own) Promise.all([api.weapons(), api.toyIcons()]).then(([g, all]) => show(all[Object.keys(g.toys).find(i => g.toys[i].icon === t.icon)], true)).catch(() => show(null));
  else if (t.model) trim('m' + t.model, () => globalThumb(String(t.model).padStart(4, '0'))).then(u => (u ? show(u, false) : icon())).catch(icon);
  else icon();
  return box;
}

export function toyCard(id, onclick) {
  const b = el('button', 'toy');
  b.type = 'button';
  b.dataset.toy = id;
  b.title = toyName(id);
  b.append(toyPicture(id), el('span', 'toy-name', toyName(id)));
  if ((store.cat.toys[id] || {}).super) b.append(el('span', 'toy-super', 'SUPER'));
  b.onclick = onclick;
  return b;
}

// the mega partner the game's own sets give a toy most often (undefined: none)
export function partner(id) {
  for (const sets of [store.cat.toySets, Object.values(store.cat.recipes)]) {
    const n = {};
    for (const s of sets) for (const [a, b] of s.pairs) if (a === id) n[b] = (n[b] || 0) + 1;
    const best = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
    if (best !== undefined) return +best;
  }
  return undefined;
}

// the window of the pickers, over the map: its title row (title, sub, picture, extra: a search box), the list and, on
// the right, what is picked. open() shows it and answers what close(answer) was given; null when closed without picking
export function pickWindow({ title, sub, picture, extra }) {
  const d = el('dialog', 'pk');
  d.setAttribute('aria-label', title);
  const top = el('div', 'pk-top'), head = el('div', 'pk-head'), body = el('div', 'pk-body');
  const grid = el('div', 'pk-list'), side = el('div', 'pk-side'), x = el('button', '', '✕');
  let answer = null;
  const close = a => { if (a !== undefined) answer = a; d.close(); };
  head.append(el('h2', '', title), el('div', 'hint', sub));
  x.type = 'button';
  x.title = 'Close without changing it (Esc)';
  x.onclick = () => d.close();
  if (picture) top.append(picture);
  top.append(head);
  if (extra) top.append(extra);
  top.append(x);
  body.append(grid, side);
  d.append(top, body);
  // over the map, so what it is for stays in sight
  function place() {
    const r = document.getElementById('viewport').getBoundingClientRect();
    const w = Math.max(560, Math.min(1000, r.width - 24)), h = Math.min(820, r.height - 24);
    d.style.width = w + 'px';
    d.style.height = h + 'px';
    d.style.left = Math.max(8, r.left + (r.width - w) / 2) + 'px';
    d.style.top = r.top + (r.height - h) / 2 + 'px';
  }
  const open = () => new Promise(resolve => {
    d.addEventListener('keydown', e => e.stopPropagation());   // the map's keys (Delete, B, C…) stay out of it
    d.addEventListener('click', e => { if (e.target === d) d.close(); });   // outside the window
    d.addEventListener('close', () => { removeEventListener('resize', place); d.remove(); resolve(answer); }, { once: true });
    addEventListener('resize', place);
    document.body.append(d);
    place();
    d.showModal();
    const on = grid.querySelector('.toy.on, .kit.on') || extra || grid.querySelector('.toy');
    if (on && on !== extra) on.scrollIntoView({ block: 'center' });
    (on || x).focus();
  });
  return { top, grid, side, close, open };
}

// opts: {title, sub, picture (an element), current (toy id), only (a group: the others can't be picked), why (the
// reason), pair (a normal toy: offer its mega partner too), note(id) -> a warning or ''}
// mine(): the player's own weapons that are not among the toys yet, a promise of [{id, name, png or toy: its picture}]; makeOne(): opens where they are
// made, in another tab
// answers [toy] or [toy, mega partner], or [{id}] of `mine`; null when closed without picking
export function pickToy(opts) {
  let picked = opts.current;
  let group = opts.only || toyGroup(picked) || 'weapon';
  const weaponsToo = !!opts.mine && (!opts.only || opts.only === 'weapon');
  let mine = [];

  const search = el('input');
  search.type = 'text';
  search.placeholder = 'Search by name…';
  search.setAttribute('aria-label', 'Search by name');
  const { top, grid, side, close: use, open } = pickWindow({ ...opts, extra: search });

  const chips = el('div', 'pk-chips');
  for (const [k, label] of [['', 'All'], ...Object.entries(GROUPS)]) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.group = k;
    if (opts.only && k !== opts.only) { b.disabled = true; b.title = opts.why; }
    b.onclick = () => { group = k; list(); };
    chips.append(b);
  }
  if (opts.only) chips.append(el('span', 'hint', opts.why));
  top.after(chips);

  function minePicture(m) {
    if (!m.png) return toyPicture(m.toy);
    const box = el('span', 'toy-pic');
    box.append(Object.assign(new Image(), { alt: '', src: 'data:image/png;base64,' + m.png }));
    return box;
  }
  function mineCard(m) {
    const b = el('button', 'toy');
    b.type = 'button';
    b.dataset.mine = m.id;
    b.title = m.name;
    b.append(minePicture(m), el('span', 'toy-name', m.name));
    b.onclick = () => { picked = m; mark(); preview(); };
    b.ondblclick = () => use([{ id: m.id }]);
    return b;
  }

  const mark = () => grid.querySelectorAll('.toy').forEach(c => {
    const on = c.dataset.mine ? picked.id === c.dataset.mine : +c.dataset.toy === picked;
    c.classList.toggle('on', on);
    c.setAttribute('aria-pressed', String(on));
  });

  function preview() {
    side.replaceChildren();
    const big = el('div', 'pk-big');
    if (picked.id) {
      const go = el('div', 'pk-go'), b = Object.assign(el('button', 'pill main', 'Use it'), { type: 'button', onclick: () => use([{ id: picked.id }]) });
      big.append(minePicture(picked));
      go.append(b);
      side.append(big, el('h3', '', picked.name), el('div', 'hint', 'A weapon of yours. It goes into this map, and whoever plays the map finds it.'), go);
      return;
    }
    big.append(toyPicture(picked));
    side.append(big, el('h3', '', toyName(picked)), el('div', 'hint', ABOUT[toyGroup(picked)] || 'The game never finished this one: better another.'));
    const mega = opts.pair ? partner(picked) : undefined;
    if (mega !== undefined) {
      const p = el('div', 'pk-pair'), t = el('div');
      t.append(el('span', 'hint', 'With a blue crate'), el('b', '', toyName(mega)), el('span', 'hint', 'the game\'s own pair'));
      p.append(toyPicture(mega), t);
      side.append(p);
    }
    const why = opts.note(picked);
    if (why) side.append(el('div', 'rc-warn', why));
    const go = el('div', 'pk-go');
    const button = (label, ids, main) => {
      const b = el('button', main ? 'pill main' : '', label);
      b.type = 'button';
      b.onclick = () => use(ids);
      go.append(b);
    };
    if (mega !== undefined) {
      button('Use both', [picked, mega], true);
      button('Only this one', [picked]);
    } else button('Use it', [picked], true);
    side.append(go);
  }

  function list() {
    const q = search.value.trim().toLowerCase();
    // a search looks everywhere it may
    const shown = opts.only || (q ? '' : group);
    chips.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.group === shown));
    grid.replaceChildren();
    const card = i => {
      const c = toyCard(i, () => { picked = i; mark(); preview(); });
      c.ondblclick = () => use([i]);
      return c;
    };
    const has = g => store.cat.toys.map((t, i) => i).filter(i => toyGroup(i) === g && toyName(i).toLowerCase().includes(q));
    const isOwn = i => toyGroup(i) === 'weapon' && !!store.cat.toys[i].own;      // of the player's, in the map already
    const own = shown && shown !== 'weapon' ? [] : [...has('weapon').filter(isOwn).map(card), ...mine.filter(m => m.name.toLowerCase().includes(q)).map(mineCard)];
    if (own.length || weaponsToo && !q && (!shown || shown === 'weapon')) {
      const box = el('div', 'pk-grid'), add = el('button', 'toy pk-new');
      box.append(...own);
      add.type = 'button';
      add.title = 'Opens the Weapon workshop in another tab. Save the weapon there, come back, and it is here.';
      add.append(el('span', 'toy-pic', '+'), el('span', 'toy-name', 'New weapon ↗'));
      add.onclick = () => opts.makeOne();
      if (weaponsToo && !q) box.append(add);
      grid.append(el('h4', '', 'Your weapons'), box);
      if (shown) grid.append(el('h4', '', GROUPS.weapon));
    }
    for (const [g, label] of Object.entries(GROUPS)) {
      if (shown && g !== shown) continue;
      const ids = has(g).filter(i => !isOwn(i));
      if (!ids.length) continue;
      if (!shown) grid.append(el('h4', '', label));
      const box = el('div', 'pk-grid');
      box.append(...ids.map(card));
      grid.append(box);
    }
    if (!grid.firstChild) grid.append(el('div', 'hint', `Nothing called “${search.value.trim()}” here.`));
    mark();
  }
  search.oninput = list;

  const again = () => opts.mine().then(all => { if (JSON.stringify(all) !== JSON.stringify(mine)) { mine = all; list(); } }).catch(e => store.say('⚠ Your weapons could not be read: ' + e.message));
  list();
  preview();
  if (!weaponsToo) return open();
  again();
  window.addEventListener('focus', again);      // back from where they are made
  return open().finally(() => window.removeEventListener('focus', again));
}
