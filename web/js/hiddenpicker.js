// Picks what a hidden weapon crate gives, in the same window as the toys (itempicker.js). The game has room for ten
// choices only (docs/FORMATS.md, "s2"): the map's own two weapons, and what some piles of crates build.
import { hiddenSource, hiddenWeapon, HIDDEN_CHOICES, pileBuilds } from './items.js';
import { store } from './store.js';
import { pickWindow, toyPicture } from './itempicker.js';
import { drawPile, PILES } from './recipes.js';

const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text || '' });
const lower = t => t.charAt(0).toLowerCase() + t.slice(1);

// its picture: the toy, or the pile when the toy is only known once the battle starts
export function hiddenPicture(which) {
  const s = hiddenSource(which);
  return s.toy !== null ? toyPicture(s.toy) : s.own ? el('span', '') : drawPile(PILES[s.pile].size, !!s.blue);
}

// small pictures of what a power-up or a hidden weapon gives, for html made as text: dropPics(it) stands for them (a dot
// when there are none), fillPics(root) puts them in
export function dropPics(it) {
  const t = it.k === 'pu' ? store.ed.pts.timers[it.i] : null, own = it.k === 'hw' ? hiddenSource(store.ed.pts.s2[it.i][2]).toy : null;
  const ids = t ? t.items.slice(0, 3) : own !== null ? [own] : [];
  return ids.length ? `<span class="drops" data-toys="${ids.join(' ')}">${'<i></i>'.repeat(ids.length)}</span>` : `<i class="dot" style="background:${it.col}"></i>`;
}
export function fillPics(root) {
  root.querySelectorAll('[data-toys]').forEach(e => e.replaceChildren(...e.dataset.toys.split(' ').map(id => toyPicture(+id))));
}

// answers the choice's number, null when closed without picking
export function chooseHidden(title, current) {
  const { grid, side, close, open } = pickWindow({ title, sub: 'It can be one of the two extras of this map, or something its crates build.' });
  const from = w => { const s = hiddenSource(w); return s.own ? 'It comes with the map of the game you started from, and can’t be changed.' : `It is ${lower(pileBuilds(s))}.`; };
  let picked = current;
  const mark = () => grid.querySelectorAll('.toy').forEach(c => {
    c.classList.toggle('on', +c.dataset.which === picked);
    c.setAttribute('aria-pressed', String(+c.dataset.which === picked));
  });
  function preview() {
    side.replaceChildren();
    const name = hiddenWeapon(picked), go = el('div', 'pk-go'), use = el('button', 'pill main', 'Use it');
    if (!name) { side.append(el('p', 'hint', 'Nothing chosen yet: pick one on the left.')); return; }
    const big = el('div', 'pk-big');
    big.append(hiddenPicture(picked));
    use.type = 'button';
    use.onclick = () => close(picked);
    go.append(use);
    side.append(big, el('h3', '', name), el('div', 'hint', hiddenSource(picked).toy === null
      ? 'What it is gets chosen before each battle, on the TOYS row of BATTLE SELECT.' : from(picked)), go);
  }
  const all = Array.from({ length: HIDDEN_CHOICES }, (_, w) => w).filter(w => hiddenWeapon(w));
  for (const [label, own] of [['Only on this map', true], ['What crates build', false]]) {
    const these = all.filter(w => !!hiddenSource(w).own === own);
    if (!these.length) continue;
    const box = el('div', 'pk-grid');
    for (const w of these) {
      const b = el('button', 'toy');
      b.type = 'button';
      b.dataset.which = w;
      b.title = from(w);
      b.append(hiddenPicture(w), el('span', 'toy-name', hiddenWeapon(w)));
      b.onclick = () => { picked = w; mark(); preview(); };
      b.ondblclick = () => close(w);
      box.append(b);
    }
    grid.append(el('h4', '', label), box);
  }
  const more = el('p', 'hint pk-more', 'Looking for another weapon? Make it something the crates build, then choose it here. '), b = el('button', '', 'Change what crates build');
  b.type = 'button';
  b.dataset.go = 'crates';
  b.addEventListener('click', () => close());
  more.append(b);
  grid.append(more);
  mark();
  preview();
  return open();
}
