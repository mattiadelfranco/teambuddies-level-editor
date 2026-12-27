// The Weapon workshop, beside the map editor: weapons the player makes, each started from one of the game's, which stays as it is.
// In the middle the weapon in a Buddy's hands, in HD (weaponview.js); at the right what can be changed of it. A weapon is kept on
// its own (tools/tb_workshop.py says how); a map or a .tbweapons file gets it as a weapon set.
import { api, cfg } from './api.js';
import { store } from './store.js';
import { title } from './statics.js';
import { TEAMS, WeaponView, colorsOf, handOf, weaponPicture } from './weaponview.js';
import { Builder, bake, brought } from './builder.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (label, cls, onclick) => Object.assign(el('button', cls, label), { type: 'button', onclick });
const copy = o => JSON.parse(JSON.stringify(o));
const icon = d => { const b = el('span', 'ws-ic'); b.innerHTML = `<svg class="ic" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return b.firstChild; };
const FIRE = 'M7 5l12 7-12 7z', TURN = 'M4 12a8 8 0 1 0 2.5-5.8M4 5v4h4', BACK = 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3';

let game = null, can = null;      // the game's own values (tb_weapons.game); {places, bases} (tb_workshop.places)
let mine = [];                    // the weapons made here: {saved: as on the disk or null, now, past: what Undo brings back}
let cur = null, tab = 'look', view = null, open = false, asked = 0;

export const on = () => open;
const dirty = m => JSON.stringify(m.saved) !== JSON.stringify(m.now);
export const unsaved = () => mine.some(dirty);

// ---- the weapon being made ----
const toyOf = n => game.weapons[n].toys[0];
const gameName = n => title(game.toys[toyOf(n)].name_en);
const base = () => game.weapons[cur.now.base];
const folder = (w = cur.now) => w.weapon.model_folder ?? game.weapons[w.base].model_folder;
const lookOf = w => ({ folder: folder(w), row: w.base, ...(w.looks[folder(w)] || {}) });
const value = (part, f) => cur.now[part][f] ?? own(part, f);
const own = (part, f) => (part === 'weapon' ? base() : game.shots[base().shot])[f];
let step = '';
function change(fn, what = '') {      // what: a drag or a run of typing is one step of Undo
  const was = JSON.stringify(cur.now);
  fn(cur.now);
  if (JSON.stringify(cur.now) === was) return;
  if (!what || what !== step) cur.past.push(was);
  step = what;
  if (cur.past.length > 100) cur.past.shift();
  rest();
  top(); list();
  facePic();
}
// the game's drawings of the models built here, made anew a moment after a change; saving waits for them
let baking = Promise.resolve(), restless = 0;
function rest(at = 500) { clearTimeout(restless); const m = cur; restless = setTimeout(() => settle(m).catch(e => store.say('⚠ ' + e.message)), at); }
function settle(m) {
  clearTimeout(restless);
  const p = baking.catch(() => {}).then(async () => { if (await bake(m.now) && m === cur) { list(); facePic(); } });
  baking = p;
  return p;
}
function facePic() { const at = document.querySelector('.ws-now.model .ws-pic'); if (at) at.replaceWith(pic({ look: lookOf(cur.now) })); }
function put(part, f, v, what) {
  change(w => { if (v === undefined || v === own(part, f)) delete w[part][f]; else w[part][f] = v; }, what);
}
function undo() {
  if (!cur || !cur.past.length) return;
  cur.now = JSON.parse(cur.past.pop());
  step = '';
  rest(0);
  if (builder) { builder.at = Math.min(builder.at, Math.max(0, builder.pieces.length - 1)); top(); list(); builder.show(true); } else render();
}
const inMap = m => { const s = m.saved, t = s && s.place !== null && (store.ed.weapons.toys || {})[s.place]; return !!t && t.name_en === s.name; };

function fresh(n) {
  const name = `My ${gameName(n)}`.slice(0, 24), had = new Set(mine.map(m => m.now.name));
  let k = name, i = 2;
  while (had.has(k)) k = `${name} ${i++}`;
  return { format: 1, id: '', name: k, base: n, place: null, icon: null, weapon: {}, shot: {}, looks: {} };
}
async function make() {
  const n = await choose({ name: 'New weapon', sub: 'Pick the weapon of the game to start from. It stays as it is: you change a copy.', things: can.bases.map(b => ({ id: b, name: gameName(b), look: { folder: game.weapons[b].model_folder, row: b }, text: facts(b) })) });
  if (n === null) return;
  cur = { saved: null, now: fresh(n), past: [] };
  mine.unshift(cur);
  tab = 'look';
  render();
  const name = $('ws-name');
  name.focus(); name.select();
}
const facts = n => { const w = game.weapons[n], s = game.shots[w.shot]; return `${s.damage * w.shots_per_trigger} damage`; };

async function save() {
  if (!cur) return;
  const m = cur, was = m.saved && inMap(m) ? m.saved.place : null;
  try {
    await settle(m);
    const { weapon } = await api.workshopDo('save', { weapon: m.now });
    m.now = weapon; m.saved = copy(weapon); step = '';
    let also = '';
    if (was !== null) also = await intoMap(m, was) ? ' The map has it too, as it is now: save the map to keep it.' : '';
    store.say(`Saved ${weapon.name}.${also}`);
  } catch (e) { store.say('⚠ ' + e.message); }
  render();
}
async function intoMap(m, without = null) {
  try {
    const { numbers } = await api.workshopDo('map', { numbers: store.ed.weapons, weapon: m && m.saved.place !== null ? m.saved : null, without });
    store.apply(s => { s.ed.weapons = numbers; s.ed.weaponsTouched = true; });
    return true;
  } catch (e) { store.say('⚠ ' + e.message); return false; }
}
async function exportIt() {
  if (dirty(cur)) await save();
  if (dirty(cur)) return;
  if (cur.now.place === null) { tab = 'name'; render(); store.say('⚠ Choose first which crates build it: that is how it gets into a battle.'); return; }
  try {
    const r = await api.workshopDo('file', { name: cur.now.name, weapons: [cur.now] });
    const a = Object.assign(el('a'), { href: URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), c => c.charCodeAt(0))], { type: 'application/zip' })), download: r.file });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    store.say(`${r.file} is in your downloads.`);
  } catch (e) { store.say('⚠ ' + e.message); }
}
async function remove() {
  const m = cur, there = inMap(m), d = el('dialog', 'help ws-ask');
  d.append(el('h2', '', `Delete ${m.now.name}?`), el('p', 'lead', `This can’t be undone.${there ? ' This map loses it too: its crates build the game’s weapon again.' : ''}`));
  const foot = el('div', 'ws-row');
  foot.append(button('Keep it', 'pill', () => d.close()), button('Delete weapon', 'pill danger', async () => {
    d.close();
    try {
      if (there) await intoMap(null, m.saved.place);
      if (m.saved) await api.workshopDo('delete', { id: m.saved.id });
      mine = mine.filter(x => x !== m);
      cur = mine[0] || null;
      store.say(`Deleted ${m.now.name}.`);
    } catch (e) { store.say('⚠ ' + e.message); }
    render();
  }));
  d.append(foot);
  show(d);
}
function show(d) {
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove(), { once: true });
  document.body.append(d);
  d.showModal();
}

// a window of pictures to choose one from; things: [{id, name, text, look or toy, on, note}]; null: closed without choosing
function choose({ name, sub, things }) {
  return new Promise(done => {
    const d = el('dialog', 'ws-pick'), head = el('header'), search = Object.assign(el('input'), { type: 'search', placeholder: 'Search by name…' }), grid = el('div', 'ws-grid'), none = el('p', 'hint', 'No weapon has that name.');
    let answer = null;
    d.setAttribute('aria-label', name);
    search.setAttribute('aria-label', 'Search by name');
    const text = el('div', 'grow');
    text.append(el('h2', '', name), el('p', 'hint', sub));
    head.append(text, search, Object.assign(button('✕', 'round', () => d.close()), { title: 'Close (Esc)', ariaLabel: 'Close' }));
    for (const t of things) {
      const b = button('', 'ws-card' + (t.on ? ' on' : ''), () => { answer = t.id; d.close(); });
      b.append(pic(t), el('b', '', t.name));
      if (t.text) b.append(el('small', '', t.text));
      b.dataset.name = t.name.toLowerCase();
      grid.append(b);
    }
    none.hidden = true;
    search.oninput = () => { const q = search.value.trim().toLowerCase(); let n = 0; for (const b of grid.children) n += !(b.hidden = !b.dataset.name.includes(q)); none.hidden = n > 0; };
    d.append(head, grid, none);
    d.addEventListener('close', () => done(answer), { once: true });
    show(d);
    search.focus();
  });
}
function pic(t) {      // a weapon as the workshop draws it, or a toy's picture on the crates
  const box = el('span', 'ws-pic'), im = Object.assign(new Image(), { alt: '' });
  if (t.toy !== undefined) api.toyIcons().then(all => { if (all[t.toy]) { im.className = 'px'; im.src = all[t.toy]; box.append(im); } }).catch(() => {});
  else weaponPicture(t.look).then(u => { if (u) { im.src = u; box.append(im); } });
  return box;
}

// ---- the page ----
function box(name, hint, ...rows) {
  const b = el('section', 'box');
  if (name) b.append(el('h3', '', name));
  if (hint) b.append(el('p', 'hint', hint));
  b.append(...rows);
  return b;
}
function list() {
  const at = $('ws-list');
  at.replaceChildren(...mine.map(m => {
    const w = m.now, b = button('', 'ws-item' + (m === cur ? ' on' : ''), () => { cur = m; step = ''; leave(); render(); }), t = el('span');
    t.append(el('b', '', w.name || 'No name yet'), el('small', '', `from ${gameName(w.base)}`), el('small', dirty(m) ? 'warn' : '', dirty(m) ? 'Not saved yet' : inMap(m) ? 'In this map' : w.place === null ? 'Not in the crates yet' : `In place of the ${title(game.toys[w.place].name_en)}`));
    if (m === cur) b.setAttribute('aria-current', 'true');
    b.append(pic({ look: lookOf(w) }), t);
    return b;
  }));
}
function top() {
  $('ws-save').disabled = !cur || !dirty(cur);
  $('ws-undo').disabled = !cur || !cur.past.length;
  $('ws-export').disabled = !cur;
}
const TABS = [['look', 'Look'], ['does', 'What it does'], ['sound', 'Sound & effects'], ['name', 'Name & crates']];
function render() {
  const side = $('ws-side'), stage = $('ws-stage');
  top(); list();
  stage.classList.toggle('empty', !cur);
  $('ws-empty').hidden = !!cur;
  $('ws-start').hidden = mine.length > 1;
  side.hidden = !cur;
  if (!cur) { draw(); return; }
  if (builder) return;
  if (document.activeElement !== $('ws-name')) $('ws-name').value = cur.now.name;
  $('ws-from').textContent = `started from ${gameName(cur.now.base)}`;
  const at = $('ws-form') ? $('ws-form').scrollTop : 0, was = side.dataset.of, now = `${tab}/${mine.indexOf(cur)}`;
  const tabs = el('div', 'ws-tabs'), form = Object.assign(el('div'), { id: 'ws-form' });
  tabs.setAttribute('role', 'tablist');
  for (const [id, name] of TABS) {
    const b = button(name, '', () => { tab = id; render(); });
    b.id = 'ws-tab-' + id;
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(tab === id)); b.setAttribute('aria-controls', 'ws-form');
    tabs.append(b);
  }
  tabs.onkeydown = e => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by) { tab = TABS[(TABS.findIndex(t => t[0] === tab) + by + TABS.length) % TABS.length][0]; render(); $('ws-tab-' + tab).focus(); }
  };
  form.setAttribute('role', 'tabpanel');
  form.append(...{ look: lookTab, does: doesTab, sound: soundTab, name: nameTab }[tab]());
  side.replaceChildren(tabs, form);
  side.dataset.of = now;
  if (was === now) form.scrollTop = at;
  draw();
}
let hot = null, shown = 0;
function draw() {
  if (!view) return;
  const n = ++shown;
  view.show(cur ? lookOf(cur.now) : null, hot).then(() => { if (n === shown) $('ws-fire').disabled = !cur || !view.frames.length; }).catch(e => store.say('⚠ The weapon can’t be shown: ' + e.message));
}

// ---- the model builder, in the place of the tabs ----
let builder = null;
function leave() { if (builder) { builder.close(); builder = null; } }
function buildIt(key, title, first = null, hash = null) {
  leave(); step = '';
  builder = new Builder({
    w: () => cur.now, change, key, view, stage: $('ws-stage'), say: t => store.say(t), title, rest: () => { step = ''; rest(0); },
    done: () => { leave(); step = ''; rest(0); render(); },
    pickWeapon: async () => { const f = await choose({ name: 'Take a part from', sub: 'It becomes one more piece of your model.', things: models() }); return f === null ? null : { key: String(f), name: models().find(m => m.id === f).name }; },
    fileModel: async mesh => { const s = await files(mesh); return s && { data: (await laid(s)).model, name: s.name }; },
    colors: (b, p) => pieceColors(b, p),
  }, hash, first);
  $('ws-side').replaceChildren(builder.panel);
}
function pieceColors(b, p) {      // the colours of a drawing that is a piece
  const at = el('div', 'ws-colors');
  const src = p.of ? sourceKey(p.of.key) : sourceKey(b.host.key), mesh = p.of ? p.of.hash : b.hash;
  colorsOf({ ...src, only: mesh }, p.data ? { [mesh]: b.look.data[p.data] } : {}).then(all => { if (all) at.append(...colorRows(all, c => (b.piece && b.piece.colors || {})[c] || c, (c, to, what) => b.set(q => { q.colors = { ...q.colors }; if (to === c) delete q.colors[c]; else q.colors[c] = to; }, what), null)); }).catch(() => {});
  return at;
}
const sourceKey = k => (k[0] === 's' ? { shot: +k.slice(1) } : { folder: +k });

// ---- Look ----
const lookNow = w => (w.looks[folder(w)] = w.looks[folder(w)] || {});
function tidyLook(w) {
  const l = w.looks[folder(w)];
  for (const k of ['colors', 'models', 'from']) if (l && l[k] && !Object.keys(l[k]).length) delete l[k];
  if (l && !Object.keys(l).length) delete w.looks[folder(w)];
}
function models() {      // the folders of weapon files a weapon can look like: [{id, name, text, look}]
  const by = new Map();
  for (const b of can.bases) if (!by.has(game.weapons[b].model_folder)) by.set(game.weapons[b].model_folder, { name: gameName(b), row: b });
  for (const [f, name] of Object.entries(game.folders)) if (!by.has(+f)) by.set(+f, { name, row: cur.now.base, text: 'Cut from the game' });
  return [...by].map(([id, m]) => ({ id, name: m.name, text: m.text, look: { folder: id, row: m.row }, on: id === folder() }));
}
function lookTab() {
  const all = models(), now = all.find(m => m.id === folder()), row = el('div', 'ws-now model');
  const many = Object.values((cur.now.looks[folder()] || {}).pieces || {}).flat().length;
  const t = el('div', 'grow');
  t.append(el('b', '', many ? 'Your own model' : now ? now.name : 'Model ' + folder()), el('small', '', many ? `${many} ${many === 1 ? 'piece' : 'pieces'}, held like the ${now.name}` : 'A model of the game'));
  row.append(pic({ look: lookOf(cur.now) }), t);
  const f = folder(), l = cur.now.looks[f] || {}, built = !!l.pieces, act = el('div', 'ws-ways'), way = (name, help, go, main) => { const b = button('', main ? 'main' : '', go); b.append(el('b', '', name), el('small', '', help)); return b; };
  const ways = [
    way(built ? 'Go on building it' : 'Build and change it', 'Add cubes, balls, tubes… move, bend and colour them.', () => buildIt(String(f), 'Build the model'), true),
    way('Put my picture on it', 'A photo, a logo or a pattern of yours.', () => buildIt(String(f), 'Build the model', b => b.picture())),
    way('Bring a 3D file', 'An .obj, with its .mtl or its .png texture.', bring),
    way('Take another weapon’s model', 'The Buddy holds it as that weapon.', async () => {
      const n = await choose({ name: 'Model', sub: 'How it looks, and how the Buddy holds it. What it does stays the same.', things: models() });
      if (n !== null) { put('weapon', 'model_folder', n); render(); }
    })];
  act.append(...ways);
  handOf(f).then(h => { if (!h) for (const b of ways.slice(0, 3)) { b.disabled = true; b.title = 'This model has no HD drawing yet. Take another weapon’s model first.'; } }).catch(() => {});
  const colors = box('Colours', 'Point at a colour to see where it is. Click it to change it.', el('p', 'hint', 'Reading the colours…')), back = el('div', 'ws-row');
  colors.classList.add('ws-colors');
  if (!built) fillColors(colors);
  if (built || l.models) back.append(button('Start again from the game’s model', 'pill', () => { change(w => { const x = w.looks[f]; for (const k of ['pieces', 'pics', 'data', 'models', 'from', 'colors']) delete x[k]; tidyLook(w); }); render(); }));
  return [box('Model', '', row, act, back), ...(built ? [] : [colors]), glance()];
}
// ---- a 3D file of the player's ----
const bytes = async f => { const u = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
function files(mesh) {      // {mesh, name, obj, mtl, png} of the files the player chooses, or null
  return new Promise(done => {
    const pick = Object.assign(el('input'), { type: 'file', multiple: true, accept: '.obj,.mtl,.png' });
    pick.oncancel = () => done(null);
    pick.onchange = async () => {
      const by = Object.fromEntries([...pick.files].map(x => [x.name.toLowerCase().split('.').pop(), x])), no = t => { store.say('⚠ ' + t); done(null); };
      if (!by.obj) return no('Choose the .obj file of the model. Its .mtl (colours) and its .png (texture) can come with it.');
      if (Object.values(by).some(x => x.size > 8 << 20)) return no('A file is larger than 8 MB. A weapon needs a much simpler model.');
      const src = { mesh, name: by.obj.name, axes: null, scale: 1, ink: true };
      for (const k of ['obj', 'mtl', 'png']) src[k] = by[k] ? await bytes(by[k]) : '';
      done(src);
    };
    pick.click();
  });
}
async function laid(src) {
  $('ws-busy').hidden = false;
  try { return await api.workshopDo('model', src); } finally { $('ws-busy').hidden = true; }
}
async function bring() {
  const m = cur, f = String(folder());
  try {
    const src = await files(await handOf(+f));
    if (!src) return;
    const r = await laid(src), l = copy(m.now.looks[f] || {});
    delete l.colors; delete l.from;
    await brought(l, f, src.mesh, r.model, src.name);
    if (m !== cur) return;
    change(w => { w.looks[f] = l; });
    buildIt(f, 'Build the model');
    store.say(src.png || src.mtl ? 'Your model is in. Turn and size it until it sits well in the hand.' : 'Your model is in, in grey. Give it a colour or a picture here, or bring it again with its .mtl or .png.');
  } catch (e) { store.say('⚠ ' + e.message); }
}

async function fillColors(at) {
  const m = cur, f = folder(), n = ++asked;
  let all;
  try { all = await colorsOf(f, (m.now.looks[f] || {}).models); } catch (e) { all = null; }
  if (n !== asked || m !== cur) return;
  at.querySelectorAll(':scope > :not(h3)').forEach(x => x.remove());
  if (!all) { at.append(el('p', 'hint', 'This model has no HD drawing yet, so it keeps the game’s own colours. Choose another model to colour it.')); return; }
  at.append(el('p', 'hint', 'Point at a colour to see where it is. Click it to change it.'));
  at.append(...colorRows(all, c => ((m.now.looks[f] || {}).colors || {})[c] || c, (c, to, what) => { change(w => { const l = lookNow(w); l.colors = l.colors || {}; if (to === c) delete l.colors[c]; else l.colors[c] = to; tidyLook(w); }, what); draw(); }, c => { if (hot !== c) { hot = c; draw(); } }));
  at.append(el('p', 'hint', 'What is in the team’s colour stays the team’s, so players can tell who holds it.'));
}

// all: [{color, share}] of a drawing; now(c): what it is now; put(c, to, what); light(c): shows where it is
function colorRows(all, now, put, light) {
  const rows = all.map(({ color, share }) => {
    const row = el('div', 'ws-color'), id = 'ws-c-' + color;
    const pickIt = Object.assign(el('input'), { type: 'color', id, value: '#' + now(color).toLowerCase() }), code = Object.assign(el('input'), { type: 'text', value: '#' + now(color), maxLength: 7, spellcheck: false });
    const back = button('', 'round', () => set(color));
    back.append(icon(BACK)); back.title = 'Back to the first colour'; back.setAttribute('aria-label', back.title);
    const name = el('label', '', share < 0.01 ? 'A small detail' : `${Math.round(share * 100)}% of it`);
    name.htmlFor = id;
    code.setAttribute('aria-label', 'Its code');
    const was = el('span', 'ws-was');
    was.style.background = '#' + color; was.title = 'The first colour';
    const fill = () => { const c = now(color); pickIt.value = '#' + c.toLowerCase(); code.value = '#' + c; back.hidden = was.hidden = c === color; };
    const set = (c, what) => { put(color, c, what); fill(); };
    pickIt.oninput = () => { hot = null; set(pickIt.value.slice(1).toUpperCase(), 'color' + color); };
    pickIt.onchange = () => { step = ''; };
    code.onchange = () => { const c = code.value.trim().replace('#', '').toUpperCase(); if (/^[0-9A-F]{6}$/.test(c)) set(c); else { fill(); store.say('⚠ A colour’s code is six letters or digits, such as #1E6BDE.'); } };
    if (light) { row.onmouseenter = pickIt.onfocus = () => light(color); row.onmouseleave = pickIt.onblur = () => light(null); }
    row.append(pickIt, name, was, code, back);
    fill();
    return row;
  });
  if (rows.length <= 10) return rows;
  const more = el('details', 'ws-more');
  more.append(el('summary', '', `${rows.length - 10} more small colours`), ...rows.slice(10));
  return [...rows.slice(0, 10), more];
}

// ---- What it does ----
// [part, field, name, kind, help, the words at the two ends of its slider]; kinds: n a number, t a time, a an angle, b yes or no, or a list
const MAIN = [
  ['shot', 'damage', 'Damage', 'n', 'What one hit takes away.', 'Weak', 'Strong'],
  ['weapon', 'start_ammo', 'Ammo', 'n', 'What it comes with.', 'Little', 'A lot'],
  ['weapon', 'ammo_per_shot', 'Ammo a shot uses', 'n', '', 'Little', 'A lot'],
  ['weapon', 'ticks_between_shots', 'Wait between shots', 't', '', 'Fast', 'Slow'],
  ['shot', 'range', 'How far it reaches', 'n', '', 'Near', 'Far'],
  ['shot', 'blast_radius', 'Size of the blast', 'n', 'At the lowest it hurts only what it hits.', 'None', 'Huge'],
  ['shot', 'knockback', 'Push', 'n', 'How hard it throws back what it hits.', 'None', 'Hard'],
];
const MORE = [
  ['How it fires', [
    ['weapon', 'shots_per_trigger', 'Bullets in one shot', 'n', 'More than one, and it fires like a shotgun.'], ['weapon', 'spread', 'How much it scatters', 'a', ''],
    ['weapon', 'shots_per_burst', 'Shots in a burst', 'n', ''], ['weapon', 'pause_after_burst', 'Pause after a burst', 't', ''],
    ['weapon', 'recoil', 'Kick', 'n', 'How hard it pushes the Buddy who fires.'], ['weapon', 'fire_on_release', 'Fires when the button is let go', 'b', ''],
    ['weapon', 'thrown', 'Thrown in an arc', 'b', 'Like a grenade.'], ['weapon', 'launch_speed', 'Speed as it leaves', 'n', ''], ['weapon', 'launch_elevation', 'Angle, upwards', 'a', '']]],
  ['How the shot flies and hits', [
    ['shot', 'max_speed', 'Top speed', 'n', ''], ['shot', 'acceleration', 'Speeds up by', 'n', ''], ['shot', 'gravity', 'Falls by', 'n', ''], ['shot', 'bounce', 'Bounce', 'n', ''],
    ['shot', 'temperature', 'Heat', 'n', 'Above 0 it burns, below 0 it freezes.'], ['shot', 'fuse_ticks', 'Goes off after', 't', ''],
    ['shot', 'homing_turn', 'Follows its target: turns by', 'n', ''], ['shot', 'homing_speed', 'Follows its target: speed', 'n', ''], ['shot', 'seek_distance', 'Follows its target: sees as far as', 'n', '']]],
  ['Computer players', [
    ['weapon', 'ai_value', 'How much they want it', 'n', ''], ['weapon', 'ai_range', 'They use it from as far as', 'n', '']]],
];
const applies = ([part, f]) => !(/^(homing|seek)/.test(f) && own('shot', 'class') !== 4) && !(f === 'fuse_ticks' && own('shot', f) < 0) && own(part, f) !== null;
const TICK = 25, shownAs = { n: v => v, t: v => +(v / TICK).toFixed(2), a: v => +(v * 360 / 4096).toFixed(1) }, keptAs = { n: Math.round, t: v => Math.round(v * TICK), a: v => Math.round(v * 4096 / 360) };
const UNIT = { n: '', t: 's', a: '°' };
function ends(part, f) {      // the lowest and the highest a weapon of the game has, to say what is little and what is a lot
  const all = can.bases.map(b => (part === 'weapon' ? game.weapons[b] : game.shots[game.weapons[b].shot])[f]).filter(v => v !== null);
  return [Math.max(0, Math.min(...all)), Math.max(...all)];
}
function field([part, f, name, kind, help, few, many], after = () => {}) {
  const row = el('div', 'ws-field'), id = `ws-${part}-${f}`, [low, high] = game.fields[part + 's'][f], was = own(part, f), back = button('', 'round', () => set(was));
  back.append(icon(BACK)); back.title = `Back to the ${gameName(cur.now.base)}’s`; back.setAttribute('aria-label', `${name}: ${back.title}`);
  let slide = null, num = null;
  const note = el('small'), lab = Object.assign(el('label', '', name), { htmlFor: id });
  const [a, b] = ends(part, f), at = v => Math.round(1000 * Math.sqrt(Math.max(0, Math.min(1, (v - a) / Math.max(1, b - a)))));
  function fill() {
    const v = value(part, f), changed = v !== was;
    row.classList.toggle('changed', changed);
    back.hidden = !changed;
    if (num && document.activeElement !== num) num.value = shownAs[kind](v);
    if (slide && document.activeElement !== slide) slide.value = at(v);
    if (slide) slide.setAttribute('aria-valuetext', `${shownAs[kind](v)}${UNIT[kind]}`);
    note.textContent = [changed ? `${gameName(cur.now.base)}: ${kind === 'b' ? (was ? 'yes' : 'no') : shownAs[kind](was) + (UNIT[kind] && ' ' + UNIT[kind])}` : '', help].filter(Boolean).join(' · ');
    note.hidden = !note.textContent;
  }
  const set = (v, what) => { put(part, f, v, what); fill(); after(); refreshGlance(); };
  if (kind === 'b') {
    const t = el('label', 'tick'), c = Object.assign(el('input'), { type: 'checkbox', id, checked: !!value(part, f) });
    c.onchange = () => set(c.checked ? 1 : 0);
    back.onclick = () => { set(was); c.checked = !!was; };
    t.append(c, el('span', '', name));
    row.append(t, back, note);
    fill();
    return row;
  }
  num = Object.assign(el('input'), { type: 'number', id, step: kind === 'n' ? 1 : 'any' });
  num.onchange = () => {
    const v = keptAs[kind](+num.value);
    if (num.value === '' || !(v >= low && v <= high)) { num.value = shownAs[kind](value(part, f)); store.say(`⚠ ${name}: a number from ${shownAs[kind](low)} to ${shownAs[kind](high)}.`); return; }
    set(v); num.value = shownAs[kind](v);
  };
  const n = el('span', 'ws-num');
  n.append(num, el('span', '', UNIT[kind]));
  row.append(lab, n, back);
  if (few) {
    slide = Object.assign(el('input'), { type: 'range', min: 0, max: 1000, step: 1 });
    slide.setAttribute('aria-label', name);
    slide.oninput = () => { const t = slide.value / 1000; set(Math.round(a + (b - a) * t * t), 'slide' + f); num.value = shownAs[kind](value(part, f)); };
    slide.onchange = () => { step = ''; };
    const s = el('div', 'ws-slide');
    s.append(el('small', '', few), slide, el('small', '', many));
    s.title = 'From the least to the most a weapon of the game has';
    row.append(s);
  }
  row.append(note);
  fill();
  return row;
}
const opened = new Set();
function doesTab() {
  const out = [box('The basics', 'Each slider goes from the least to the most a weapon of the game has. Write a number to go further.', ...MAIN.filter(applies).map(f => field(f)))];
  for (const [name, fields] of MORE) {
    const d = el('details', 'box ws-more'), all = fields.filter(applies), n = all.filter(([p, f]) => value(p, f) !== own(p, f)).length;
    const s = el('summary', '', name);
    if (n) s.append(el('em', '', `${n} changed`));
    d.open = opened.has(name);
    d.ontoggle = () => { if (d.open) opened.add(name); else opened.delete(name); };
    d.append(s, ...all.map(f => field(f)));
    out.push(d);
  }
  return [glance(), ...out];
}
function glance() {
  const g = el('div', 'ws-glance');
  g.id = 'ws-glance';
  const b = box('At a glance', '', g);
  queueMicrotask(refreshGlance);
  return b;
}
function refreshGlance() {
  const g = $('ws-glance');
  if (!g) return;
  const v = f => value('weapon', f), per = v('ammo_per_shot'), burst = Math.max(1, v('shots_per_burst')), rate = TICK * burst / (burst * (v('ticks_between_shots') + 1) + v('pause_after_burst'));
  const hit = value('shot', 'damage') * v('shots_per_trigger'), fact = (big, small) => { const f = el('div'); f.append(el('b', '', big), el('small', '', small)); return f; };
  g.replaceChildren(fact(per ? String(Math.floor(v('start_ammo') / per)) : '∞', 'shots'), fact(rate.toFixed(1).replace(/\.0$/, ''), 'a second'), fact(String(hit), 'damage'), fact(value('shot', 'blast_radius') >= 65 ? 'Yes' : 'No', 'blast'));
}

// ---- Sound & effects ----
function borrow(part, f, name, help) {      // what comes from another weapon of the game: a list of them
  const row = el('div', 'ws-field wide'), id = `ws-${part}-${f}`, pick = Object.assign(el('select'), { id }), now = value(part, f), seen = new Set();
  const opt = can.bases.map(b => [part === 'weapon' ? b : game.weapons[b].shot, gameName(b)]).filter(([v]) => !seen.has(v) && seen.add(v)).sort((a, b) => a[1].localeCompare(b[1]));
  for (const [v, t] of opt) pick.append(Object.assign(el('option', '', t + (v === own(part, f) ? ' (its own)' : '')), { value: v, selected: v === now }));
  pick.onchange = () => { put(part, f, +pick.value); render(); };
  row.classList.toggle('changed', now !== own(part, f));
  row.append(Object.assign(el('label', '', name), { htmlFor: id }), pick);
  if (help) row.append(el('small', '', help));
  return row;
}
function soundTab() {
  return [
    box('Sound', 'You hear it in the game: the editor has no sounds yet.', borrow('weapon', 'sounds_like', 'Sounds like the', 'The shot and the hit.'),
      field(['weapon', 'lasting_sound', 'The sound goes on while it fires', 'b', 'As a flame thrower’s. Otherwise, one sound a shot.'])),
    box('Effects', 'Smoke, light and sparks of another weapon.', borrow('shot', 'launch_effect_like', 'Flash as it fires, like the'), borrow('shot', 'trail_like', 'Trail behind the shot, like the'), borrow('shot', 'end_effect_like', 'Explosion, like the')),
    box('Upgraded look', '', field(['weapon', 'upgraded', 'Show it as an upgraded weapon', 'b', 'With the outline the game gives the weapons from blue crates.'])),
  ];
}

// ---- Name & crates ----
function nameTab() {
  const w = cur.now, out = [];
  const pick = el('div', 'ws-now'), t = el('div', 'grow'), act = el('div', 'ws-row');
  const things = () => can.places.map(p => ({ id: p, name: title(game.toys[p].name_en), toy: p, on: p === w.place, text: taken(p) }));
  const taken = p => { const o = mine.find(m => m !== cur && m.now.place === p); return o ? `${o.now.name} is here` : ''; };
  const ask = async () => {
    const p = await choose({ name: 'Which weapon gives up its place?', sub: `The crates that build it will build ${w.name || 'yours'} instead.`, things: things() });
    if (p !== null) { change(x => { x.place = p; }); render(); }
  };
  if (w.place === null) {
    t.append(el('b', '', 'Not in the crates yet'), el('small', '', 'Players get weapons from crates. Choose which weapon of the game gives its place to yours.'));
    pick.append(t);
    act.append(button('Choose its place…', 'pill main', ask));
  } else {
    const p = title(game.toys[w.place].name_en), other = taken(w.place);
    t.append(el('b', '', `In place of the ${p}`), el('small', '', `Crates that build the ${p} build ${w.name || 'yours'} instead. The ${p} is not in those battles.`));
    pick.append(pic({ toy: w.place }), t);
    act.append(button('Change…', 'pill', ask), button('Take it out', 'pill', () => { change(x => { x.place = null; }); render(); }));
    if (other) act.append(el('div', 'rc-warn', `${other} too: only one of the two can be in the same map.`));
    const n = game.weapons[game.toys[w.place].weapon];
    const twin = w.looks[folder()] && game.weapons.findIndex((x, i) => x.model_folder === folder() && x.toys.length && i !== game.toys[w.place].weapon);
    if (twin >= 0) act.append(el('p', 'hint', `In a Buddy’s hands it always has your look. On the ground, it looks like the ${gameName(twin)} in battles that have both.`));
    if (n.vehicles.length && game.toys[w.place].weapon !== w.base) act.append(el('div', 'rc-warn', `Some vehicles fire the ${p} too: they would fire yours.`));
  }
  out.push(box('Crates', '', pick, act));
  const ic = el('div', 'ws-icons'), nowIcon = w.icon ?? game.toys[toyOf(w.base)].icon, had = new Set();
  ic.setAttribute('role', 'group'); ic.setAttribute('aria-label', 'Picture');
  for (const p of Object.keys(game.toys).map(Number)) {
    const k = game.toys[p].icon;
    if (k < 36 || k > 62 || had.has(k) || !can.places.includes(p)) continue;
    had.add(k);
    const b = button('', k === nowIcon ? 'on' : '', () => { change(x => { x.icon = k === game.toys[toyOf(x.base)].icon ? null : k; }); render(); });
    b.title = title(game.toys[p].name_en); b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(k === nowIcon));
    b.append(pic({ toy: p }));
    ic.append(b);
  }
  out.push(box('Picture', 'The small picture the game shows for it.', ic));
  const there = inMap(cur), map = el('div', 'ws-row'), can_ = w.place !== null;
  if (there) map.append(button('Take it out of this map', 'pill', async () => { if (await intoMap(null, cur.saved.place)) store.say('The map has the game’s weapon again. Save the map to keep it so.'); render(); }));
  else {
    const b = button('Put it in this map', 'pill main', async () => {
      if (dirty(cur)) await save();
      if (!dirty(cur) && await intoMap(cur)) store.say(`${cur.now.name} is in this map. Save the map to keep it.`);
      render();
    });
    b.disabled = !can_;
    map.append(b);
  }
  out.push(box('Use it', there ? 'It is in this map: everybody who plays the map finds it, online too.' : can_ ? `Put it in the map you are making${cfg.map && cfg.map.name ? `, ${cfg.map.name}` : ''}, or use Export .tbweapons above for a file that works in any battle.` : 'First choose its place in the crates.', map));
  out.push(button('Delete this weapon…', 'link ws-delete', remove));
  return out;
}

// ---- opening and closing ----
async function show_(yes) {
  open = yes;
  document.body.classList.toggle('ws', yes);
  $('workshop').hidden = !yes;
  for (const id of ['ws-undo', 'ws-export', 'ws-save']) $(id).hidden = !yes;
  $('ws-map').classList.toggle('on', !yes); $('ws-open').classList.toggle('on', yes);
  $('ws-map').setAttribute('aria-pressed', String(!yes)); $('ws-open').setAttribute('aria-pressed', String(yes));
  $(yes ? 'ws-stage' : 'viewport').append($('toast'));
  if (!yes) { leave(); return; }
  if (!game) {
    try {
      const [g, w] = await Promise.all([api.weapons(), api.workshop()]);
      game = g; can = { places: w.places, bases: w.bases };
      for (const x of w.weapons) for (const [f, l] of Object.entries(x.looks)) if (l.models && !l.pieces) try { for (const [h, d] of Object.entries(l.models)) await brought(l, f, h, d, (l.from || {})[h]); delete l.from; } catch (e) { /* as it is */ }      // made before the builder was
      mine = w.weapons.map(x => ({ saved: x, now: copy(x), past: [] }));
      cur = mine[0] || null;
      view = new WeaponView($('ws-cv'));
      teams();
    } catch (e) { $('ws-empty').replaceChildren(el('h2', '', 'The workshop could not open'), el('p', 'lead', e.message)); $('ws-empty').hidden = false; game = null; return; }
  }
  render();
}
function teams() {
  const at = $('ws-teams');
  at.replaceChildren(...TEAMS.map((t, i) => {
    const b = button('', i === view.team ? 'on' : '', () => { view.team = i; teams(); draw(); });
    b.style.background = `rgb(${t.two[0]})`; b.title = `${t.name} team`; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(i === view.team));
    return b;
  }));
}
export function init() {
  $('workshop').innerHTML = `
    <aside id="ws-left">
      <h2>My weapons</h2>
      <p class="lead">Weapons you make. The game’s own stay as they are.</p>
      <button type="button" class="add" id="ws-new">+ New weapon</button>
      <div id="ws-list"></div>
      <div class="box" id="ws-start"><h3>How it works</h3><ol><li>Pick a weapon of the game to start from.</li><li>Change its look, what it does and its sound.</li><li>Choose which crates build it.</li></ol></div>
      <span class="grow"></span>
      <p class="hint" id="ws-hd"><b>Needs the HD graphics.</b> Before a battle with your weapons, the game asks every player to turn HD on.</p>
    </aside>
    <main id="ws-stage">
      <canvas id="ws-cv" tabindex="0" role="img" aria-label="Your weapon in a Buddy’s hands. Drag, or use the arrow keys, to turn it."></canvas>
      <div id="ws-title"><input id="ws-name" type="text" maxlength="28" spellcheck="false" aria-label="Name of the weapon"><span id="ws-from"></span></div>
      <div id="ws-busy" role="status" hidden>Making your model…</div>
      <div id="ws-empty" hidden><h2>Make your first weapon</h2><p class="lead">Start from one of the game’s and make it yours: its colours, its damage, its sound, its name.</p><button type="button" class="pill main" id="ws-first">+ New weapon</button></div>
      <div id="ws-bar"><span>Team</span><span id="ws-teams" role="group" aria-label="The Buddy’s team"></span><span class="ws-hint">Drag to turn</span><button type="button" class="round" id="ws-spin" title="See it from the other side" aria-label="See it from the other side"></button><button type="button" class="pill" id="ws-fire"></button></div>
    </main>
    <aside id="ws-side" hidden></aside>`;
  $('ws-fire').append(icon(FIRE), ' Fire');
  $('ws-spin').append(icon(TURN));
  $('ws-new').onclick = $('ws-first').onclick = make;
  $('ws-save').onclick = save;
  $('ws-undo').onclick = undo;
  $('ws-export').onclick = exportIt;
  $('ws-map').onclick = () => show_(false);
  $('ws-open').onclick = () => show_(true);
  $('ws-map').classList.add('on');
  $('ws-spin').onclick = () => { view.yaw += Math.PI / 2; view.draw(); };
  $('ws-fire').onclick = () => view.fire({ wait: value('weapon', 'ticks_between_shots') + 1, burst: value('weapon', 'shots_per_burst'), pause: value('weapon', 'pause_after_burst') });
  const name = $('ws-name');
  name.oninput = () => { const v = name.value; if (cur && /^[\x20-\x7e]*$/.test(v)) change(w => { w.name = v; }, 'name'); };
  name.onchange = () => {
    const v = name.value.trim(), ok = /^[\x20-\x7e]{1,28}$/.test(v);
    if (!ok) store.say('⚠ A name is 1 to 28 plain letters, digits or signs. The game’s letters have no accents.');
    change(w => { w.name = ok ? v : w.name.trim() || (cur.saved ? cur.saved.name : `My ${gameName(w.base)}`.slice(0, 28)); }, 'name');
    step = ''; name.value = cur.now.name; render();
  };
  name.onkeydown = e => { if (e.key === 'Enter') name.blur(); };
  window.addEventListener('keydown', e => {
    if (!open || document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase(), cmd = e.metaKey || e.ctrlKey, writing = document.activeElement.matches('input:not([type=range],[type=checkbox],[type=color]), textarea');
    if (cmd && k === 's') { e.preventDefault(); if (writing) document.activeElement.blur(); save(); } else if (cmd && k === 'z' && !writing && !e.shiftKey) { e.preventDefault(); undo(); }
  });
  if (new URLSearchParams(location.search).get('go') === 'weapons') show_(true);
}
