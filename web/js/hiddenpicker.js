// Picks what a hidden crate has in it, in the same window as the toys (itempicker.js): what some piles of crates build
// (docs/FORMATS.md, "s2": eight of the game's ten choices), or any weapon, vehicle or power-up (statics.js OWN_TOY).
import { hiddenSource, hiddenWeapon, HIDDEN_CHOICES, pileBuilds, ruleThings } from './items.js';
import { room } from './limits.js';
import { OWN_TOY, ownToys, toysOf, vehiclePlaces } from './statics.js';
import { cfg } from './api.js';
import { FIRST_OWN, store } from './store.js';
import { GROUPS, pickWindow, toyGroup, toyPicture } from './itempicker.js';
import { drawPile, PILES } from './recipes.js';

const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text || '' });
const lower = t => t.charAt(0).toLowerCase() + t.slice(1);

// its picture: the toy, or the pile when the toy is only known once the battle starts
export function hiddenPicture(which) {
  const s = hiddenSource(which);
  return s.toy !== null ? toyPicture(s.toy) : s.own ? el('span', '') : drawPile(PILES[s.pile].size, !!s.blue);
}

// small pictures of what a power-up or a hidden crate gives, for html made as text: dropPics(it) stands for them (a dot
// when there are none), fillPics(root) puts them in
export function dropPics(it) {
  const t = it.k === 'pu' ? store.ed.pts.timers[it.i] : null;
  const own = it.k === 'hw' ? hiddenSource(store.ed.pts.s2[it.i][2]).toy : it.k === 'bc' ? hiddenSource(ruleThings().crates[it.i].kind).toy : null;
  const ids = t ? t.items.slice(0, 3) : own !== null ? [own] : [];
  return ids.length ? `<span class="drops" data-toys="${ids.join(' ')}">${'<i></i>'.repeat(ids.length)}</span>` : `<i class="dot" style="background:${it.col}"></i>`;
}
export function fillPics(root) {
  root.querySelectorAll('[data-toys]').forEach(e => e.replaceChildren(...e.dataset.toys.split(' ').map(id => toyPicture(+id))));
}

// why a crate can't have this choice (record i of s2), else ''
function refuse(i, which) {
  const s2 = store.ed.pts.s2, was = s2[i], before = vehiclePlaces(), armed = toysOf('weapon');
  s2[i] = [was[0], was[1], which];
  const own = ownToys(), places = vehiclePlaces(), weapons = toysOf('weapon');
  s2[i] = was;
  if (own.toys.length > own.most) {
    return `A map can start with ${own.most} different items, besides what crates build. Use one that is already on the map.`;
  }
  if (room().starts && weapons > room().weapons && weapons > armed) {
    return `A battle has room for ${room().weapons} weapons, those that crates build included, and this would be one too many.`;
  }
  return places > room().kinds && places > before
    ? `A battle has room for ${room().kinds} kinds of vehicle and turret, and this would be one too many${room().starts ? '' : ': it would not start'}.` : '';
}

// answers the choice's number for record i of s2, null when closed without picking. i null: for a crate that a rule drops,
// which has now; the game gives those only what its ten choices say, so no toys of their own
export function chooseHidden(title, i, now) {
  const byRule = i === null;
  const search = el('input');
  search.type = 'text';
  search.placeholder = 'Search by name…';
  search.setAttribute('aria-label', 'Search by name');
  const { top, grid, side, close, open } = pickWindow({ title, sub: byRule ? 'One of this map\'s own two items, or something its crates build.' : 'Something the crates of this map build, or anything else.', extra: search });
  // the game's first two choices are the two toys of the map it was made from: shown as what they are
  const current = byRule ? now : store.ed.pts.s2[i][2], own = current < 2 && !byRule ? hiddenSource(current).toy : null;
  let picked = own === null ? current : OWN_TOY + own, group = '';
  const same = w => w === picked;
  const mark = () => grid.querySelectorAll('.toy').forEach(c => {
    c.classList.toggle('on', same(+c.dataset.which));
    c.setAttribute('aria-pressed', String(same(+c.dataset.which)));
  });
  const from = w => (w < 2 ? 'Always this, whatever crates build.' : w >= OWN_TOY ? 'Always this, whatever crates build.' : hiddenSource(w).toy === null
    ? 'What it is depends on the battle\'s toys: this map\'s, unless the host picks others.' : `It is ${lower(pileBuilds(hiddenSource(w)))}.`);
  function preview() {
    side.replaceChildren();
    const name = hiddenWeapon(picked), go = el('div', 'pk-go'), use = el('button', 'pill main', 'Use it');
    if (!name) { side.append(el('p', 'hint', 'Nothing chosen yet: pick one on the left.')); return; }
    const big = el('div', 'pk-big'), why = picked === current || own !== null && picked === OWN_TOY + own || byRule ? '' : refuse(i, picked);
    big.append(hiddenPicture(picked));
    side.append(big, el('h3', '', name), el('div', 'hint', from(picked)));
    if (why) side.append(el('div', 'rc-warn', why));
    use.type = 'button';
    use.disabled = !!why;
    use.onclick = () => close(own !== null && picked === OWN_TOY + own ? current : picked);
    go.append(use);
    side.append(go);
  }
  const chips = el('div', 'pk-chips'), kinds = Object.entries(GROUPS).filter(([k]) => k !== 'buddy' && !byRule);   // the game leaves buddies out
  for (const [k, label] of [['', 'All'], ['crates', 'What crates build'], ...kinds]) {
    const b = el('button', '', label);
    b.type = 'button';
    b.dataset.group = k;
    b.onclick = () => { group = k; list(); };
    chips.append(b);
  }
  if (!byRule) top.after(chips);
  function list() {
    const q = search.value.trim().toLowerCase(), shown = q ? '' : group;   // a search looks everywhere
    chips.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.group === shown));
    grid.replaceChildren();
    const add = (label, choices) => {
      const these = choices.filter(w => (hiddenWeapon(w) || '').toLowerCase().includes(q));
      if (!these.length) return;
      const box = el('div', 'pk-grid');
      for (const w of these) {
        const b = el('button', 'toy');
        b.type = 'button';
        b.dataset.which = w;
        b.title = hiddenWeapon(w);
        b.append(hiddenPicture(w), el('span', 'toy-name', hiddenWeapon(w)));
        b.onclick = () => { picked = w; mark(); preview(); };
        b.ondblclick = () => { if (byRule || !refuse(i, w)) close(w); };
        box.append(b);
      }
      grid.append(el('h4', '', label), box);
    };
    if (byRule) add('This map\'s own', [0, 1].filter(hiddenWeapon));
    if (!shown || shown === 'crates') add('What crates build', Array.from({ length: HIDDEN_CHOICES - 2 }, (_, k) => k + 2));
    for (const [g, label] of kinds) {
      if (!shown || shown === g) add(label, store.cat.toys.map((_, t) => t).filter(t => t < FIRST_OWN && toyGroup(t) === g).map(t => OWN_TOY + t));
    }
    if (!grid.firstChild) grid.append(el('div', 'hint', `Nothing called “${search.value.trim()}” here.`));
    else if (!cfg.port && !byRule) grid.append(el('p', 'hint pk-more', 'On a disc image (ISO), only what crates build can lie here: anything else works in the PC game.'));
    mark();
  }
  search.oninput = list;
  list();
  preview();
  return open();
}
