// The level's own HD models: what the player brings in from Blender or another 3D program (Things, "Your 3D models"), puts on the
// map as a decoration, or gives to one of the map's objects as its look. ownmodels.js reads and draws them; tools/tb_scene.py keeps
// them in the map. They change what is seen with the HD graphics and nothing else: the page says so wherever it matters.
import { store } from './store.js';
import { api } from './api.js';
import * as It from './items.js';
import * as P from './placing.js';
import * as TH from './thumbs.js';
import { modelName, ownModelName as title } from './names.js';
import { choose } from './look.js';

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HEIGHT = 2;                             // squares: what a new model is made, unless the player says otherwise
const HEIGHTS = [0.05, 60], SIZES = [0.05, 20], UPS = [-20, 60];      // squares, times, squares: what the page lets choose
const within = (v, [least, most]) => Math.max(least, Math.min(most, v));
const plural = (n, one, more = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;

const scene = () => store.ed.scene;
const placedAs = name => It.items().filter(it => it.k === 'hm' && it.own.model === name);
const wornBy = name => scene().instead_of.filter(o => o.model === name);
const instancesOf = raw => store.ed.inst.filter(r => (store.lvl.models[r[0]] || '').toUpperCase() === raw.toUpperCase()).length;
const looksAs = raw => scene().instead_of.find(o => o.object.toUpperCase() === raw.toUpperCase());

// ---- what can be done with one ----
function place(name) {
  P.arm({
    label: title(name), how: 'Click the map to put it down. It is a decoration: buddies walk through it.', img: TH.ownThumb(name),
    ghost: [{ dx: 0, dz: 0, own: { model: name } }],
    put: (wx, wz) => { let why; store.apply(() => { why = It.addDecoration(name, wx, wz); store.group = []; }); return why; },
  });
}
// how an object looks from now on, name '': as itself again
function wear(raw, name) {
  store.apply(() => {
    const lists = scene(), was = looksAs(raw);
    lists.instead_of = lists.instead_of.filter(o => o !== was);
    if (name) lists.instead_of.push({ ...(was || {}), object: raw, model: name });
  });
}
function giveTo(name) {
  P.arm({
    label: title(name), how: 'Click an object on the map: it takes this look, and so do all the others like it.', img: TH.ownThumb(name), once: true,
    kinds: ['in'], name: it => it.lbl, refuse: () => '',
    pick: it => {
      wear(it.raw, name);
      const n = instancesOf(it.raw);
      store.say(`${n === 1 ? 'This object now looks' : `All ${n} of these objects (“${modelName(it.raw)}”) now look`} like ${title(name)}. Buddies bump into ${n === 1 ? 'it' : 'them'} as before.`, 'undo');
    },
  });
}
function takeOff(name) {
  const n = placedAs(name).length + wornBy(name).length;
  store.apply(() => {
    const lists = scene();
    delete lists.models[name];
    lists.placed = lists.placed.filter(p => p.model !== name);
    lists.instead_of = lists.instead_of.filter(o => o.model !== name);
    It.setSelection([]);
  });
  store.say(`${title(name)} is off the map${n ? ', with everything that used it' : ''}.`, 'undo');
}

// ---- a new one ----
// what the form holds while it is open: {files: {glb} or {obj, png}, title, height, outline, of: the model it takes the place of, busy, wrong}
let form = null, version = 0;
const redraw = () => { version++; store.emit('chip'); };
const kindOf = file => file.name.toLowerCase().split('.').pop();
const base64 = file => new Promise((done, failed) => {
  const r = new FileReader();
  r.onload = () => done(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => failed(new Error('The file could not be read.'));
  r.readAsDataURL(file);
});
function chosen(list, of) {
  const files = {};
  for (const f of list) files[kindOf(f)] = f;
  if (!Object.keys(files).length) return;
  const main = files.glb || files.obj, had = of && scene().models[of];
  form = {
    files: files.glb ? { glb: files.glb } : files, of, busy: false, wrong: '', outline: true,
    title: of ? title(of) : main ? title(main.name.replace(/\.[^.]*$/, '')) : '', height: had ? had.size[1] : HEIGHT,
  };
  if (!main) form.wrong = 'Choose a .glb file, or an .obj file together with its .png picture.';
  else if (!files.glb && !files.png) form.wrong = 'An .obj file has no picture in it: choose its .png picture too, both at once.';
  if (form.wrong) form.files = null;
  redraw();
}
async function make() {
  const f = form, entry = store.entry;
  Object.assign(f, { busy: true, wrong: '' });
  redraw();
  try {
    const body = { entry, title: f.title, height: f.height, outline: f.outline };
    for (const kind of Object.keys(f.files)) body[kind] = await base64(f.files[kind]);
    const { name, ...facts } = await api.makeSceneModel(body);
    if (entry !== store.entry) return;
    delete facts.ok;
    store.apply(() => {
      const lists = scene();
      lists.models[name] = facts;
      if (!f.of) return;
      delete lists.models[f.of];
      for (const o of [...lists.placed, ...lists.instead_of]) if (o.model === f.of) o.model = name;
    });
    form = null;
    if (f.of) store.say(`${title(name)} is the newer version now, everywhere on the map.`, 'undo');
    else if (store.view.hd) place(name);
  } catch (e) { Object.assign(f, { busy: false, wrong: e.message.charAt(0).toUpperCase() + e.message.slice(1) }); }
  redraw();
}

// ---- the panel ----
const PICK = 'type="file" multiple accept=".glb,.obj,.png"';
function formBox() {
  const f = form, off = f.busy ? ' disabled' : '';
  const box = document.createElement('form');
  box.className = 'box own-form';
  box.noValidate = true;      // any height is one: the browser would refuse what is between two steps
  box.innerHTML = `<h3>${f.of ? `A newer version of ${esc(title(f.of))}` : 'A new model'}</h3>${f.files ? `
    <div class="field"><label for="own-name">Name</label><input id="own-name" type="text" maxlength="32" value="${esc(f.title)}"${off}></div>
    <div class="field"><label for="own-height">How tall</label><span class="step"><button type="button" data-by="-1" aria-label="Less"${off}>−</button><input id="own-height" type="number" min="${HEIGHTS[0]}" step="0.5" value="${f.height}"${off}><button type="button" data-by="1" aria-label="More"${off}>+</button></span> <small>squares of the ground. A buddy is a little under 1, a team’s house a little over 3.</small></div>
    <label class="tick"><input type="checkbox" id="own-outline"${f.outline ? ' checked' : ''}${off}> Black outline, as the game’s things have</label>` : ''}
    ${f.wrong ? `<p class="zc-warn" role="alert">${esc(f.wrong)}</p>` : ''}
    <div class="line">${f.files ? `<button type="submit" class="pill main"${off}>${f.busy ? 'Reading the model…' : f.of ? 'Use this version' : 'Add it'}</button>`
    : `<label class="pill">Choose again<input ${PICK}></label>`}<button type="button" class="pill" id="own-cancel"${off}>Cancel</button></div>`;
  box.onsubmit = e => {
    e.preventDefault();
    f.title = box.querySelector('#own-name').value;
    f.height = within(+box.querySelector('#own-height').value || HEIGHT, HEIGHTS);
    f.outline = box.querySelector('#own-outline').checked;
    make();
  };
  box.querySelector('#own-cancel').onclick = () => { form = null; redraw(); };
  const again = box.querySelector('input[type=file]');
  if (again) again.onchange = () => chosen(again.files, f.of);
  return box;
}
const sizeOf = bytes => (bytes < 100 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / (1 << 20)).toFixed(1)} MB`);
function modelBox(name) {
  const facts = scene().models[name], n = scene().placed.filter(o => o.model === name).length, looks = wornBy(name), box = document.createElement('div');
  box.className = 'box own-model';
  const look = looks.length > 1 ? `the look of ${looks.length} kinds of object` : looks.length ? `the look of “${modelName(looks[0].object)}”` : '';
  const off = store.view.hd ? '' : ' disabled title="Make it an HD map first: only the HD graphics show it"';
  const used = [n ? `${n} on the map` : '', look].filter(Boolean).join(', ');
  box.innerHTML = `<span class="cat-pic"></span><div><b>${esc(title(name))}</b><small>${esc(used || 'Not used yet')}</small>
    <small>${plural(facts.triangles, 'triangle')}, ${sizeOf(facts.bytes)}</small></div>
    <div class="line"><button type="button" class="pill main" data-do="place"${off}>Put on the map</button>
      <button type="button" class="pill" data-do="give"${off || ' title="An object of the map takes this look"'}>Give to an object</button></div>
    <div class="line"><label class="link">Newer version<input ${PICK}></label>${n && store.view.hd ? '<button type="button" class="link" data-do="select">Select them</button>' : ''}
      <button type="button" class="link" data-do="off">Remove</button></div>`;
  TH.ownThumb(name).then(u => {
    if (!u) { box.querySelector('.cat-pic').textContent = '?'; return; }
    const picture = new Image();
    picture.alt = '';
    picture.src = u;
    box.querySelector('.cat-pic').append(picture);
  }).catch(() => {});
  const newer = box.querySelector('input[type=file]');
  newer.onchange = () => chosen(newer.files, name);
  const acts = { place: () => place(name), give: () => giveTo(name), off: () => takeOff(name), select: () => store.apply(() => It.setSelection(placedAs(name)), 'select') };
  box.onclick = e => { const b = e.target.closest('[data-do]'); if (b) acts[b.dataset.do](); };
  return box;
}
// what the panel shows, for the catalog to know when to draw it again
export const state = () => version + store.view.hd + JSON.stringify([scene().models, scene().instead_of]);
export function panel() {
  const d = document.createElement('div'), names = Object.keys(scene().models);
  d.innerHTML = `<p class="hint">Bring in what you made in Blender or another 3D program, as round and detailed as you like: a .glb file, or an .obj with its .png picture.
    Put it on the map as a decoration, or let an object of the map take its look.</p>`;
  if (!store.view.hd) {
    const note = document.createElement('div');
    note.className = 'zc-warn';
    note.innerHTML = 'Only the HD graphics show these models, and this map is made for the original ones. <button type="button" class="link">Make it an HD map</button>';
    note.querySelector('button').onclick = () => choose('hd');
    d.append(note);
  }
  if (form) d.append(formBox());
  else {
    const add = document.createElement('label');
    add.className = 'pill main';
    add.innerHTML = `+ Add a 3D model<input ${PICK}>`;
    add.querySelector('input').onchange = e => chosen(e.target.files, '');
    d.append(add);
  }
  d.append(...names.map(modelBox));
  if (names.length) d.insertAdjacentHTML('beforeend', '<p class="hint">Who plays without the HD graphics sees the map’s own objects and no decorations. The battle is the same for everyone.</p>');
  return d;
}
// the same for the search of all things
export const things = () => (store.view.hd ? Object.keys(scene().models).map(name => ({
  name: title(name), group: 'models', find: 'model decoration 3d ' + name, pic: () => TH.ownThumb(name),
  same: it => it.k === 'hm' && it.own.model === name, arm: () => place(name),
})) : []);

// ---- in the cards on the map ----
const number = (id, label, value, step, unit) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="number" step="${step}" value="${value}"> <small>${unit}</small></div>`;
// how one stands: of is its entry in one of the two lists, change(fn) changes it
function poseFields(of) {
  return number('own-size', 'Size', Math.round((of.size || 1) * 100), 10, '% of the model’s')
    + `<div class="field"><label for="own-turn">Facing</label><button type="button" class="pill" data-turn="-45">Turn left</button><button type="button" class="pill" data-turn="45">Turn right</button><input id="own-turn" type="number" step="15" value="${of.turn || 0}">°</div>`
    + number('own-up', 'Height', of.up || 0, 0.25, 'squares above the ground');
}
function wirePose(F, of, change) {
  const set = (key, value, usual) => change(o => { if (value === usual) delete o[key]; else o[key] = value; });
  const round = deg => { const v = ((Math.round(deg) % 360) + 360) % 360; return v > 180 ? v - 360 : v; };
  F.querySelector('#own-size').onchange = e => set('size', within((+e.target.value || 100) / 100, SIZES), 1);
  F.querySelector('#own-turn').onchange = e => set('turn', round(+e.target.value || 0), 0);
  F.querySelector('#own-up').onchange = e => set('up', within(+e.target.value || 0, UPS), 0);
  F.querySelectorAll('[data-turn]').forEach(b => { b.onclick = () => set('turn', round((of.turn || 0) + +b.dataset.turn), 0); });
}
const choices = now => Object.keys(scene().models).map(name => `<option value="${esc(name)}"${name === now ? ' selected' : ''}>${esc(title(name))}</option>`).join('');

export function decorationCard(F, i) {
  const own = scene().placed[i], change = fn => store.apply(() => fn(scene().placed[i]));
  F.innerHTML = `<div class="field"><label for="own-model">Model</label><select id="own-model">${choices(own.model)}</select></div>${poseFields(own)}
    <label class="tick"><input type="checkbox" id="own-shadow"${own.shadow ? ' checked' : ''}> A shadow on the ground</label>
    <p class="hint">Only to look at: buddies and shots go through it, and only the HD graphics show it. For something solid, give this look to an object of the map.</p>`;
  $('own-model').onchange = e => change(o => { o.model = e.target.value; });
  $('own-shadow').onchange = e => change(o => { if (e.target.checked) o.shadow = 1; else delete o.shadow; });
  wirePose(F, own, change);
  return { title: title(own.model) };
}

// in the card of an object: what it is seen as with the HD graphics, once the map has models of its own
export function wearsCard(F, raw) {
  if (!store.view.hd || !Object.keys(scene().models).length) return;
  const as = looksAs(raw), n = instancesOf(raw);
  F.innerHTML = `<div class="field"><label for="own-wears">HD look</label><select id="own-wears"><option value="">The game’s own</option>${choices(as && as.model)}</select></div>
    ${as ? poseFields(as) : ''}<p class="hint">${n > 1 ? `The same for all ${n} of this kind. ` : ''}Only the look: it is hit and walked into as before.</p>`;
  $('own-wears').onchange = e => wear(raw, e.target.value);
  if (as) wirePose(F, as, fn => store.apply(() => fn(looksAs(raw))));
}
