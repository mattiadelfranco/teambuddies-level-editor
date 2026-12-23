// What crates build (the Crates section): what each pile of crates on a pad turns into (docs/FORMATS.md, "Crate recipes"). They belong to the map
// (tbmap.json's "crates") and are the map's default toys: the host can pick others before a battle.
import { cfg } from './api.js';
import { store } from './store.js';
import { title, mapName, vehiclePlaces, MAX_VEHICLES } from './statics.js';
import { GROUPS, pickToy, toyCard, toyGroup, toyName } from './itempicker.js';

// the six piles the game knows, in the recipes' order: crates across, up and deep. needs: what the red pile must give,
// because every team starts with it and the game doesn't check
export const PILES = [
  { size: [1, 1, 1], name: '1 crate', needs: 'weapon', why: 'Weapons only: it is also the one the teams\' buddies start with.' },
  { size: [2, 1, 1], name: '2 side by side' },
  { size: [1, 2, 1], name: '2 stacked', needs: 'buddy', why: 'Buddies only: every team also starts with this one.' },
  { size: [2, 1, 2], name: '4 flat' },
  { size: [2, 2, 1], name: '4 as a wall', needs: 'buddy', why: 'Buddies only: in some battles the teams also start with this one.' },
  { size: [2, 2, 2], name: '8, a full cube' },
];

const $ = id => document.getElementById(id);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function drawPile([w, h, d], blue) {
  const c = document.createElement('canvas');
  c.className = 'rc-stack';
  c.width = 140; c.height = 96;
  const x = c.getContext('2d'), S = 14, K = 6;   // a crate's face, and how far each row behind is moved
  const [face, lid, side] = blue ? ['#1b2df0', '#4a5cff', '#0c178f'] : ['#ee1c1c', '#ff5a4a', '#9d0c0c'];
  x.scale(2, 2);
  x.strokeStyle = '#0008';
  x.lineWidth = 0.8;
  const quad = (colour, ...p) => {
    x.fillStyle = colour;
    x.beginPath();
    for (let i = 0; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]);
    x.closePath(); x.fill(); x.stroke();
  };
  for (let k = d - 1; k >= 0; k--) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const l = 1 + i * S + k * K, t = 46 - (j + 1) * S - k * K, r = l + S, b = t + S;
    quad(face, l, t, r, t, r, b, l, b);
    quad(lid, l, t, l + K, t - K, r + K, t - K, r, t);
    quad(side, r, t, r + K, t - K, r + K, b - K, r, b);
    x.fillStyle = '#ffe600';
    x.fillRect(l + 4, t + 4, S - 8, S - 8);
  }
  return c;
}

const wrong = (i, toy) => PILES[i].needs && toyGroup(toy) !== PILES[i].needs;
const change = pairs => store.apply(s => { s.ed.crates = pairs; s.ed.cratesTouched = true; });
const withToys = (i, j, toys) => store.ed.crates.map((p, k) => (k !== i ? p.slice()
  : toys.length > 1 ? toys.slice() : j ? [p[0], toys[0]] : [toys[0], p[1]]));

function tooMany(pairs) {
  const n = vehiclePlaces(pairs);
  return n > MAX_VEHICLES ? `⚠ Too many vehicles: the battle would not start. A map has room for ${MAX_VEHICLES}, counting `
    + `each pile that builds a vehicle or a turret and each kind already on the map; here they would be ${n}.` : '';
}

async function choose(i, j) {
  const p = PILES[i], entry = store.entry;
  const toys = await pickToy({
    title: `What does “${p.name}” build?`,
    sub: j ? 'with at least one blue crate' : 'all red crates',
    picture: drawPile(p.size, !!j),
    current: store.ed.crates[i][j],
    only: j ? undefined : p.needs, why: p.why,
    pair: !j,
    note: id => tooMany(withToys(i, j, [id])),
  });
  if (toys && store.entry === entry) {
    const pairs = withToys(i, j, toys);
    if (!same(pairs, store.ed.crates)) change(pairs);
  }
  const card = document.querySelector(`#tab-recipes [data-slot="${i}-${j}"]`);
  if (card) card.focus();
}

// where to start from: BATTLE SELECT's sets, then the story missions' ones
function startFrom() {
  const s = document.createElement('select');
  s.setAttribute('aria-label', 'Start from');
  const mine = new Option('your own mix', '');
  s.append(mine);
  const levels = new Map((store.cat.levels || []).map(l => [+l.entry - 512, l.name]));
  const sets = [];
  const add = (label, list) => {
    const g = document.createElement('optgroup');
    g.label = label;
    for (const [name, pairs] of list) {
      g.append(new Option(name, sets.length));
      sets.push(pairs);
    }
    s.append(g);
  };
  add('BATTLE SELECT\'s toys', store.cat.toySets.map(t => [title(t.name), t.pairs]));
  add('Story missions', Object.entries(store.cat.recipes).filter(([m]) => levels.has(+m)).map(([m, r]) => [mapName(+m), r.pairs]));
  const at = sets.findIndex(p => same(p, store.ed.crates));
  s.value = at < 0 ? '' : String(at);
  mine.disabled = true;
  s.onchange = () => change(sets[+s.value].map(p => p.slice()));
  return s;
}

const div = (cls, html) => { const e = document.createElement('div'); e.className = cls; if (html) e.innerHTML = html; return e; };

let shown = null, last = {};   // what is on screen; each map's own recipes, kept while the host's choice is on
export function render() {
  const own = store.ed.crates, tab = $('tab-recipes');
  const now = JSON.stringify([store.entry, own, own && tooMany(own)]);
  if (now === shown) return;
  shown = now;
  tab.replaceChildren();
  const seg = div('seg');
  for (const [label, on, set, tip] of [
    ['The world\'s toys', !own, () => { last[store.entry] = own; change(null); }, 'The toys of the world this map was made from'],
    ['This map\'s toys', !!own, () => change((last[store.entry] || store.cat.toySets[0].pairs).map(p => p.slice())), 'Toys you choose here, pile by pile'],
  ]) {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = tip;
    b.className = on ? 'on' : '';
    b.setAttribute('aria-pressed', String(on));
    b.onclick = () => { if (!on) set(); };
    seg.append(b);
  }
  tab.append(seg);
  if (!own) {
    tab.append(div('hint', 'By default, a battle here gives the toys of the world this map was made from. '
      + 'Choose “This map\'s toys” to decide them yourself, pile by pile. The host can still pick other toys before a battle.'
      + (cfg.port ? '' : ' (In an ISO\'s story mission, the mission\'s recipes stay as they are on the disc.)')));
    return;
  }
  tab.append(div('hint', 'By default, a battle here gives these toys. The host can still pick other toys before a battle.'));
  const from = div('rc-from', '<span>Start from</span>');
  from.append(startFrom());
  tab.append(from);
  const warn = tooMany(own);
  if (warn) tab.append(div('rc-warn', warn));
  tab.append(div('rc-row rc-head', '<span>Pile on the pad</span><span class="rc-red">All red crates</span><span class="rc-blue">At least one blue</span>'));
  PILES.forEach((p, i) => {
    const row = div('rc-row'), pile = div('rc-pile');
    pile.append(drawPile(p.size, false), p.name);
    if (p.needs) pile.append(Object.assign(document.createElement('small'), { textContent: `red: ${GROUPS[p.needs].toLowerCase()} only`, title: p.why }));
    row.append(pile);
    own[i].forEach((toy, j) => {
      const c = toyCard(toy, () => choose(i, j));
      c.dataset.slot = i + '-' + j;
      c.setAttribute('aria-label', `${p.name}, ${j ? 'at least one blue' : 'all red'}: ${toyName(toy)}. Change it`);
      if (!j && wrong(i, toy)) { c.classList.add('bad'); c.title = p.why; }
      row.append(c);
    });
    tab.append(row);
  });
  const bad = PILES.filter((p, i) => wrong(i, own[i][0])).map(p => `“${p.name}”: ${p.why}`);
  if (bad.length) tab.append(div('rc-warn', '⚠ ' + bad.join('<br>⚠ ')));
  tab.append(div('hint', 'The same for every team. One blue crate is enough to turn the whole pile blue. '
    + 'The red “1 crate” and “2 stacked” are also what each team starts with.'));
}

export function initRecipes() {
  store.onChange(what => { if (store.ed && what !== 'log') render(); });
}
