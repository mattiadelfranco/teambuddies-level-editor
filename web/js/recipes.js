// What crates build (the Crates section): what each pile of crates on a pad turns into (docs/FORMATS.md, "Crate recipes"). They belong to the map
// (tbmap.json's "crates") and are the map's default toys: the host can pick others before a battle.
import { cfg } from './api.js';
import { store } from './store.js';
import { title, mapName, leftOut, vehiclePlaces } from './statics.js';
import { room } from './limits.js';
import { setPadSize } from './teams.js';
import { notInMap, putInMap } from './workshop.js';
import { GROUPS, pickToy, pickWindow, toyCard, toyGroup, toyName, toyPicture } from './itempicker.js';

// the six piles the game knows, in the recipes' order: crates across, up and deep. needs: what the red pile must give,
// because every team starts with it and the game doesn't check
export const PILES = [
  { size: [1, 1, 1], name: '1 crate', needs: 'weapon', why: 'Weapons only: it is also the one the teams\' buddies start with.' },
  { size: [2, 1, 1], name: '2 side by side' },
  { size: [1, 2, 1], name: '2 stacked', needs: 'buddy', why: 'Buddies only: every team also starts with this one.' },
  { size: [2, 1, 2], name: '4 flat' },
  { size: [2, 2, 1], name: '4 as a wall', needs: 'buddy', why: 'Buddies only: in some battles the teams also start with this one.' },
  { size: [2, 2, 2], name: '8, a full cube' },
  // and the six only a pad of 3 x 3 crates has room for (the port's docs/TBMAP_FORMAT.md, "pad_size")
  { size: [3, 1, 1], name: '3 side by side' },
  { size: [3, 2, 1], name: '6 as a wall' },
  { size: [3, 1, 2], name: '6 flat' },
  { size: [3, 2, 2], name: '12, two layers' },
  { size: [3, 1, 3], name: '9 flat' },
  { size: [3, 2, 3], name: '18, two layers' },
];
const SMALL = 6;               // the first ones, on any pad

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
  const n = vehiclePlaces(pairs.slice(0, SMALL));
  return n > room().kinds ? `⚠ Too many vehicles${room().starts ? '' : ': the battle would not start'}. A map has room for ${room().kinds}, counting `
    + `each pile that builds a vehicle or a turret and each kind already on the map; here they would be ${n}.${room().starts ? ' Some of those on the map would become another vehicle.' : ''}` : '';
}

// a toy of the larger pads' piles the game leaves out (statics.js leftOut)
const roomFor = () => `a battle has room for ${room().kinds} vehicles and turrets, ${room().buddies} buddies and ${room().weapons} weapons`;
const noRoomText = () => `This toy is one too many: ${roomFor()}. The pile builds what 8 crates build.`;
const noRoom = (pairs, i, j) => (i >= SMALL && leftOut(pairs).includes(i + '-' + j) ? '⚠ ' + noRoomText() : '');

// ---- the size of the pads, one choice for every team: it says which piles there are ----
const fromWorld = {};          // per map: the recipes it was given for its larger pads, having none of its own before
function chooseSize(size) {
  const ed = store.ed, own = ed.crates;
  if (size === ed.padSize) return;
  store.apply(() => {
    if (size === 3) {
      const small = own || last[store.entry] || store.cat.toySets[0].pairs;
      const { bigger } = store.cat.toySets.find(t => same(t.pairs, small)) || store.cat.toySets[0];
      ed.crates = [...small, ...(ed.bigCrates || bigger.slice(0, 6))].map(p => p.slice());
      if (!ed.bigCrates && leftOut().length) ed.crates[11] = bigger[6].slice();   // no room for one more vehicle
      fromWorld[store.entry] = own ? null : JSON.stringify(small);
      ed.bigCrates = null;
    } else {
      const small = own.slice(0, SMALL);
      ed.bigCrates = own.slice(SMALL);
      ed.crates = JSON.stringify(small) === fromWorld[store.entry] ? null : small;
    }
    ed.cratesTouched = true;
    setPadSize(size);
  });
  store.say(size === 3 ? 'Every team now has a 3 × 3 pad, with six bigger piles.' : 'Every team now has a 2 × 2 pad. The toys of the bigger piles are kept for when you go back.', 'undo');
}

// a pad from above, with its squares and the arrows around them
export function drawPad(n) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), S = 11, half = n * S / 2;
  c.width = c.height = 128;
  c.className = 'rc-pad';
  x.scale(2, 2);
  x.translate(32, 32);
  x.fillStyle = '#0a57b8';
  x.fillRect(-half - 10, -half - 10, 2 * half + 20, 2 * half + 20);
  for (let k = 0; k < n * n; k++) {
    x.fillStyle = '#7cc0ff';
    x.fillRect(k % n * S - half + 0.75, (k / n | 0) * S - half + 0.75, S - 1.5, S - 1.5);
  }
  x.fillStyle = '#fff';
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < n; k++) {
      const m = (k + 0.5) * S - half;
      x.beginPath(); x.moveTo(m - 3, -half - 7); x.lineTo(m + 3, -half - 7); x.lineTo(m, -half - 2); x.fill();
    }
    x.rotate(Math.PI / 2);
  }
  return c;
}

const onGoal = () => !!store.lvl.padArt && store.lvl.padArt.goal;   // a football pitch
function sizeChoice() {
  const box = div('rc-size'), now = store.ed.padSize;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Pads, for every team');
  for (const [n, text] of [[2, '6 piles, up to 8 crates'], [3, '12 piles, up to 18 crates']]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = n === now ? 'on' : '';
    b.dataset.size = n;
    b.setAttribute('aria-pressed', String(n === now));
    b.disabled = n === 3 && now !== 3 && onGoal();
    b.append(drawPad(n), Object.assign(document.createElement('b'), { textContent: `${n} × ${n}` }), Object.assign(document.createElement('small'), { textContent: text }));
    b.onclick = () => { chooseSize(n); const again = document.querySelector(`#tab-recipes [data-size="${n}"]`); if (again) again.focus(); };
    box.append(b);
  }
  return box;
}

async function choose(i, j) {
  const p = PILES[i], entry = store.entry, mine = await notInMap().catch(() => []);      // without them the game's are still there
  let toys = await pickToy({
    title: `What does “${p.name}” build?`,
    sub: j ? 'with at least one blue crate' : 'all red crates',
    picture: drawPile(p.size, !!j),
    current: store.ed.crates[i][j],
    only: j ? undefined : p.needs, why: p.why,
    pair: !j, mine,
    note: id => tooMany(withToys(i, j, [id])) || noRoom(withToys(i, j, [id]), i, j),
  });
  if (toys && toys[0].id && store.entry === entry) {
    const toy = await putInMap(toys[0].id);
    toys = toy === null ? null : [toy];
  }
  if (toys && store.entry === entry) {
    const pairs = withToys(i, j, toys);
    if (!same(pairs, store.ed.crates)) change(pairs);
  }
  const card = document.querySelector(`#tab-recipes [data-slot="${i}-${j}"]`);
  if (card) card.focus();
}

// ---- where to start from: a whole set of toys, for the piles of any pad or for those only the larger one has ----
// a set's piles on the larger ones, the fewest crates first as there (9 come before 12)
const BIGGER = [0, 1, 2, 4, 3, 5];
const pairsNow = big => (big ? store.ed.crates.slice(SMALL) : store.ed.crates.slice(0, SMALL));
const withKit = (big, pairs) => (big ? [...pairsNow(false), ...pairs] : [...pairs, ...pairsNow(true)]).map(p => p.slice());

// [heading, [[name, pairs]]]: BATTLE SELECT's sets, then the story missions' ones
function kits(big) {
  const levels = new Map((store.cat.levels || []).map(l => [+l.entry - 512, l.name]));
  const all = [['BATTLE SELECT\'s toys', store.cat.toySets.map(t => [title(t.name), t.pairs])],
    ['Story missions', Object.entries(store.cat.recipes).filter(([m]) => levels.has(+m)).map(([m, r]) => [mapName(+m), r.pairs])]];
  // two of the story's have a toy the picker doesn't offer: never finished, or a mission's boss
  for (const g of all) g[1] = g[1].filter(([, pairs]) => pairs.every(p => p.every(toyGroup)));
  if (!big) return all;
  const { bigger } = store.cat.toySets.find(t => same(t.pairs, pairsNow(false))) || store.cat.toySets[0];
  const mix = bigger.slice(0, SMALL);
  if (leftOut(withKit(true, mix)).length) mix[5] = bigger[6];         // no room for one more vehicle
  return [['Toys the smaller piles don\'t build', [['No repeats', mix]]], ...all.map(([h, list]) => [h, list.map(([n, p]) => [n, BIGGER.map(k => p[k])])])];
}

const kitNow = (big, groups = kits(big)) => groups.flatMap(([, list]) => list).find(([, p]) => same(p, pairsNow(big)));

// the pictures of a set's toys, those of all red crates
function strip(pairs) {
  const s = div('kit-toys');
  for (const [toy] of pairs) { const p = toyPicture(toy); p.title = toyName(toy); s.append(p); }
  return s;
}

function kitWarning(big, pairs) {
  const all = withKit(big, pairs), out = leftOut(all).length, had = leftOut().length;
  return tooMany(all) || (out > had || (big && out) ? `⚠ ${out === 1 ? 'One toy' : out + ' toys'} of the bigger piles would not come out: ${roomFor()}.` : '');
}

// the window of the sets: each with its toys' pictures, and on the right what every pile of the one picked builds
async function chooseKit(big) {
  const entry = store.entry, groups = kits(big);
  const search = Object.assign(document.createElement('input'), { type: 'text', placeholder: 'Search a set or a toy…' });
  search.setAttribute('aria-label', 'Search a set or a toy');
  const { grid, side, close, open } = pickWindow({ title: big ? 'Toys for the 3 × 3 piles' : 'Toys to start from',
    sub: `Fills ${big ? 'the six bigger piles' : 'the six piles'} at once. You can still change them one by one.`, extra: search });
  let picked = kitNow(big, groups);

  function preview() {
    side.replaceChildren();
    if (!picked) { side.append(div('hint', 'Now: your own mix. Pick a set to see what each pile would build.')); return; }
    const pairs = picked[1], why = kitWarning(big, pairs), go = div('pk-go'), use = document.createElement('button');
    const name = document.createElement('h3');
    name.textContent = picked[0];
    side.append(name);
    pairs.forEach((pair, i) => {
      const p = PILES[i + (big ? SMALL : 0)], row = div('kit-row'), pile = drawPile(p.size, false);
      pile.title = p.name;
      row.append(pile);
      pair.forEach((toy, j) => {
        const c = div('kit-toy' + (j ? ' blue' : ''));
        c.append(toyPicture(toy), Object.assign(document.createElement('small'), { textContent: toyName(toy) }));
        row.append(c);
      });
      side.append(row);
    });
    if (why) side.append(div('rc-warn', why));
    use.type = 'button';
    use.className = 'pill main';
    use.textContent = 'Use this set';
    use.onclick = () => close(pairs);
    go.append(use);
    side.append(go);
  }

  const mark = () => grid.querySelectorAll('.kit').forEach(b => {
    const on = !!picked && b.kit === picked[1];
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  function list() {
    const q = search.value.trim().toLowerCase();
    grid.replaceChildren();
    for (const [label, sets] of groups) {
      const some = sets.filter(([n, pairs]) => n.toLowerCase().includes(q) || pairs.some(p => p.some(t => toyName(t).toLowerCase().includes(q))));
      if (!some.length) continue;
      const box = div('kit-grid');
      for (const set of some) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'kit';
        b.kit = set[1];
        b.append(Object.assign(document.createElement('b'), { textContent: set[0] }), strip(set[1]));
        b.onclick = () => { picked = set; mark(); preview(); };
        b.ondblclick = () => close(set[1]);
        box.append(b);
      }
      grid.append(Object.assign(document.createElement('h4'), { textContent: label }), box);
    }
    if (!grid.firstChild) grid.append(Object.assign(div('hint'), { textContent: `Nothing called “${search.value.trim()}” here.` }));
    mark();
  }
  search.oninput = list;
  list();
  preview();
  const pairs = await open();
  if (pairs && store.entry === entry && !same(pairs, pairsNow(big))) change(withKit(big, pairs));
  const again = document.querySelector(`#tab-recipes [data-kit="${big ? 'big' : 'small'}"]`);
  if (again) again.focus();
}

function startFrom(big) {
  const row = div('rc-from', '<span>Start from</span>'), b = document.createElement('button'), now = kitNow(big);
  b.type = 'button';
  b.dataset.kit = big ? 'big' : 'small';
  b.append(Object.assign(document.createElement('b'), { textContent: now ? now[0] : 'Your own mix' }), Object.assign(document.createElement('span'), { textContent: 'See the sets ›' }));
  b.setAttribute('aria-label', `Start from: ${now ? now[0] : 'your own mix'}. See the sets with their pictures`);
  b.onclick = () => chooseKit(big);
  row.append(b);
  return row;
}

const div = (cls, html) => { const e = document.createElement('div'); e.className = cls; if (html) e.innerHTML = html; return e; };

export const mapToys = () => store.ed.crates || last[store.entry] || store.cat.toySets[0].pairs;      // what its crates build, or would to begin with
let shown = null, last = {};   // what is on screen; each map's own recipes, kept while the host's choice is on
export function render() {
  const own = store.ed.crates, tab = $('tab-recipes'), big = store.ed.padSize === 3, out = big ? leftOut() : [];
  const now = JSON.stringify([store.entry, big, own, own && tooMany(own), out]);
  if (now === shown) return;
  shown = now;
  tab.replaceChildren(div('rc-label', 'Pads, for every team'), sizeChoice());
  if (big) tab.append(div('hint', `3 × 3 pads work in the PC game with the European disc${cfg.port ? '' : ', not in an ISO'}.`));
  else if (onGoal()) tab.append(div('hint', 'No 3 × 3 here: on a football pitch the pad is the goal, and a larger one would run over its posts.'));
  if (big && store.lvl.padArt && !store.lvl.padArt.room) tab.append(div('rc-warn', '⚠ The textures of this map have no room left for the picture of a 3 × 3 pad: the pads would work, but nobody would see them in the game.'));
  tab.append(div('rc-label', 'Toys'));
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
  if (!big) tab.append(seg);           // no world of the game has toys for the bigger piles: they are the map's
  if (!own) {
    tab.append(div('hint', 'By default, a battle here gives the toys of the world this map was made from. '
      + 'Choose “This map\'s toys” to decide them yourself, pile by pile. The host can still pick other toys before a battle.'
      + (cfg.port ? '' : ' (In an ISO\'s story mission, the mission\'s recipes stay as they are on the disc.)')));
    return;
  }
  tab.append(div('hint', `By default, a battle here gives these toys. The host can still pick other toys before a battle${big ? ', for the piles of up to 8 crates' : ''}.`));
  tab.append(startFrom(false));
  const warn = tooMany(own);
  if (warn) tab.append(div('rc-warn', warn));
  tab.append(div('rc-row rc-head', '<span>Pile on the pad</span><span class="rc-red">All red crates</span><span class="rc-blue">At least one blue</span>'));
  PILES.slice(0, own.length).forEach((p, i) => {
    if (i === SMALL) tab.append(div('rc-row rc-head rc-more', '<span>Only on a 3 × 3 pad</span>'), startFrom(true));
    const row = div('rc-row'), pile = div('rc-pile');
    pile.append(drawPile(p.size, false), p.name);
    if (p.needs) pile.append(Object.assign(document.createElement('small'), { textContent: `red: ${GROUPS[p.needs].toLowerCase()} only`, title: p.why }));
    row.append(pile);
    own[i].forEach((toy, j) => {
      const c = toyCard(toy, () => choose(i, j));
      c.dataset.slot = i + '-' + j;
      c.setAttribute('aria-label', `${p.name}, ${j ? 'at least one blue' : 'all red'}: ${toyName(toy)}. Change it`);
      if (!j && wrong(i, toy)) { c.classList.add('bad'); c.title = p.why; }
      if (out.includes(i + '-' + j)) { c.classList.add('bad'); c.title = noRoomText(); }
      row.append(c);
    });
    tab.append(row);
  });
  if (out.length) tab.append(div('rc-warn', `⚠ ${out.length === 1 ? 'The toy' : 'The toys'} outlined in red will not come out. ${roomFor().replace('a', 'A')}; past that, the bigger piles build what 8 crates build.`));
  const bad = PILES.slice(0, SMALL).filter((p, i) => wrong(i, own[i][0])).map(p => `“${p.name}”: ${p.why}`);
  if (bad.length) tab.append(div('rc-warn', '⚠ ' + bad.join('<br>⚠ ')));
  tab.append(div('hint', 'The same for every team. One blue crate is enough to turn the whole pile blue. '
    + 'The red “1 crate” and “2 stacked” are also what each team starts with.'));
}

export function initRecipes() {
  store.onChange(what => { if (store.ed && what !== 'log') render(); });
}
