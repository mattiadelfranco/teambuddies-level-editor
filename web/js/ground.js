// The Ground section: the brushes for its shape, the tiles to paint it with, the part of the map to keep; and the grid of
// where computer players walk (Advanced).
import { store } from './store.js';
import { brush } from './terrain.js';
import * as TL from './tiles.js';
import * as IM from './atlasimport.js';
import * as AI from './aiwalk.js';
import * as PAREA from './playarea.js';

const $ = id => document.getElementById(id);
export let tool = 'height';       // the one the section opens with

export function setTool(t) {
  if (t === 'height' || t === 'tiles') tool = t;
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

export function render() {
  const t = store.tool;
  $('gr-tool').querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.tool === tool); b.setAttribute('aria-pressed', b.dataset.tool === tool); });
  $('gr-lead').textContent = tool === 'height' ? 'Drag on the map to change its shape. Hold Alt to do the opposite.' : 'Paint the map with its own tiles: grass, sand, roads.';
  $('gr-shape').hidden = tool !== 'height';
  $('gr-paint').hidden = tool !== 'tiles';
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
  $('tl-modes').onclick = e => {
    const b = e.target.closest('[data-tm]');
    if (!b) return;
    TL.T.mode = b.dataset.tm;
    if (TL.T.mode !== 'clone') TL.T.cloneSrc = null;
    syncPaint();
  };
  $('tl-size').oninput = e => { TL.T.size = +e.target.value; $('tl-sizev').textContent = e.target.value; };
  $('tl-rel').onchange = e => { TL.T.rel = e.target.checked; };
  syncPaint();
}
const HOW = {
  paint: 'Choose a tile below, then drag on the map.', fill: 'Drag a rectangle on the map to fill it with the tile below.',
  pick: 'Click the map to take the tile that is there.', clone: 'Click where to copy from, then drag where to paint.',
  shade: 'Drag on the map to make it darker. Hold Alt for lighter.', copy: 'Drag a rectangle around the part to copy, ground shape included.',
  paste: 'Click where the copied part goes.',
};
function syncPaint() {
  const m = TL.T.mode;
  $('tl-modes').querySelectorAll('[data-tm]').forEach(b => { b.classList.toggle('on', b.dataset.tm === m); b.setAttribute('aria-pressed', b.dataset.tm === m); });
  $('tl-how').textContent = HOW[m];
  $('tl-relrow').hidden = m !== 'copy' && m !== 'paste';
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
  $('gr-tool').onclick = e => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); };
  modes($('br-modes'), 'bm', m => { brush.mode = m; $('br-valrow').hidden = m !== 'set'; });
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
  $('pa-draw').onclick = () => { PAREA.PA.drawing = !PAREA.PA.drawing; PAREA.PA.rect = null; store.emit('playarea'); };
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
export function leave() {
  if (PAREA.PA.drawing || PAREA.PA.rect) { PAREA.PA.drawing = false; PAREA.PA.rect = null; store.emit('playarea'); }
}
