// The Weapon workshop, beside the map editor: weapons the player makes, each started from one of the game's, which stays as it is.
// In the middle the weapon in a Buddy's hands, in HD (weaponview.js); at the right what can be changed of it. A weapon is kept on
// its own (tools/tb_workshop.py says how); a map or a .tbweapons file gets it as a weapon set.
import { api, cfg } from './api.js';
import { FIRST_OWN, MOST_OWN, store } from './store.js';
import { title } from './statics.js';
import { PILES, mapToys } from './recipes.js';
import { toyName, toyPicture } from './itempicker.js';
import { TEAMS, WeaponView, colorsOf, handOf, partsOf, weaponIcon, weaponPicture } from './weaponview.js';
import { Builder, bake, brought, pictureFile } from './builder.js';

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

const query = new URLSearchParams(location.search);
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
const fires = (w = cur.now) => w.fires ?? game.weapons[w.base].shot;
const flying = (w = cur.now) => game.shots[w.shot.model_like ?? fires(w)].flies;      // the folder of the model its shot flies with; null: none
const shotLook = (w = cur.now) => { const f = flying(w); return f === null ? null : { shot: f, models: (w.looks['s' + f] || {}).models, textured: (w.looks['s' + f] || {}).textured }; };
const value = (part, f) => cur.now[part][f] ?? own(part, f);
const own = (part, f) => (part === 'weapon' ? base() : game.shots[fires()])[f];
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
// its icon is made from its model, and again as that changes, until the player chooses another
const ownIcon = w => w.icon === null && (!w.icon_png || w.icon_made);
// the game's drawings of the models built here, made anew a moment after a change; saving waits for them
let baking = Promise.resolve(), restless = 0;
function rest(at = 500) { clearTimeout(restless); const m = cur; restless = setTimeout(() => settle(m).catch(e => store.say('⚠ ' + e.message)), at); }
function settle(m) {
  clearTimeout(restless);
  const p = baking.catch(() => {}).then(async () => {
    const any = await bake(m.now), png = ownIcon(m.now) ? await weaponIcon(lookOf(m.now)).catch(() => null) : null;
    if (png && png !== m.now.icon_png) Object.assign(m.now, { icon_png: png, icon_made: true });
    else if (!any) return;
    if (m === cur) { top(); list(); facePic(); }
  });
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
// the toy a weapon is in the map's own set, or null: a new one's number, or that of the weapon it replaces
function inMap(m) {
  const s = m.saved, toys = s && store.ed && store.ed.weapons.toys || {}, is = t => toys[t] && toys[t].name_en === s.name;
  if (!s) return null;
  const at = s.place !== null ? [s.place] : Array.from({ length: MOST_OWN }, (_, k) => FIRST_OWN + k);
  return at.find(is) ?? null;
}

function fresh(n) {
  const name = `My ${gameName(n)}`.slice(0, 24), had = new Set(mine.map(m => m.now.name));
  let k = name, i = 2;
  while (had.has(k)) k = `${name} ${i++}`;
  return { format: 1, id: '', name: k, base: n, place: null, icon: null, weapon: {}, shot: {}, looks: {} };      // place null: a weapon more, that replaces none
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
  const m = cur, was = inMap(m);
  try {
    await settle(m);
    const { weapon } = await api.workshopDo('save', { weapon: m.now });
    m.now = weapon; m.saved = copy(weapon); step = '';
    let also = '';
    if (was !== null) also = await intoMap(m, was) ? ' The map has it too, as it is now: save the map to keep it.' : '';
    store.say(`Saved. ${weapon.name} is in your weapons${also ? '.' + also : '.'}`);
  } catch (e) { store.say('⚠ ' + e.message); }
  render();
}
async function intoMap(m, without = null, from = cur.now.base) {
  try {
    const { numbers } = await api.workshopDo('map', { numbers: store.ed.weapons, weapon: m ? m.saved : null, without });
    store.apply(s => {
      s.ed.weapons = numbers; s.ed.weaponsTouched = true;
      if (without >= FIRST_OWN && !(numbers.toys || {})[without] && s.ed.crates) {      // the crates that built it build the one it came from
        s.ed.crates = s.ed.crates.map(p => p.map(t => (t === without ? toyOf(from) : t))); s.ed.cratesTouched = true;
      }
    });
    return true;
  } catch (e) { store.say('⚠ ' + e.message); return false; }
}
async function tryIt() {      // a battle at once with the weapon in hand, as it is now, saved or not
  const m = cur, b = $('ws-try');
  b.disabled = true;
  store.say('Starting the game with your weapon in hand…');
  try {
    await settle(m);
    const r = await api.workshopDo('try', { weapon: m.now });
    if (r.needs_hd) {
      if (!confirm('Your own weapons need the HD graphics, and they are off in your settings.\n\nTurn HD on for this test battle only? Your settings stay as they are.')) { store.say('No battle started.'); b.disabled = !cur; return; }
      await api.workshopDo('try', { weapon: m.now, hd: true });
    }
    store.say(`The battle is starting: your Buddies have ${m.now.name} in hand. Close the game to come back here.`);
  } catch (e) { store.say('⚠ ' + e.message); }
  b.disabled = !cur;
}
async function exportIt() {
  if (dirty(cur)) await save();
  if (dirty(cur)) return;
  try {
    const r = await api.workshopDo('file', { name: cur.now.name, weapons: [cur.now] });
    const a = Object.assign(el('a'), { href: URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), c => c.charCodeAt(0))], { type: 'application/zip' })), download: r.file });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    store.say(`${r.file} is in your downloads.`);
  } catch (e) { store.say('⚠ ' + e.message); }
}
async function remove() {
  const m = cur, there = inMap(m) !== null, d = el('dialog', 'help ws-ask');
  d.append(el('h2', '', `Delete ${m.now.name}?`), el('p', 'lead', `This can’t be undone.${there ? ' This map loses it too: its crates build the game’s weapon instead.' : ''}`));
  const foot = el('div', 'ws-row');
  foot.append(button('Keep it', 'pill', () => d.close()), button('Delete weapon', 'pill danger', async () => {
    d.close();
    try {
      if (there) await intoMap(null, inMap(m));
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
function choose({ name, sub, things, what = 'weapon' }) {
  return new Promise(done => {
    const d = el('dialog', 'ws-pick'), head = el('header'), search = Object.assign(el('input'), { type: 'search', placeholder: 'Search by name…' }), grid = el('div', 'ws-grid'), none = el('p', 'hint', `No ${what} has that name.`);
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
  if (t.toy !== undefined) return toyPicture(t.toy, box);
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
    t.append(el('b', '', w.name || 'No name yet'), el('small', '', `from ${gameName(w.base)}`), el('small', dirty(m) ? 'warn' : '', dirty(m) ? 'Not saved yet' : inMap(m) !== null ? 'In this map' : w.place === null ? 'Ready to use' : `In place of the ${title(game.toys[w.place].name_en)}`));
    if (m === cur) b.setAttribute('aria-current', 'true');
    b.append(pic({ look: lookOf(w) }), t);
    return b;
  }));
}
function top() {
  $('ws-save').disabled = !cur || !dirty(cur);
  $('ws-undo').disabled = !cur || !cur.past.length;
  $('ws-export').disabled = $('ws-try').disabled = !cur;
}
const TABS = [['look', 'Look'], ['shot', 'What it fires'], ['does', 'Power'], ['sound', 'Sound'], ['name', 'Icon & use']];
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
  form.append(...{ look: lookTab, shot: shotTab, does: doesTab, sound: soundTab, name: nameTab }[tab]());
  side.replaceChildren(tabs, form);
  side.dataset.of = now;
  if (was === now) form.scrollTop = at;
  draw();
}
let hot = null, shown = 0;
function draw() {
  if (!view) return;
  const n = ++shown;
  view.show(cur ? { ...lookOf(cur.now), flies: shotLook() && { ...shotLook(), arc: value('weapon', 'thrown'), hover: tab === 'shot' } } : null, hot).then(() => { if (n === shown) $('ws-fire').disabled = !cur || !view.frames.length; }).catch(e => store.say('⚠ The weapon can’t be shown: ' + e.message));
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
  colorsOf({ ...src, only: mesh }, p.data ? { [mesh]: b.look.data[p.data] } : {}).then(all => { if (all) at.append(...colorRows(all, c => (b.piece && b.piece.colors || {})[c] || c, (c, to, what) => b.set(q => { q.colors = { ...q.colors }; if (to === c) delete q.colors[c]; else q.colors[c] = to; }, what), null)); }).catch(() => at.append(el('p', 'hint', 'Its colours are those of the picture that came with it.')));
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
// what can be made of a model: the weapon's, or its shot's (key: as looks has them)
function way(name, help, go, main) { const b = button('', main ? 'main' : '', go); b.append(el('b', '', name), el('small', '', help)); return b; }
function waysOf(key, name, last) {
  const act = el('div', 'ws-ways'), built = !!(cur.now.looks[key] || {}).pieces;
  act.append(
    way(built ? 'Go on building it' : 'Build and change it', 'Add cubes, balls, tubes… move, bend and colour them.', () => buildIt(key, name), true),
    way('Put my picture on it', 'A photo, a logo or a pattern of yours.', () => buildIt(key, name, b => b.picture())),
    way('Bring a 3D file', 'An .obj, with its .mtl or its .png texture.', () => bring(key, name)), last);
  return act;
}
const again = key => button('Start again from the game’s model', 'pill', () => { change(w => { delete w.looks[key]; }); render(); });
function lookTab() {
  const all = models(), now = all.find(m => m.id === folder()), row = el('div', 'ws-now model');
  const many = Object.values((cur.now.looks[folder()] || {}).pieces || {}).flat().length;
  const t = el('div', 'grow');
  t.append(el('b', '', many ? 'Your own model' : now ? now.name : 'Model ' + folder()), el('small', '', many ? `${many} ${many === 1 ? 'piece' : 'pieces'}, held like the ${now.name}` : 'A model of the game'));
  row.append(pic({ look: lookOf(cur.now) }), t);
  const f = folder(), l = cur.now.looks[f] || {}, built = !!l.pieces, act = waysOf(String(f), 'Build the model', way('Take another weapon’s model', 'The Buddy holds it as that weapon.', async () => {
    const n = await choose({ name: 'Model', sub: 'How it looks, and how the Buddy holds it. What it does stays the same.', things: models() });
    if (n !== null) { put('weapon', 'model_folder', n); render(); }
  })), ways = [...act.children];
  handOf(f).then(h => { if (!h) for (const b of ways.slice(0, 3)) { b.disabled = true; b.title = 'This model has no HD drawing yet. Take another weapon’s model first.'; } }).catch(() => {});
  const colors = box('Colours', 'Point at a colour to see where it is. Click it to change it.', el('p', 'hint', 'Reading the colours…')), back = el('div', 'ws-row');
  colors.classList.add('ws-colors');
  if (!built) fillColors(colors);
  if (built || l.models) back.append(again(String(f)));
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
      for (const k of ['obj', 'mtl']) src[k] = by[k] ? await bytes(by[k]) : '';
      try { src.png = by.png ? (await pictureFile(by.png, 512)).png : ''; } catch (e) { return no(e.message); }
      done(src);
    };
    pick.click();
  });
}
async function laid(src) {
  $('ws-busy').hidden = false;
  try { return await api.workshopDo('model', src); } finally { $('ws-busy').hidden = true; }
}
async function bring(f, name) {
  const m = cur;
  try {
    const src = await files(f[0] === 's' ? (await partsOf(sourceKey(f)))[0].hash : await handOf(+f));
    if (!src) return;
    const r = await laid(src), l = copy(m.now.looks[f] || {});
    delete l.colors; delete l.from;
    await brought(l, f, src.mesh, r.model, src.name);
    if (m !== cur) return;
    change(w => { w.looks[f] = l; });
    buildIt(f, name);
    store.say(src.png || src.mtl ? 'Your model is in. Turn and size it until it looks right.' : 'Your model is in, in grey. Give it a colour or a picture here, or bring it again with its .mtl or .png.');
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

// ---- What it fires ----
const firing = n => can.bases.find(b => game.weapons[b].shot === n);      // the weapon of the game that fires it
function kindOf(n) {
  const s = game.shots[n], w = game.weapons[firing(n)];
  const how = s.class === 6 || s.child_count > 0 ? 'Bursts into smaller ones' : s.class === 4 ? 'Follows its target' : s.class === 1 ? 'A beam: hits at once' : s.fuse_ticks > 0 && s.class === 3 ? `Goes off after ${+(s.fuse_ticks / TICK).toFixed(1)} s` : w.thrown ? 'Thrown in an arc' : 'Flies straight';
  return `${how} · ${s.damage} damage`;
}
const shotPic = (n, look) => (look ? { look } : game.shots[n].flies !== null ? { look: { shot: game.shots[n].flies } } : { toy: toyOf(firing(n)) });
function shots() {      // everything a weapon of the game fires
  const seen = new Set();
  return can.bases.filter(b => !seen.has(game.weapons[b].shot) && seen.add(game.weapons[b].shot)).map(b => { const n = game.weapons[b].shot; return { id: n, name: gameName(b), text: kindOf(n), ...shotPic(n), on: n === fires() }; });
}
function shotTab() {
  const n = fires(), f = flying(), look = shotLook(), key = 's' + f, row = el('div', 'ws-now model'), t = el('div', 'grow'), act = el('div', 'ws-row');
  t.append(el('b', '', `The shot of the ${gameName(firing(n))}`), el('small', '', kindOf(n)));
  row.append(pic(shotPic(n, look)), t);
  act.append(button('Choose what it fires…', 'pill main', async () => {
    const to = await choose({ name: 'What it fires', sub: `Any shot of the game, from ${cur.now.name || 'your weapon'}. How fast it fires and how much ammo it has stay as they are.`, things: shots() });
    if (to === null || to === fires()) return;
    const from = game.weapons[firing(to)];
    change(w => {
      if (to === base().shot) delete w.fires; else w.fires = to;
      w.shot = {};      // its damage, its blast, its flight: the new one's
      for (const k of ['thrown', 'launch_speed', 'launch_elevation']) if (from[k] === base()[k]) delete w.weapon[k]; else w.weapon[k] = from[k];
    });
    render();
    store.say(`It fires what the ${gameName(firing(to))} fires. Press Fire to see it. Its damage and blast are in Power.`);
  }));
  const seen = new Set(), all = [];
  for (const b of can.bases) { const k = game.weapons[b].shot, s = game.shots[k]; if (s.flies !== null && !seen.has(s.flier)) { seen.add(s.flier); all.push({ id: k, name: gameName(b), look: { shot: s.flies }, on: s.flies === f }); } }
  const other = async () => {
    const k = await choose({ name: 'How it looks in flight', sub: 'Only its look: what it does stays the same.', things: all });
    if (k !== null) { put('shot', 'model_like', k); render(); }
  };
  const pieces = f === null ? 0 : Object.values((cur.now.looks[key] || {}).pieces || {}).flat().length, body = [];
  if (f === null) {
    body.push(el('p', 'hint', 'In the game this shot has no model: you see only its light and its trail. Give it one, and you can then change it as you like.'));
    const r = el('div', 'ws-row');
    r.append(button('Give it a model…', 'pill main', other));
    body.push(r);
  } else {
    const r = el('div', 'ws-row');
    if (pieces) r.append(again(key));
    if (cur.now.shot.model_like !== undefined) r.append(button(own('shot', 'model_like') !== undefined && game.shots[n].flies === null ? 'No model' : 'Its own model', 'pill', () => { put('shot', 'model_like', undefined); render(); }));
    body.push(waysOf(key, 'Build the shot', way('Take another shot’s model', 'A grenade, a rocket, a bomb…', other)), r);
  }
  return [
    box('What it fires', '', row, act),
    box('How it looks in flight', f === null ? '' : pieces ? `Your own: ${pieces} ${pieces === 1 ? 'piece' : 'pieces'}. It is before the weapon in the picture; press Fire to see it go.` : 'It is before the weapon in the picture; press Fire to see it go.', ...body),
    box('Light, smoke and explosion', 'Of another weapon, if you like. You see them in the game.', borrow('shot', 'launch_effect_like', 'Flash as it fires, like the'), borrow('shot', 'trail_like', 'Trail behind it, like the'), borrow('shot', 'end_effect_like', 'Explosion, like the')),
  ];
}

// ---- Power ----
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
    ['shot', 'homing_speed', 'Follows its target: how sharply it turns', 'n', ''], ['shot', 'homing_turn', 'Follows its target: speed lost as it does', 'n', ''], ['shot', 'seek_distance', 'Follows its target: sees as far as', 'n', '']]],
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

// ---- Sound ----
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
    box('Upgraded look', '', field(['weapon', 'upgraded', 'Show it as an upgraded weapon', 'b', 'With the outline the game gives the weapons from blue crates.'])),
  ];
}

// ---- Icon & use ----
function iconBox() {
  const w = cur.now, now = el('div', 'ws-now'), shown = el('span', 'ws-bigicon'), t = el('div', 'grow'), act = el('div', 'ws-row');
  const nowIcon = w.icon ?? game.toys[toyOf(w.base)].icon;
  const auto = ownIcon(w);
  if (auto) shown.append(pic({ look: lookOf(w) }));
  else if (w.icon_png) { const p = el('span', 'ws-pic'); p.append(Object.assign(new Image(), { src: 'data:image/png;base64,' + w.icon_png, alt: '' })); shown.append(p); } else shown.append(pic({ toy: Object.keys(game.toys).map(Number).find(k => game.toys[k].icon === nowIcon) }));
  t.append(el('b', '', auto ? 'A picture of your model' : w.icon_png ? 'Your own picture' : 'A picture of the game'), el('small', '', `What players see on the crates and beside their ammo.${auto ? ' It changes with the model.' : ''}`));
  now.append(shown, t);
  act.append(button('Upload a picture…', 'pill main', () => {
    const pick = Object.assign(el('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
    pick.onchange = async () => { try { const q = await pictureFile(pick.files[0], 64, true); change(x => { x.icon_png = q.png; delete x.icon_made; }); render(); } catch (e) { store.say('⚠ ' + e.message); } };
    pick.click();
  }));
  if (!auto) act.append(button('Make it from the model', 'pill', () => { change(x => { x.icon = null; delete x.icon_png; }); render(); }));
  const ic = el('div', 'ws-icons'), had = new Set(), more = el('details', 'ws-more');
  ic.setAttribute('role', 'group'); ic.setAttribute('aria-label', 'Pictures of the game');
  for (const p of Object.keys(game.toys).map(Number)) {
    const k = game.toys[p].icon;
    if (k < 36 || k > 62 || had.has(k) || !can.places.includes(p)) continue;
    had.add(k);
    const on = !auto && !w.icon_png && k === nowIcon, b = button('', on ? 'on' : '', () => { change(x => { delete x.icon_png; delete x.icon_made; x.icon = k; }); render(); });
    b.title = title(game.toys[p].name_en); b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(on));
    b.append(pic({ toy: p }));
    ic.append(b);
  }
  more.open = opened.has('icons');
  more.ontoggle = () => { if (more.open) opened.add('icons'); else opened.delete('icons'); };
  more.append(el('summary', '', 'Use one of the game’s'), ic);
  return box('Icon', '', now, act, more);
}
// the map's crates that build a toy: ['1 crate, red', ...]
const crateName = (i, j) => `${PILES[i].name}, ${j ? 'with a blue one' : 'all red'}`;
const builtBy = toy => mapToys().flatMap((p, i) => p.map((t, j) => (t === toy ? crateName(i, j) : null)).filter(Boolean));
async function crates(toy) {      // which pile of this map's crates builds it
  const things = mapToys().flatMap((p, i) => p.map((t, j) => ({ i, j, t })).filter(x => !(PILES[x.i].needs === 'buddy' && !x.j)).map(({ j, t }) => ({ id: i * 2 + j, name: crateName(i, j), text: t === toy ? 'Builds it already' : `Now: ${toyName(t)}`, toy: t, on: t === toy })));
  const k = await choose({ name: `Which crates build ${cur.now.name}?`, sub: 'In this map only. You can change every pile in the Crates page of the map editor.', things, what: 'pile' });
  if (k === null) return;
  store.apply(s => { s.ed.crates = mapToys().map((p, i) => p.map((t, j) => (i * 2 + j === k ? toy : t))); s.ed.cratesTouched = true; });
  store.say(`${crateName(k >> 1, k & 1)}: builds ${cur.now.name} now. Save the map to keep it.`);
  render();
}
function useBox() {
  const w = cur.now, there = inMap(cur), name = cfg.map && cfg.map.name ? `“${cfg.map.name}”` : 'this map', act = el('div', 'ws-row'), out = [];
  if (!store.ed) return [box('Use it', 'Save it, and it is in the launcher: put it in a set of yours to find it in battles. To put it in a level of yours, open that level in the editor: its Crates page has your weapons too.')];
  if (there === null) {
    act.append(button('Put it in this map…', 'pill main', async () => {
      if (dirty(cur)) await save();
      if (dirty(cur) || !await intoMap(cur)) return;
      const toy = inMap(cur);
      render();
      if (toy >= FIRST_OWN) await crates(toy); else store.say(`${cur.now.name} is in this map. Save the map to keep it.`);
    }));
    out.push(el('p', 'hint', `To have it in ${name}, put it there and choose which crates build it.`));
  } else {
    const by = there >= FIRST_OWN ? builtBy(there) : [];
    if (there >= FIRST_OWN) {
      out.push(el('p', by.length ? 'hint' : 'rc-warn', by.length ? `In ${name}. Built by: ${by.join('; ')}.` : `In ${name}, but no crates build it yet, so nobody would find it.`));
      act.append(button(by.length ? 'Another pile…' : 'Choose its crates…', by.length ? 'pill' : 'pill main', () => crates(there)));
    } else out.push(el('p', 'hint', `In ${name}: everybody who plays the map finds it, online too.`));
    act.append(button('Take it out of this map', 'pill', async () => { if (await intoMap(null, there)) store.say('The map doesn’t have it any more. Save the map to keep it so.'); render(); }));
  }
  return [box('Use it', 'Save it, and it is in the launcher: put it in a set of yours to find it in battles. It replaces no weapon of the game.', ...out, act, el('p', 'hint', `A battle has room for ${MOST_OWN} new weapons.`))];
}
function placeBox() {      // only for who wants it: in the place of a weapon of the game
  const w = cur.now, d = el('details', 'box ws-more'), act = el('div', 'ws-row');
  const taken = p => { const o = mine.find(m => m !== cur && m.now.place === p); return o ? `${o.now.name} is here` : ''; };
  const ask = async () => {
    const p = await choose({ name: 'Which weapon does it replace?', sub: `The crates that build it will build ${w.name || 'yours'} instead.`, things: can.places.map(k => ({ id: k, name: title(game.toys[k].name_en), toy: k, on: k === w.place, text: taken(k) })) });
    if (p !== null) { change(x => { x.place = p; }); render(); }
  };
  d.open = w.place !== null || opened.has('place');
  d.ontoggle = () => { if (d.open) opened.add('place'); else opened.delete('place'); };
  d.append(el('summary', '', 'Replace a weapon of the game (optional)'));
  if (w.place === null) { d.append(el('p', 'hint', 'Only if you want one of the game’s weapons to be gone: every crate that builds it, on any map, builds yours instead.')); act.append(button('Choose which…', 'pill', ask)); } else {
    const p = title(game.toys[w.place].name_en), n = game.weapons[game.toys[w.place].weapon], row = el('div', 'ws-now'), t = el('div', 'grow'), other = taken(w.place);
    t.append(el('b', '', `In place of the ${p}`), el('small', '', `The ${p} is not in the battles that have ${w.name || 'yours'}.`));
    row.append(pic({ toy: w.place }), t);
    d.append(row);
    act.append(button('Replace none', 'pill main', () => { change(x => { x.place = null; }); render(); }), button('Another one…', 'pill', ask));
    if (other) act.append(el('div', 'rc-warn', `${other} too: only one of the two can be in the same map.`));
    if (n.vehicles.length && game.toys[w.place].weapon !== w.base) act.append(el('div', 'rc-warn', `Some vehicles fire the ${p} too: they would fire yours.`));
  }
  d.append(act);
  return d;
}
const nameTab = () => [iconBox(), ...useBox(), placeBox(), button('Delete this weapon…', 'link ws-delete', remove)];

// ---- the player's weapons in the window that picks what a map's crates build (recipes.js) ----
export async function notInMap() {      // those the map has not yet, that replace none: [{id, name, png or toy: its picture}]
  await load();
  return mine.filter(m => m.saved && m.saved.place === null && inMap(m) === null).map(({ saved: w }) => {
    const k = w.icon ?? game.toys[toyOf(w.base)].icon;
    return { id: w.id, name: w.name, png: w.icon_png, toy: Object.keys(game.toys).map(Number).find(t => game.toys[t].icon === k) };
  });
}
export async function putInMap(id) {      // the toy it is there; null: it could not go in, and why was said
  const m = mine.find(x => x.saved && x.saved.id === id);
  return await intoMap(m) ? inMap(m) : null;
}

// ---- opening and closing ----
let loading = null;
function load() {      // once: the game's own values and the weapons made so far
  return loading ||= (async () => {
    const [g, w] = await Promise.all([api.weapons(), api.workshop()]);
    for (const x of w.weapons) for (const [f, l] of Object.entries(x.looks)) if (l.models && !l.pieces) try { for (const [h, d] of Object.entries(l.models)) await brought(l, f, h, d, (l.from || {})[h]); delete l.from; } catch (e) { /* as it is */ }      // made before the builder was
    game = g; can = { places: w.places, bases: w.bases };
    mine = w.weapons.map(x => ({ saved: x, now: copy(x), past: [] }));
    cur = mine.find(m => m.saved.id === query.get('weapon')) || mine[0] || null;      // the one the launcher asks for
  })().catch(e => { loading = null; throw e; });
}
async function show_(yes) {
  open = yes;
  document.body.classList.toggle('ws', yes);
  $('workshop').hidden = !yes;
  for (const id of ['ws-undo', 'ws-export', 'ws-save']) $(id).hidden = !yes;
  $('ws-try').hidden = !yes || !cfg.try;
  $('ws-map').classList.toggle('on', !yes); $('ws-open').classList.toggle('on', yes);
  $('ws-map').setAttribute('aria-pressed', String(!yes)); $('ws-open').setAttribute('aria-pressed', String(yes));
  $(yes ? 'ws-stage' : 'viewport').append($('toast'));
  if (!yes) { leave(); return; }
  if (!view) {
    try {
      await load();
      view = new WeaponView($('ws-cv'));
      teams();
    } catch (e) { $('ws-empty').replaceChildren(el('h2', '', 'The workshop could not open'), el('p', 'lead', e.message)); $('ws-empty').hidden = false; return; }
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
      <div class="box" id="ws-start"><h3>How it works</h3><ol><li>Pick a weapon of the game to start from.</li><li>Change its look, what it fires, its power and its sound.</li><li>Save it: it is in your weapons, and it can go in your maps.</li></ol></div>
      <span class="grow"></span>
      <p class="hint" id="ws-hd"><b>Needs the HD graphics.</b> Before a battle with your weapons, the game asks every player to turn HD on.</p>
    </aside>
    <main id="ws-stage">
      <canvas id="ws-cv" tabindex="0" role="img" aria-label="Your weapon in a Buddy’s hands. Drag, or use the arrow keys, to turn it."></canvas>
      <div id="ws-title"><input id="ws-name" type="text" maxlength="28" spellcheck="false" aria-label="Name of the weapon"><span id="ws-from"></span></div>
      <div id="ws-busy" role="status" hidden>Making your model…</div>
      <div id="ws-empty" hidden><h2>Make your first weapon</h2><p class="lead">Start from one of the game’s and make it yours: its model, its colours, what it fires, its power, its icon.</p><button type="button" class="pill main" id="ws-first">+ New weapon</button></div>
      <div id="ws-bar"><span>Team</span><span id="ws-teams" role="group" aria-label="The Buddy’s team"></span><span class="ws-hint">Drag to turn</span><button type="button" class="round" id="ws-spin" title="See it from the other side" aria-label="See it from the other side"></button><button type="button" class="pill" id="ws-fire"></button></div>
    </main>
    <aside id="ws-side" hidden></aside>`;
  $('ws-fire').append(icon(FIRE), ' Fire');
  $('ws-spin').append(icon(TURN));
  $('ws-new').onclick = $('ws-first').onclick = make;
  $('ws-save').onclick = save;
  $('ws-undo').onclick = undo;
  $('ws-export').onclick = exportIt;
  $('ws-try').append(icon(FIRE), 'Try it in the game');
  $('ws-try').title = 'Starts a battle on this computer with this weapon already in hand';
  $('ws-try').onclick = tryIt;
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
  if (cfg.weapons || query.get('go') === 'weapons') show_(true);
}
