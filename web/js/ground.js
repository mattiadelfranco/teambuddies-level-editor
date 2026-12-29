// The ground: the bar at the right of the map with its tools (move, shape, paint, copy) and, beside the one in
// hand, what it can be set to;
// the part of the map to keep (Ground section); and the grid of where computer players walk (Advanced).
import { store } from './store.js';
import { brush } from './terrain.js';
import * as TL from './tiles.js';
import * as IM from './atlasimport.js';
import * as OP from './ownpictures.js';
import * as AI from './aiwalk.js';
import * as PAREA from './playarea.js';
import * as FX from './effects.js';
import { kinds, surface } from './surface.js';
import { map as MAP } from './size.js';
import { HD } from './hdground.js';

const $ = id => document.getElementById(id);

// the bar: tool is store.tool, mode the brush's (terrain.js) or the paint's (tiles.js)
const TOOLS = [
  ['', [
    { id: 'move', tool: 'select', label: 'Move the map', how: 'Drag to move over the map. Click a thing to change it.', body: '', icon: 'M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5' }]],
  ['Shape', [
    { id: 'raise', tool: 'height', label: 'Raise', how: 'Drag on the map to raise it. Hold Alt to lower.', body: 'M2.5 20.5c4.5 0 5-7 9.5-7s5 7 9.5 7z', icon: 'M12 10V3M8.5 6.5L12 3l3.5 3.5' },
    { id: 'lower', tool: 'height', label: 'Lower', how: 'Drag on the map to lower it. Hold Alt to raise.', body: 'M2.5 12.5h3.5c3 0 3 6 6 6s3-6 6-6h3.5v8h-19z', icon: 'M12 3v9.5M8.5 9L12 12.5 15.5 9' },
    { id: 'flatten', tool: 'height', label: 'Flatten', how: 'Drag: everything becomes as high as where you start.', body: 'M2.5 15.5h19v5h-19z', icon: 'M12 3v8.5M8.5 8L12 11.5 15.5 8M2.5 15.5h19' },
    { id: 'smooth', tool: 'height', label: 'Smooth', how: 'Drag over steps and bumps to soften them.', body: 'M2.5 20.5v-4c5 0 5-6 9.5-6s4.5 6 9.5 6v4z', icon: 'M2.5 11.5c5 0 5-6 9.5-6s4.5 6 9.5 6' },
    { id: 'set', tool: 'height', label: 'Set a height', how: 'Drag: everything gets the height written here.', body: 'M2.5 20.5v-10h11v10z', icon: 'M2.5 10.5h11M18.5 10.5v10M16.5 10.5h4M16.5 20.5h4' }]],
  ['Paint', [
    { id: 'paint', tool: 'tiles', label: 'Brush', how: 'Drag on the map to paint with the tile you chose. Alt + click takes a tile from the map.', body: 'M10.5 13.5c-3-.5-4.5 1-4.5 3S4.5 20 3 20.5c4 1.5 9.5 .5 9.5-4.5z', icon: 'M20.5 3.5l-8.5 9-1.5 1 2 2.5 1-1.5 8-10z' },
    { id: 'fill', tool: 'tiles', label: 'Fill an area', how: 'Drag a rectangle: it fills with the tile you chose.', body: 'M4 4h16v16H4z', icon: 'M4 4h16v16H4zM4 12.5L12.5 4M4 20L20 4M11.5 20l8.5-8.5' },
    { id: 'pick', tool: 'tiles', label: 'Pick a tile', how: 'Click the map: you paint with the tile that is there.', body: 'M12.5 8.5l3 3L8 19H5v-3z', icon: 'M11 7l6 6M12.5 8.5L5 16v3h3l7.5-7.5M14 8l3.5-3.5a1.8 1.8 0 0 1 2.5 2.5L16.5 10.5' },
    { id: 'shade', tool: 'tiles', label: 'Darken', how: 'Drag on the map to make it darker. Hold Alt for lighter.', body: 'M12 3.5a8.5 8.5 0 0 1 0 17z', icon: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 3.5v17' }]],
  ['Effect', [
    { id: 'effect', tool: 'effect', label: 'What the ground does', how: 'Burn, slide, slow down, hurt, heal or freeze who walks there.', body: 'M12 2.5c.5 4 6 6.5 6 12a6 6 0 0 1-12 0c0-3 1.5-4.5 2.5-5.5.3 1.5 1 2.3 1.8 2.5-.3-3.5.2-6.5 1.7-9z', icon: 'M12 2.5c.5 4 6 6.5 6 12a6 6 0 0 1-12 0c0-3 1.5-4.5 2.5-5.5.3 1.5 1 2.3 1.8 2.5-.3-3.5.2-6.5 1.7-9z' }]],
  ['Copy', [
    { id: 'copy', tool: 'tiles', label: 'Copy an area', how: 'Drag a rectangle around the part to copy, with its shape and what it does.', body: 'M9 9h11.5v11.5H9z', icon: 'M9 9h11.5v11.5H9zM5.5 15H3.5V3.5H15v2' },
    { id: 'paste', tool: 'tiles', label: 'Paste', how: 'Click where the copy goes, as many times as you like. R turns it.', body: 'M8.5 11h7v6h-7z', icon: 'M8.5 5H5v15.5h14V5h-3.5M8.5 3h7v4h-7z' },
    { id: 'clone', tool: 'tiles', label: 'Copy as you paint', how: 'Click a place, then drag somewhere else: its tiles are copied there.', body: 'M12.5 12.5h8v8h-8z', icon: 'M3.5 3.5h8v8h-8zM12.5 12.5h8v8h-8zM7.5 14.5V18H10M8.5 16.5L10 18l-1.5 1.5' }]],
];
const ALL = TOOLS.flatMap(([, list]) => list);
const inHand = () => (store.tool === 'height' ? brush.mode : store.tool === 'tiles' ? TL.T.mode : store.tool === 'effect' ? 'effect' : 'move');
let shown = false;

export function setTool(t) {
  if (store.tool === t) return;
  const flat = store.view.mode === '2d';
  store.apply(s => {
    s.tool = t;
    s.view.layers.hm = t === 'height' && flat;      // from above, only colours show the shape
    s.view.layers.pth = t === 'ai';
    s.view.layers.kinds = t === 'effect';
    if (t !== 'select') { s.sel = null; s.group = []; }
  }, 'tool');
  store.emit('layers');
  if ((t === 'ai' || t === 'effect') && !store.ed.pth) store.say('This map has no such grid.');
}
// takes a tool of the bar; 'shape' and 'paint': the last one used of those
export function take(id) {
  const t = ALL.find(x => x.id === (id === 'shape' ? brush.mode : id));
  if (IM.pickActive()) IM.cancelPick();
  dropArea();
  if (t.tool === 'height') brush.mode = t.id;
  if (t.tool === 'tiles') {
    if (t.id === 'clone' || TL.T.mode === 'clone') TL.T.cloneSrc = null;
    TL.T.mode = t.id;
  }
  setTool(t.tool);
  store.emit('stamp');
}
// the right-click menu while the bar is there: what can be done at that place, then the tools (null: no bar)
export function menu(wx, wz) {
  if (!shown) return null;
  const now = inHand(), stamp = now === 'paint' || now === 'fill', out = [], tool = id => ({ label: ALL.find(t => t.id === id).label, run: () => take(id) });
  if (now !== 'move') out.push({ label: now === 'paste' ? 'Stop pasting' : 'Put the tool down', run: () => take('move') });
  if (stamp) out.push({ label: 'Turn the tile', run: rotStamp }, { label: 'Flip the tile', run: mirStamp });
  if (now === 'paste') out.push({ label: 'Turn the copy', run: turn });
  if (out.length) out.push('-');
  if (TL.T.clip) out.push({ label: 'Paste here', run: () => { take('paste'); TL.pasteRegion(wx / 8, wz / 8); } });
  out.push({ label: 'Paint with this tile', run: () => { TL.readTile(wx / 8, wz / 8); take('paint'); } });
  if (store.ed.pth) out.push({ label: `Change what it does (${surface(kinds((wz / 8 | 0) * MAP.n + (wx / 8 | 0))[0]).name.toLowerCase()})`, run: () => { FX.pick(wx, wz); take('effect'); } });
  out.push({ label: 'Use this height elsewhere', run: () => {
    brush.value = store.hm[Math.round(wz / 8) * MAP.c + Math.round(wx / 8)];
    $('br-value').value = brush.value;
    take('set');
  } }, '-');
  return out.concat(['raise', 'lower', 'flatten', 'smooth', 'copy'].filter(t => t !== now).map(tool));
}
export function show(on) { shown = on; if (!on) dropArea(); setTool('select'); }

export function render() {
  const t = store.tool, now = inHand(), m = t === 'tiles' ? now : '', stamp = m === 'paint' || m === 'fill';
  $('groundbar').hidden = !shown;
  let held = null;
  $('gb-tools').querySelectorAll('button').forEach(b => {
    const on = b.dataset.gt === now;
    if (on) held = b;
    b.setAttribute('aria-pressed', on);
    if (b.dataset.gt === 'paste') { b.disabled = !TL.T.clip; }
  });
  const has = ALL.find(x => x.id === now), pick = IM.pickActive(), tile = stamp || pick;
  $('gb-card').hidden = !['height', 'tiles', 'effect'].includes(t);
  $('gb-effect').hidden = t !== 'effect';
  $('gb-name').textContent = has.label;
  $('gb-how').textContent = pick ? 'Click the tile the new one takes the place of. Green ones are free.'
    : m === 'clone' ? TL.T.cloneSrc ? 'Now drag where to paint the copy.' : 'Click the place to copy from.'
    : (has.how || '') + (m === 'shade' && store.ed && HD.on ? ' It shows with the original graphics only.' : '');
  $('gb-shape').hidden = t !== 'height';
  $('br-strow').hidden = $('br-snaprow').hidden = now === 'set';
  $('br-valrow').hidden = now !== 'set';
  $('gb-tiles').hidden = $('gb-more').hidden = !tile;
  $('gb-stamp').hidden = $('op-box').hidden = pick;
  if (tile) OP.render();
  FX.render();
  FX.renderActs(stamp && !pick, now === 'fill');
  $('tl-sizerow').hidden = pick || !(m === 'paint' || m === 'shade' || m === 'clone');
  $('tl-again').hidden = m !== 'clone' || !TL.T.cloneSrc;
  $('tl-relrow').hidden = $('tl-turnrow').hidden = m !== 'paste';
  const clip = TL.T.clip, there = clip && clip.from === store.entry;
  $('tl-thingrow').hidden = m !== 'paste';
  $('tl-things').disabled = !there || !clip.things.length;
  $('tl-things').checked = TL.T.things && !$('tl-things').disabled;
  $('tl-thinghow').textContent = !there ? 'Only on the map you copied from.' : !clip.things.length ? 'There is nothing on this copy.'
    : `${clip.things.length} here: scenery, turrets, animals, crate zones, items. Not teams or paths.`;
  $('tl-turned').textContent = TL.T.clip && TL.T.clip.turns ? `Turned ${TL.T.clip.turns * 90}°` : 'Not turned';
  if (!$('gb-card').hidden && held) beside(held);
  $('ly-hm').checked = store.view.layers.hm;
  $('ai-tools').hidden = t !== 'ai';
  $('ai-open').textContent = t === 'ai' ? 'Done' : 'Show and change it';
  $('ai-open').classList.toggle('main', t === 'ai');
}

// the card stands beside its tool, as far as there is room
function beside(b) {
  const bar = $('groundbar'), card = $('gb-card'), mid = b.getBoundingClientRect().top - bar.getBoundingClientRect().top + b.offsetHeight / 2;
  card.style.top = Math.max(0, Math.min(bar.clientHeight - card.offsetHeight, mid - 24)) + 'px';
}

// ---- palette ----
const { ACROSS } = TL;
function rotStamp() { TL.T.stamp.orient = (TL.T.stamp.orient & 4) | ((TL.T.stamp.orient + 1) & 3); store.emit('stamp'); }
// what is in hand, a quarter turn on: the copy to paste, or the tile to paint with
export function turn() {
  const now = inHand();
  if (now === 'paint' || now === 'fill') rotStamp();
  if (now !== 'paste' || !TL.T.clip) return;
  TL.T.clip = TL.turnedCopy(TL.T.clip);
  store.emit('stamp');
}
function mirStamp() { TL.T.stamp.orient ^= 4; store.emit('stamp'); }

const shownCells = () => (IM.pickActive() ? TL.cellsX() * (TL.T.atlas.h >> 6) : TL.cellsFilled(TL.T.atlas));      // free ones too while a place for a tile is chosen
export function drawPalette() {
  if (!TL.T.atlas) return;
  // keep the CLUT dropdown in sync with this level's atlas
  const n = TL.T.atlas.cluts.length, selEl = $('pl-clut');
  if (selEl.options.length !== n + 1) {
    const cur = selEl.value;
    selEl.innerHTML = '<option value="-1">automatic</option>'
      + Array.from({ length: n }, (_, i) => `<option value="${i}">${i}</option>`).join('');
    selEl.value = [...selEl.options].some(o => o.value === cur) ? cur : '-1';
  }
  const cells = shownCells();
  const cvp = $('pl-atlas');
  cvp.width = ACROSS * 32; cvp.height = Math.ceil(cells / ACROSS) * 32;
  const x = cvp.getContext('2d');
  const clutSel = +($('pl-clut').value || -1);
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 64;
  for (let cell = 0; cell < cells; cell++) {
    const clut = clutSel < 0 ? TL.autoClutFor(cell) : clutSel;
    tmp.getContext('2d').putImageData(TL.tileImage(cell, clut, 0), 0, 0);
    x.imageSmoothingEnabled = !!TL.T.look;
    x.drawImage(tmp, (cell % ACROSS) * 32, (cell / ACROSS | 0) * 32, 32, 32);
  }
  // highlight the selected cell
  x.strokeStyle = '#fff'; x.lineWidth = 2;
  x.strokeRect((TL.T.stamp.cell % ACROSS) * 32 + 1, (TL.T.stamp.cell / ACROSS | 0) * 32 + 1, 30, 30);
  IM.drawOverlay(x, ACROSS);          // free/used markers while picking an import target
  drawStamp();
}

export function drawStamp() {
  if (!TL.T.atlas) return;
  const im = TL.tileImage(TL.T.stamp.cell, TL.stampClut(), TL.T.stamp.orient);
  const tmp = document.createElement('canvas'), x = $('pl-stamp').getContext('2d');
  tmp.width = tmp.height = 64;
  tmp.getContext('2d').putImageData(im, 0, 0);
  x.imageSmoothingEnabled = !!TL.T.look;
  x.clearRect(0, 0, 48, 48);
  x.drawImage(tmp, 0, 0, 48, 48);
  $('pl-info').textContent = `Tile ${TL.T.stamp.cell}, colour set ${TL.stampClut()}${TL.T.stamp.autoClut ? ' (automatic)' : ''}`;
}

function initPalette() {
  $('pl-atlas').onclick = e => {
    const r = $('pl-atlas').getBoundingClientRect();
    const cell = Math.floor((e.clientY - r.top) / r.height * $('pl-atlas').height / 32) * ACROSS + Math.floor((e.clientX - r.left) / r.width * ACROSS);
    if (cell < 0 || cell >= shownCells()) return;
    if (IM.pickActive()) return IM.pickDst(cell);   // import destination pick
    TL.T.stamp.cell = cell;
    const clutSel = +($('pl-clut').value || -1);
    TL.T.stamp.autoClut = clutSel < 0;
    if (clutSel >= 0) TL.T.stamp.clut = clutSel;
    store.emit('stamp');
  };
  IM.initImport();
  $('pl-clut').onchange = () => {
    const v = +$('pl-clut').value;
    TL.T.stamp.autoClut = v < 0;
    if (v >= 0) TL.T.stamp.clut = v;
    drawPalette();
    store.emit('stamp');
  };
  $('pl-rot').onclick = rotStamp;
  $('pl-mir').onclick = mirStamp;
  $('tl-turn').onclick = turn;
  $('tl-things').onchange = e => { TL.T.things = e.target.checked; store.emit('stamp'); };
  $('tl-size').oninput = e => { TL.T.size = +e.target.value; $('tl-sizev').textContent = e.target.value; };
  $('tl-rel').onchange = e => { TL.T.rel = e.target.checked; };
  $('tl-again').onclick = () => { TL.T.cloneSrc = null; store.emit('stamp'); };
}
const modes = (box, attr, set) => {
  box.onclick = e => {
    const b = e.target.closest(`[data-${attr}]`);
    if (!b) return;
    box.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    set(b.dataset[attr]);
  };
};

export function wire() {
  $('gb-tools').innerHTML = TOOLS.map(([name, list]) => `<div class="gb-set" role="group"${name ? ` aria-label="${name}"` : ''}>${name ? `<span aria-hidden="true">${name}</span>` : ''}${
    list.map(t => `<button data-gt="${t.id}" aria-label="${t.label}"><svg class="ic" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path class="ic-body" d="${t.body}"/><path d="${t.icon}"/></svg></button>`).join('')}</div>`).join('');
  $('gb-tools').onclick = e => {      // the tool in hand, clicked again, is put down
    const b = e.target.closest('[data-gt]');
    if (b) take(b.dataset.gt === inHand() ? 'move' : b.dataset.gt);
  };
  // what a tool does, under the pointer
  const say = $('gb-say'), tell = e => {
    const b = e.target.closest('[data-gt]'), t = b && ALL.find(x => x.id === b.dataset.gt);
    say.hidden = !t || t.id !== 'move' && t.id === inHand();      // the one in hand has its card
    if (say.hidden) return;
    say.replaceChildren(Object.assign(document.createElement('b'), { textContent: t.label }), b.disabled ? 'Copy an area first.' : t.how);
    say.style.top = b.getBoundingClientRect().top - $('groundbar').getBoundingClientRect().top + b.offsetHeight / 2 + 'px';
  };
  for (const on of ['mouseover', 'focusin', 'click']) $('gb-tools').addEventListener(on, tell);
  for (const off of ['mouseleave', 'focusout']) $('gb-tools').addEventListener(off, () => { say.hidden = true; });
  $('gb-x').onclick = () => take('move');
  new ResizeObserver(render).observe($('groundbar'));
  $('gb-more').addEventListener('toggle', render, true);
  // out of the way while a tool works on the map
  for (const c of [$('cv2d'), $('cv3d')]) c.addEventListener('mousedown', () => $('groundbar').classList.add('busy'));
  addEventListener('mouseup', () => $('groundbar').classList.remove('busy'));
  $('br-radius').oninput = e => { brush.radius = +e.target.value; $('br-radiusv').textContent = e.target.value; };
  $('br-strength').oninput = e => { brush.strength = +e.target.value; $('br-strengthv').textContent = e.target.value; };
  $('br-value').onchange = e => { brush.value = +e.target.value | 0; };
  $('br-snap').onchange = e => { brush.snap4 = e.target.checked; };
  $('ly-hm').onchange = e => store.apply(s => { s.view.layers.hm = e.target.checked; }, 'layers');
  initPalette();

  // the part of the map to keep (playarea.js)
  const sync = () => {
    const r = PAREA.PA.rect;
    $('pa-size').textContent = PAREA.PA.drawing ? 'Drag a rectangle on the map.' : r ? `${r[2] - r[0]} x ${r[3] - r[1]} tiles` : '';
    $('pa-more').hidden = !r || PAREA.PA.drawing;
    $('pa-apply').disabled = !r;
    $('pa-draw').textContent = PAREA.PA.drawing ? 'Cancel' : r ? 'Draw it again' : 'Draw the part to keep';
  };
  $('pa-draw').onclick = () => { setTool('select'); PAREA.PA.drawing = !PAREA.PA.drawing; PAREA.PA.rect = null; store.emit('playarea'); };
  $('pa-border').onchange = e => { PAREA.PA.border = e.target.value; };
  $('pa-centre').onchange = e => { PAREA.PA.centre = e.target.checked; };
  $('pa-apply').onclick = () => {
    try { store.say(PAREA.apply(), 'undo'); } catch (e) { store.say('⚠ ' + e.message); return; }
    PAREA.PA.rect = null;
    store.emit('playarea');
  };

  // where computer players walk (aiwalk.js)
  $('ai-open').onclick = () => setTool(store.tool === 'ai' ? 'select' : 'ai');
  modes($('ai-tools').querySelector('.chips'), 'am', m => { AI.A.mode = m; });
  $('ai-size').oninput = e => { AI.A.size = +e.target.value; $('ai-sizev').textContent = e.target.value; };
  $('ai-auto').onclick = () => {
    store.beginGesture();
    const n = AI.autoFromSlopes();
    store.endGesture();
    store.say(n ? 'Steep slopes blocked: they are red on the map.' : 'Every steep slope is already blocked.', n ? 'undo' : '');
  };

  store.onChange(what => {
    if (what === 'level') PAREA.PA.rect = null;
    if (what === 'level' || what === 'playarea') sync();
    if (what === 'stamp' || what === 'atlas' || what === 'palette' || what === 'look') drawPalette();
    render();
  });
}
function dropArea() {
  if (PAREA.PA.drawing || PAREA.PA.rect) { PAREA.PA.drawing = false; PAREA.PA.rect = null; store.emit('playarea'); }
}
