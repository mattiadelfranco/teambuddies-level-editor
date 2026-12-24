// What the ground does, in the Ground section: the Effect tool (paint a kind of ground, surface.js, in any shape; or draw
// an area that hurts, heals or freezes, a zone of the mission script), its card, the list in the panel and an area's card.
import { store } from './store.js';
import * as It from './items.js';
import * as TL from './tiles.js';
import * as SF from './surface.js';
import * as SE from './script_edit.js';
import { cells } from './aiwalk.js';
import { setTool, take } from './ground.js';
import { field, step } from './card.js';
import { BATTLE_NAMES, ofType } from './script.js';
import { map as MAP } from './size.js';

const $ = id => document.getElementById(id);
const HEALTH = 80;      // a buddy's
const SAY = {
  hurts: 'Takes health from everybody inside, a little every second.',
  heals: 'Gives health back to everybody inside, a little every second.',
  freezes: 'Freezes everybody who walks in.',
};
// kind: a kind of ground (its number) or of area (its name); size: the brush, in half-tiles
export const E = { kind: 4, size: 4 };
let drag = null;        // {from, to: canvas world, moved} of the area being drawn, or {last} of the stroke
let target = null;      // the area that waits for a picture (the Fill card has a button for it)

const area = () => typeof E.kind === 'string';
const rgb = hex => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));
const battle = () => { const b = store.msn && store.msn.battles.find(q => q.mode === store.msn.mode); return b ? BATTLE_NAMES[b.name] : ''; };
const several = () => store.msn && store.msn.battles.length > 1;
const script = () => (store.msn && store.msn.model ? store.script() : null);

// ---- the tool on the map, the same in both views (canvas world) ----
function stroke(wx, wz, alt) {
  const [ax, az] = drag.last || [wx, wz], n = Math.max(1, Math.ceil(Math.hypot(wx - ax, wz - az) / 4));
  for (let k = 1; k <= n; k++)      // no gaps when the pointer is fast
    for (const i of cells((ax + (wx - ax) * k / n) / 4, (az + (wz - az) * k / n) / 4, E.size)) SF.put(i, alt ? 0 : E.kind);
  drag.last = [wx, wz];
  SF.done();
}
export function press(wx, wz, alt) {
  if (area()) { drag = { from: [wx, wz], to: [wx, wz], moved: false }; return; }
  drag = {};
  store.beginGesture();
  stroke(wx, wz, alt);
}
export function move(wx, wz, alt) {
  if (!drag) return;
  if (drag.from) { drag.to = [wx, wz]; drag.moved = drag.moved || Math.hypot(wx - drag.from[0], wz - drag.from[1]) >= 4; } else stroke(wx, wz, alt);
}
export function release() {
  const d = drag, r = d && d.from && place(d);
  drag = null;
  if (!r) { store.endGesture(); return; }
  if (!change(m => { SE.ZONES[E.kind].make(m, [r]); return m.records.length - 1; })) return;
  setTool('select');      // the area is there, with its card beside it
}
// {x, z: the middle, in canvas world, w, h: in half-tiles} of the area a drag draws, whole tiles so that a picture fits
// it; 4 x 4 tiles around a click
function place(d) {
  if (!d.moved) { const at = v => Math.max(16, Math.min(MAP.w - 16, Math.round(v / 8) * 8)); return { x: at(d.from[0]), z: at(d.from[1]), w: 8, h: 8 }; }
  const [x0, z0, x1, z1] = [0, 1].map(k => Math.max(0, Math.floor(Math.min(d.from[k], d.to[k]) / 8) * 2)).concat([0, 1].map(k => Math.min(MAP.h, Math.ceil(Math.max(d.from[k], d.to[k]) / 8) * 2)));
  const w = Math.max(1, Math.min(MAP.h - 1, x1 - x0)), h = Math.max(1, Math.min(MAP.h - 1, z1 - z0));
  return { x: (x0 + w / 2) * 4, z: (z0 + h / 2) * 4, w, h };
}
// what a press would do at the pointer: {x, z, w, h, col: [r, g, b]}, in canvas world
export function preview(wx, wz) {
  if (area()) {
    const r = place(drag && drag.from ? drag : { from: [wx, wz] });
    return { x: r.x - r.w * 2, z: r.z - r.h * 2, w: r.w * 4, h: r.h * 4, col: rgb(It.AREAS[E.kind].col) };
  }
  const o = (E.size - 1) / 2;
  return { x: Math.floor(wx / 4 - o) * 4, z: Math.floor(wz / 4 - o) * 4, w: E.size * 4, h: E.size * 4, col: SF.surface(E.kind).col || [240, 240, 240] };
}

// a change to the areas that can be refused (no room, in use); fn answers with the record to select, or nothing
function change(fn) {
  const m = JSON.parse(JSON.stringify(store.script()));
  let at;
  try { at = fn(m); } catch (e) { store.say('⚠ ' + e.message[0].toUpperCase() + e.message.slice(1) + '.'); return false; }
  store.apply(s => {
    s.ed.scripts[s.msn.mode] = { ...s.ed.scripts[s.msn.mode], model: m };
    if (at !== undefined) It.setSelection([{ k: 'ea', i: It.areaIndex(at, 0) }]);
  });
  return true;
}

// ---- its card ----
// this map's own picture of a kind of ground: the tile it uses most for it
let pics = { of: null, by: {} };
function pictureOf(id) {
  if (pics.of !== store.lvl || pics.n !== TL.T.atlasN) {
    const seen = {}, cols = TL.cellsX();
    for (let i = 0; i < MAP.n * MAP.n; i++) {
      const { cell } = SF.look(store.ed.tiles, i * 28, cols), k = SF.pictureKinds(cell, cols);
      if (k && k.every(v => v === k[0])) { const s = seen[k[0]] = seen[k[0]] || {}; s[cell] = (s[cell] || 0) + 1; }
    }
    pics = { of: store.lvl, n: TL.T.atlasN, by: Object.fromEntries(Object.entries(seen).map(([k, s]) => [k, +Object.keys(s).reduce((a, b) => (s[b] > s[a] ? b : a))])) };
  }
  return pics.by[id];
}
function swatch(id) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), { col } = SF.surface(id), cell = pictureOf(id);
  c.width = c.height = 64;
  if (cell !== undefined) x.putImageData(TL.renderCell(cell, TL.autoClutFor(cell), 0), 0, 0);
  else { x.fillStyle = `rgb(${col || [70, 72, 80]})`; x.fillRect(0, 0, 64, 64); }
  c.className = 'fx-pic';
  if (col) c.style.boxShadow = `0 0 0 3px rgb(${col})`;
  return c;
}
const GLYPH = { hurts: 'M12 19V6M7 14l5 5 5-5', heals: 'M12 6v12M6 12h12', freezes: 'M12 4v16M5 8l14 8M19 8L5 16' };
export const glyph = (kind, size) => `<svg class="ic fx-glyph" style="--c:${It.AREAS[kind].col}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><rect x="1.5" y="1.5" width="21" height="21" rx="4"/><path d="${GLYPH[kind]}"/></svg>`;

let drawn = '';
export function render() {
  if (!store.ed) return;
  if (store.tool === 'effect') {
    const key = store.entry + TL.T.atlasN + !!script();
    if (key !== drawn && TL.T.atlas && TL.T.entry === store.entry) {
      drawn = key;
      const pick = (v, name) => `<label class="pick"><input type="radio" name="fx" value="${v}"><span>${name}</span></label>`;
      $('fx-paint').innerHTML = SF.SURFACES.map(s => pick(s.id, s.name)).join('');
      $('fx-paint').querySelectorAll('.pick').forEach(l => l.firstChild.after(swatch(+l.firstChild.value)));
      $('fx-area').innerHTML = Object.entries(It.AREAS).map(([k, a]) => pick(k, a.name).replace('<span>', glyph(k, 34) + '<span>')).join('');
      $('fx-area').querySelectorAll('input').forEach(i => { i.disabled = !script(); });
    }
    $('gb-effect').querySelectorAll('input[name=fx]').forEach(i => { i.checked = i.value === String(E.kind); });
    $('gb-how').textContent = area() ? 'Drag a rectangle on the map, or click for one of 4 x 4 tiles.' : 'Drag on the map to paint it. Hold Alt to wipe it away.';
    $('fx-say').textContent = area() ? SAY[E.kind] : SF.surface(E.kind).say;
    $('fx-more').textContent = area() ? `Nobody sees an area in a battle, so give it a picture too: its card has a button for that.${several() ? ` It counts only in ${battle()}.` : ''}`
      : pictureOf(E.kind) === undefined ? 'This map has no picture of it.' : 'The picture of the ground stays as it is.';
    $('fx-both').hidden = $('fx-sizerow').hidden = area();
    $('fx-both').textContent = pictureOf(E.kind) === undefined ? 'Take one from another map' : 'Paint its picture too';
  }
  panel();
}
// what the picture in hand does, in the card of the brush and of Fill
export function renderActs(stamp, filling) {
  $('tl-actsrow').hidden = $('tl-actsay').hidden = !stamp;
  $('tl-target').hidden = !(filling && target);
  if (!stamp) return;
  const k = SF.pictureKinds(TL.T.stamp.cell, TL.cellsX()), all = k && [...new Set(k)].sort((a, b) => b - a).map(SF.surface);
  $('tl-actsay').textContent = !TL.T.acts ? 'Only the picture changes.' : !all ? 'This map never uses this picture, so what the ground does stays as it is.'
    : `${all.map((s, n) => (n ? s.name.toLowerCase() : s.name)).join(' and ')}. ${all[0].say}`;
}

// ---- the panel ----
let html = '';
function panel() {
  const m = script(), list = It.items().filter(o => o.k === 'ea');
  const now = (m && several() ? `<div class="field"><label for="fx-battle">Areas in</label><select id="fx-battle">${store.msn.battles.map(b =>
    `<option value="${b.mode}"${b.mode === store.msn.mode ? ' selected' : ''}>${BATTLE_NAMES[b.name]}</option>`).join('')}</select></div>` : '')
    + list.map(o => `<button type="button" class="item${It.isSelected(o) ? ' on' : ''}" data-item="ea${o.i}"><span class="pics">${glyph(o.kind, 20)}</span><b>${It.AREAS[o.kind].name}</b><small>${amount(m, o.i)}${o.w / 8} x ${o.h / 8} tiles</small></button>`).join('');
  if (now === html) return;
  $('fx-list').innerHTML = html = now;
}
const zoneOf = (m, i) => m.records[It.areaAt(i)[0]];
function amount(m, i) {
  const r = zoneOf(m, i);
  return r.mode === 3 ? '' : `${Math.abs(r.strength)} health a second, `;
}

// ---- an area's card ----
export function areaCard(F, i) {
  const m = script(), [ri, k] = It.areaAt(i), r = m.records[ri], z = r.zones[k], kind = SE.zoneKind(r);
  const set = fn => { change(q => { fn(q.records[ri], q.records[ri].zones[k]); }); };
  const every = !(r.units && r.units.length) && !(r.props && r.props.length) && (!r.teams || r.teams.length >= 4), n = ofType(m, 3).findIndex(x => x.ri === ri);
  const notes = [!r.enabled ? 'Off until a rule switches it on.' : '', !every ? 'It works on some units or teams only.' : '', SE.usedZone(m, n) ? 'A rule of this battle uses it.' : '',
    r.zones.length > 1 ? `One of ${r.zones.length} areas that change together.` : '', several() ? `Only in ${battle()}.` : ''].filter(Boolean);
  F.innerHTML = `<div class="chips" role="group" aria-label="What it does">${Object.entries(It.AREAS).map(([id, a]) => `<button type="button" data-kind="${id}" aria-pressed="${id === kind}">${a.name}</button>`).join('')}</div>
    <p>${SAY[kind]}</p>
    ${kind === 'freezes' ? field('Temperature', `<input id="if-eat" type="number" step="5" value="${r.strength}" aria-label="Temperature"> <small>-80 freezes</small>`)
    : field('Health a second', step('if-eah', Math.abs(r.strength), 1, 1, 'Health a second')) + (kind === 'hurts' ? `<p class="hint">A buddy has ${HEALTH}: gone after about ${Math.ceil(HEALTH / Math.max(1, -r.strength))} seconds inside.</p>` : '')}
    ${field('Size', `<input id="if-eaw" class="short" type="number" min="0.5" max="63" step="0.5" value="${z[2] / 2}" aria-label="Width"> x <input id="if-ead" class="short" type="number" min="0.5" max="63" step="0.5" value="${z[3] / 2}" aria-label="Depth"> <small>tiles</small>`)}
    <p class="hint">${['Nobody sees it in a battle.', ...notes].join(' ')}</p>
    <button type="button" class="pill" id="if-eapic">Give it a picture</button>`;
  F.querySelectorAll('[data-kind]').forEach(b => { b.onclick = () => b.dataset.kind !== kind && set(q => {
    q.mode = b.dataset.kind === 'freezes' ? 3 : 2;
    q.strength = q.mode === 3 ? -80 : (b.dataset.kind === 'heals' ? 1 : -1) * (kind === 'freezes' ? 5 : Math.abs(r.strength) || 5);
  }); });
  if ($('if-eat')) $('if-eat').onchange = e => set(q => { q.strength = Math.round(+e.target.value) || 0; });
  if ($('if-eah')) $('if-eah').onchange = e => set(q => { q.strength = (kind === 'heals' ? 1 : -1) * Math.max(1, Math.min(999, Math.round(+e.target.value) || 1)); });
  $('if-eaw').onchange = $('if-ead').onchange = () => set((q, a) => {      // its north-west corner stays
    const of = id => Math.max(1, Math.min(MAP.h - 1, Math.round(+$(id).value * 2) || 1)), h = Math.min(of('if-ead'), a[1] + a[3]);
    a[1] += a[3] - h; a[3] = h; a[2] = Math.min(of('if-eaw'), MAP.h - a[0]);
  });
  $('if-eapic').onclick = () => {
    const o = It.items().find(q => q.k === 'ea' && q.i === i);
    take('fill');
    target = { i, x: o.x, z: o.z, w: o.w, h: o.h, entry: store.entry };
    store.emit('stamp');
  };
  return { title: It.items().find(o => o.k === 'ea' && o.i === i).lbl };
}

export function wire() {
  $('gb-effect').addEventListener('change', e => {
    if (e.target.name !== 'fx') return;
    E.kind = /^\d/.test(e.target.value) ? +e.target.value : e.target.value;
    store.emit('stamp');
  });
  $('fx-size').oninput = e => { E.size = Math.round(e.target.value * 2); $('fx-sizev').textContent = e.target.value; };
  $('fx-both').onclick = () => {      // the brush, with this map's picture of it
    const cell = pictureOf(E.kind);
    if (cell !== undefined) Object.assign(TL.T.stamp, { cell, autoClut: true });
    take('paint');
    if (cell === undefined) $('gb-more').querySelector('details').open = true;      // tiles from other maps
  };
  $('fx-open').onclick = () => take('effect');
  $('fx-list').onchange = e => { if (e.target.id === 'fx-battle') store.loadMission(+e.target.value); };
  $('tl-acts').onchange = e => { TL.T.acts = e.target.checked; store.emit('stamp'); };
  $('tl-target').onclick = () => {
    const t = target;
    TL.fillRect(t.x / 8 - t.w / 16, t.z / 8 - t.h / 16, (t.x + t.w / 2 - 0.1) / 8, (t.z + t.h / 2 - 0.1) / 8);
    take('move');
    store.apply(() => It.setSelection([{ k: 'ea', i: t.i }]), 'select');
  };
  store.onChange(what => { if (target && (what === 'level' || what === 'mission' || what === 'undo' || store.tool !== 'tiles')) target = null; });
}
// the right-click menu's: takes the kind of ground that is there
export function pick(wx, wz) {
  if (store.ed.pth) E.kind = store.ed.pth[Math.min(MAP.h - 1, wz / 4 | 0) * MAP.h + Math.min(MAP.h - 1, wx / 4 | 0)] & 15;
  if (!SF.SURFACES.some(s => s.id === E.kind)) E.kind = 0;
}
