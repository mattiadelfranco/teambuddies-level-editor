// The ground: the bar under the map with its tools (move, shape, paint, copy) and what the one in hand can be set to;
// the part of the map to keep (Ground section); and the grid of where computer players walk (Advanced).
import { store } from './store.js';
import { brush } from './terrain.js';
import * as TL from './tiles.js';
import * as IM from './atlasimport.js';
import * as AI from './aiwalk.js';
import * as PAREA from './playarea.js';

const $ = id => document.getElementById(id);

// the bar: tool is store.tool, mode the brush's (terrain.js) or the paint's (tiles.js)
const TOOLS = [
  ['', [
    { id: 'move', tool: 'select', label: 'Move', tip: 'Move the map, or click things (V)', icon: 'M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5' }]],
  ['Shape', [
    { id: 'raise', tool: 'height', label: 'Raise', how: 'Drag on the map to raise it. Hold Alt to lower.', icon: 'M3 20h18M5 16c3 0 4-5 7-5s4 5 7 5M12 8V3M9.5 5.5L12 3l2.5 2.5' },
    { id: 'lower', tool: 'height', label: 'Lower', how: 'Drag on the map to lower it. Hold Alt to raise.', icon: 'M3 20h18M5 11c3 0 4 5 7 5s4-5 7-5M12 3v5M9.5 5.5L12 8l2.5-2.5' },
    { id: 'flatten', tool: 'height', label: 'Flatten', how: 'Drag: everything becomes as high as where you start.', icon: 'M3 14h18M3 19h18M12 3v7M9 7.5l3 2.5 3-2.5' },
    { id: 'smooth', tool: 'height', label: 'Smooth', how: 'Drag over steps and bumps to soften them.', icon: 'M3 16c4 0 5-8 9-8s5 8 9 8M3 20h18' },
    { id: 'set', tool: 'height', label: 'Height', name: 'Set a height', how: 'Drag: everything gets the height written here.', icon: 'M3 20h18M7 20v-9h10v9M20 4v7M18.5 4h3M18.5 11h3' }]],
  ['Paint', [
    { id: 'paint', tool: 'tiles', label: 'Brush', how: 'Drag on the map to paint with this tile. Alt + click takes a tile from the map.', icon: 'M20 4l-9 9M11 13c-3-1-5 1-5 3.5S4.5 20 3 20c4 1.5 9 .5 9-4z' },
    { id: 'fill', tool: 'tiles', label: 'Fill', name: 'Fill an area', how: 'Drag a rectangle: it fills with this tile.', icon: 'M4 4h16v16H4zM4 12l8-8M4 20L20 4M12 20l8-8' },
    { id: 'pick', tool: 'tiles', label: 'Pick', name: 'Pick a tile from the map', how: 'Click the map: you paint with the tile that is there.', icon: 'M14 6l4 4M12 8l4 4-8 8H4v-4zM15 5l2-2 4 4-2 2' },
    { id: 'shade', tool: 'tiles', label: 'Darken', how: 'Drag on the map to make it darker. Hold Alt for lighter.', icon: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18M12 8h7M12 12h9M12 16h7' }]],
  ['Copy', [
    { id: 'copy', tool: 'tiles', label: 'Copy', name: 'Copy an area', how: 'Drag a rectangle around the part to copy, ground shape included.', icon: 'M9 9h11v11H9zM5 15H4V4h11v1' },
    { id: 'paste', tool: 'tiles', label: 'Paste', how: 'Click where the copy goes, as many times as you like.', icon: 'M8 5H5v15h14V5h-3M9 3h6v4H9zM9 12h6M9 16h6' },
    { id: 'clone', tool: 'tiles', label: 'Copy brush', name: 'Copy as you paint', how: '', icon: 'M8 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM16 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8M8 15v4h2M16 9V5h-2' }]],
];
const ALL = TOOLS.flatMap(([, list]) => list);
const inHand = () => (store.tool === 'height' ? brush.mode : store.tool === 'tiles' ? TL.T.mode : 'move');
let shown = false, tiles = false;      // the bar; the tiles above it

export function setTool(t) {
  if (store.tool === t) return;
  const flat = store.view.mode === '2d';
  store.apply(s => {
    s.tool = t;
    s.view.layers.hm = t === 'height' && flat;      // from above, only colours show the shape
    s.view.layers.pth = t === 'ai';
    if (t !== 'select') { s.sel = null; s.group = []; }
  }, 'tool');
  store.emit('layers');
  if (t === 'ai' && !store.ed.pth) store.say('This map has no such grid.');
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
  const now = inHand(), stamp = now === 'paint' || now === 'fill', out = [], tool = id => ({ label: ALL.find(t => t.id === id).name || ALL.find(t => t.id === id).label, run: () => take(id) });
  if (now !== 'move') out.push({ label: now === 'paste' ? 'Stop pasting' : 'Put the tool down', run: () => take('move') });
  if (stamp) out.push({ label: 'Turn the tile', run: rotStamp }, { label: 'Flip the tile', run: mirStamp });
  if (out.length) out.push('-');
  if (TL.T.clip) out.push({ label: 'Paste here', run: () => { take('paste'); TL.pasteRegion(wx / 8, wz / 8); } });
  out.push({ label: 'Paint with this tile', run: () => { TL.readTile(wx / 8, wz / 8); take('paint'); } });
  out.push({ label: 'Use this height elsewhere', run: () => {
    brush.value = store.hm[Math.round(wz / 8) * 65 + Math.round(wx / 8)];
    $('br-value').value = brush.value;
    take('set');
  } }, '-');
  return out.concat(['raise', 'lower', 'flatten', 'smooth', 'copy'].filter(t => t !== now).map(tool));
}
export function show(on) { shown = on; if (!on) dropArea(); setTool('select'); }

export function render() {
  const t = store.tool, now = inHand(), m = t === 'tiles' ? now : '', stamp = m === 'paint' || m === 'fill';
  $('groundbar').hidden = !shown;
  $('gb-tools').querySelectorAll('button').forEach(b => {
    b.setAttribute('aria-pressed', b.dataset.gt === now);
    if (b.dataset.gt === 'paste') { b.disabled = !TL.T.clip; b.title = TL.T.clip ? 'Paste' : 'Copy an area first'; }
  });
  const has = ALL.find(x => x.id === now);
  $('gb-opts').hidden = t !== 'height' && t !== 'tiles';
  $('gb-how').textContent = m === 'clone' ? TL.T.cloneSrc ? 'Now drag where to paint the copy.' : 'Click the place to copy from.' : has.how || '';
  $('gb-shape').hidden = t !== 'height';
  $('br-strow').hidden = now === 'set';
  $('br-valrow').hidden = now !== 'set';
  $('gb-paint').hidden = m === '' || m === 'pick' || m === 'copy';
  $('gb-stamp').hidden = !stamp;
  $('tl-sizerow').hidden = !(m === 'paint' || m === 'shade' || m === 'clone');
  $('tl-again').hidden = m !== 'clone' || !TL.T.cloneSrc;
  $('tl-relrow').hidden = m !== 'paste';
  $('gb-tiles').hidden = !(stamp && tiles || IM.pickActive());
  $('pl-open').setAttribute('aria-expanded', !$('gb-tiles').hidden);
  $('ly-hm').checked = store.view.layers.hm;
  $('ai-tools').hidden = t !== 'ai';
  $('ai-open').textContent = t === 'ai' ? 'Done' : 'Show and change it';
  $('ai-open').classList.toggle('main', t === 'ai');
}

// ---- palette ----
function rotStamp() { TL.T.stamp.orient = (TL.T.stamp.orient & 4) | ((TL.T.stamp.orient + 1) & 3); store.emit('stamp'); }
function mirStamp() { TL.T.stamp.orient ^= 4; store.emit('stamp'); }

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
  const cx = TL.cellsX(), rows = TL.T.atlas.h >> 6;
  const cvp = $('pl-atlas');
  cvp.width = cx * 32; cvp.height = rows * 32;
  const x = cvp.getContext('2d');
  const clutSel = +($('pl-clut').value || -1);
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 64;
  for (let cell = 0; cell < cx * rows; cell++) {
    const clut = clutSel < 0 ? TL.autoClutFor(cell) : clutSel;
    tmp.getContext('2d').putImageData(TL.renderCell(cell, clut, 0), 0, 0);
    x.imageSmoothingEnabled = false;
    x.drawImage(tmp, (cell % cx) * 32, (cell / cx | 0) * 32, 32, 32);
  }
  // highlight the selected cell
  x.strokeStyle = '#fff'; x.lineWidth = 2;
  x.strokeRect((TL.T.stamp.cell % cx) * 32 + 1, (TL.T.stamp.cell / cx | 0) * 32 + 1, 30, 30);
  IM.drawOverlay(x);          // free/used markers while picking an import target
  drawStamp();
}

export function drawStamp() {
  if (!TL.T.atlas) return;
  const im = TL.renderCell(TL.T.stamp.cell, TL.stampClut(), TL.T.stamp.orient);
  const tmp = document.createElement('canvas'), x = $('pl-stamp').getContext('2d');
  tmp.width = tmp.height = 64;
  tmp.getContext('2d').putImageData(im, 0, 0);
  x.imageSmoothingEnabled = false;
  x.clearRect(0, 0, 48, 48);
  x.drawImage(tmp, 0, 0, 48, 48);
  $('pl-info').textContent = `Tile ${TL.T.stamp.cell}, colour set ${TL.stampClut()}${TL.T.stamp.autoClut ? ' (automatic)' : ''}`;
}

function initPalette() {
  $('pl-atlas').onclick = e => {
    const r = $('pl-atlas').getBoundingClientRect();
    const cx = TL.cellsX();
    const cell = Math.floor((e.clientY - r.top) / r.height * (TL.T.atlas.h >> 6)) * cx
               + Math.floor((e.clientX - r.left) / r.width * cx);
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
  $('tl-size').oninput = e => { TL.T.size = +e.target.value; $('tl-sizev').textContent = e.target.value; };
  $('tl-rel').onchange = e => { TL.T.rel = e.target.checked; };
  $('tl-again').onclick = () => { TL.T.cloneSrc = null; store.emit('stamp'); };
  $('pl-open').onclick = () => { tiles = !tiles; render(); };
  $('gb-tiles-x').onclick = () => { tiles = false; if (IM.pickActive()) IM.cancelPick(); render(); };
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
  $('gb-tools').innerHTML = TOOLS.map(([name, list]) => `<div class="gb-set" role="group"${name ? ` aria-label="${name}"` : ''}>${
    list.map(t => `<button data-gt="${t.id}" title="${t.tip || t.name || t.label}"><svg class="ic" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="${t.icon}"/></svg>${t.label}</button>`).join('')}</div>`).join('');
  $('gb-tools').onclick = e => {      // the tool in hand, clicked again, is put down
    const b = e.target.closest('[data-gt]');
    if (b) take(b.dataset.gt === inHand() ? 'move' : b.dataset.gt);
  };
  new ResizeObserver(() => $('viewport').style.setProperty('--bar', $('gb-tools').offsetHeight + 'px')).observe($('gb-tools'));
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
    if (what === 'stamp' || what === 'atlas' || what === 'palette') drawPalette();
    render();
  });
}
function dropArea() {
  if (PAREA.PA.drawing || PAREA.PA.rect) { PAREA.PA.drawing = false; PAREA.PA.rect = null; store.emit('playarea'); }
}
