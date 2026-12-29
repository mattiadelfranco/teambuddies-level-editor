// Cross-level atlas import: browse any level's atlas cells and copy one
// (64x64 4bpp pixels + its CLUT) into the current level's TIM. The engine
// only sees the level's own atlas, so art from other levels must be baked
// into this level's TIM first — that is what /api/import_cell does (CLUT is
// reused if byte-identical, else appended; vanilla counts range 60..160).
// Imports are immediate server-side writes (mods/<entry>/*.TIM): they are
// NOT part of undo/redo, but harmless until a tile actually uses the cell.
import { store } from './store.js';
import { api, b64u8 } from './api.js';
import * as TL from './tiles.js';
import * as SF from './surface.js';
import { HD, picturesOf } from './hdground.js';
import * as OP from './ownpictures.js';
import { mapName } from './statics.js';
import { map as MAP } from './size.js';

const $ = id => document.getElementById(id);

const IM = {
  entry: null,        // source level currently shown, null = none
  atlas: null,        // decoded source atlas {w,h,idx,cluts}
  info: null,         // /api/tileinfo of the source (cellClut for "auto")
  hd: null,           // the HD pictures of its cells, while the map is an HD one
  cell: -1,           // selected source cell
  pick: null,         // {anim:Set} while choosing a destination cell
};
export const pickActive = () => !!IM.pick;

const { ACROSS } = TL;
function srcClut() {
  const sel = +($('im-clut').value || -1);
  if (sel >= 0) return sel;
  const c = IM.info && IM.info.cellClut[IM.cell];
  return c === undefined ? 0 : c;
}

// plain orient-0 preview of a cell (v-flip, same look as the main palette)
function cellImage(A, cell, clutIdx) {
  if (IM.hd && IM.hd[cell] && +($('im-clut').value || -1) < 0) return IM.hd[cell];
  const cu = (cell % (A.w >> 6)) * 64, cv = (cell / (A.w >> 6) | 0) * 64;
  const cl = A.cluts[Math.min(clutIdx, A.cluts.length - 1)];
  const im = new ImageData(64, 64);
  for (let y = 0; y < 64; y++) {
    const sv = 63 - y;
    for (let x = 0; x < 64; x++) {
      const c = cl[A.idx[(cv + sv) * A.w + cu + x]];
      const k = (y * 64 + x) * 4;
      im.data[k] = c[0]; im.data[k + 1] = c[1]; im.data[k + 2] = c[2]; im.data[k + 3] = c[3];
    }
  }
  return im;
}

async function loadSrc(entry) {
  IM.entry = IM.atlas = IM.info = IM.hd = null; IM.cell = -1;
  $('im-go').disabled = true;
  if (!entry) { drawSrc(); return; }
  const [a, info] = await Promise.all([
    fetch('/api/atlas/' + entry).then(r => r.json()),
    fetch('/api/tileinfo/' + entry).then(r => r.json()),
  ]);
  IM.atlas = TL.decodeAtlas(a);
  IM.info = info;
  IM.entry = entry;
  const sel = $('im-clut'), n = IM.atlas.cluts.length;
  sel.innerHTML = '<option value="-1">automatic</option>'
    + Array.from({ length: n }, (_, i) => `<option value="${i}">${i}</option>`).join('');
  drawSrc();
  await drawInHd();
}
async function drawInHd() {      // the originals show until the HD ones are there
  const of = IM.atlas;
  if (!of || IM.hd || !HD.ready) return;
  const hd = await picturesOf(Array.from({ length: TL.cellsFilled(of) }, (_, cell) => TL.record(cell, IM.info.cellClut[cell] || 0, 0, of.w >> 6)), of);
  if (of !== IM.atlas) return;
  IM.hd = hd;
  drawSrc();
}

function drawSrc() {
  const cv = $('im-atlas'), show = !!IM.atlas;
  cv.style.display = show ? '' : 'none';
  $('im-ctl').style.display = show ? '' : 'none';
  if (!show) return;
  const cells = TL.cellsFilled(IM.atlas);
  cv.width = ACROSS * 32; cv.height = Math.ceil(cells / ACROSS) * 32;
  const x = cv.getContext('2d');
  const clutSel = +($('im-clut').value || -1);
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 64;
  for (let cell = 0; cell < cells; cell++) {
    const clut = clutSel >= 0 ? clutSel
      : (IM.info.cellClut[cell] === undefined ? 0 : IM.info.cellClut[cell]);
    tmp.getContext('2d').putImageData(cellImage(IM.atlas, cell, clut), 0, 0);
    x.imageSmoothingEnabled = !!IM.hd;
    x.drawImage(tmp, (cell % ACROSS) * 32, (cell / ACROSS | 0) * 32, 32, 32);
  }
  if (IM.cell >= 0) {
    x.strokeStyle = '#fff'; x.lineWidth = 2;
    x.strokeRect((IM.cell % ACROSS) * 32 + 1, (IM.cell / ACROSS | 0) * 32 + 1, 30, 30);
    const tmp2 = $('im-prev');
    tmp2.getContext('2d').putImageData(cellImage(IM.atlas, IM.cell, srcClut()), 0, 0);
  }
}

// ---- destination pick over the main palette ----
function liveCellCounts() {
  // counts from the LIVE tile array (includes unsaved paints)
  const cols = TL.cellsX(), tl = store.ed.tiles;
  const dv = new DataView(tl.buffer, tl.byteOffset);
  const m = new Map();
  for (let i = 0; i < MAP.n * MAP.n; i++) {
    const cell = ((tl[i * 28 + 2] >> 6) * cols) + (dv.getUint16(i * 28, true) >> 6);
    m.set(cell, (m.get(cell) || 0) + 1);
  }
  return m;
}

const isOwn = cell => OP.list().some(p => p.cell === cell);      // a texture of the map's maker: it keeps its place

async function startPick() {
  if (IM.pick) return cancelPick();
  const info = await (await fetch('/api/tileinfo/' + store.entry)).json();
  IM.pick = { anim: new Set(info.cellAnim) };
  $('im-go').textContent = 'Cancel';
  store.emit('palette');
}

export function cancelPick() {
  if (!IM.pick) return;
  IM.pick = null;
  $('im-go').textContent = 'Take this tile…';
  store.emit('palette');
}

// overlay painted by drawPalette (ground.js), with `across` tiles in a row, while picking a destination
export function drawOverlay(x, across) {
  if (!IM.pick) return;
  const cols = TL.cellsX(), rows = TL.T.atlas.h >> 6;
  const counts = liveCellCounts();
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 11px sans-serif';
  for (let cell = 0; cell < cols * rows; cell++) {
    const px = (cell % across) * 32, py = (cell / across | 0) * 32;
    const n = counts.get(cell) || 0, anim = IM.pick.anim.has(cell), own = isOwn(cell);
    if (!n && !anim && !own) {
      x.strokeStyle = '#2ed573'; x.lineWidth = 2;
      x.strokeRect(px + 1, py + 1, 30, 30);
    } else {
      x.fillStyle = 'rgba(0,0,0,.55)';
      x.fillRect(px, py, 32, 32);
      x.fillStyle = anim ? '#ff6b6b' : '#dfe6e9';
      x.fillText(anim ? '⚡' : own ? '★' : String(n), px + 16, py + 16);
    }
  }
}

export async function pickDst(cell) {
  if (!IM.pick || IM.cell < 0) return;
  if (isOwn(cell)) return store.say('That place has one of your textures. Choose another, or remove the texture first.');
  const n = liveCellCounts().get(cell) || 0;
  const anim = IM.pick.anim.has(cell);
  const msg = anim ? 'This tile is part of something that moves, like water. Replacing it spoils that. This can’t be undone. Replace it?'
    : n ? `${n} places of the map use this tile and would all change. This can’t be undone. Replace it?` : null;
  if (msg && !confirm(msg)) return;
  const body = { dst: store.entry, src: IM.entry, srcCell: IM.cell,
                 srcClut: srcClut(), dstCell: cell };
  let r, does = null;      // what the ground under it does on its own map
  try {
    const l = await api.level(IM.entry);
    if (l.pth) does = SF.learn(b64u8(l.tiles), b64u8(l.pth), IM.atlas.w >> 6).get(IM.cell);
    r = await api.importCell(body);
  } catch (e) { r = { err: e.message }; }
  if (r.err) { store.say('⚠ The tile was not taken: ' + r.err); return; }
  IM.pick = null;
  $('im-go').textContent = 'Take this tile…';
  TL.T.entry = null;                       // force a fresh /api/atlas fetch
  await TL.loadAtlas(store.entry);
  SF.take(cell, does);
  TL.T.stamp.cell = cell;
  TL.T.stamp.autoClut = true;              // auto resolves to the imported CLUT
  if (n || anim) store.emit('tiles-restored');   // cell was visible: repaint ground
  store.emit('atlas');
  store.say('The tile is yours now: paint with it.' + (r.nCluts > 160 ? ' ⚠ This map has more colours than any of the game’s: try it before you share it.' : ''));
}

export function initImport() {
  $('im-level').innerHTML = '<option value="">Choose a map</option>'
    + store.cat.levels.map(l => `<option value="${l.entry}">${mapName(l.entry - 512)}</option>`).join('');
  $('im-level').onchange = e => loadSrc(e.target.value)
    .catch(err => store.say('⚠ That didn’t work: ' + err.message));
  $('im-clut').onchange = drawSrc;
  $('im-atlas').onclick = e => {
    const r = $('im-atlas').getBoundingClientRect();
    const cell = Math.floor((e.clientY - r.top) / r.height * $('im-atlas').height / 32) * ACROSS + Math.floor((e.clientX - r.left) / r.width * ACROSS);
    if (cell >= TL.cellsFilled(IM.atlas)) return;
    IM.cell = cell;
    $('im-go').disabled = false;
    drawSrc();
  };
  $('im-go').onclick = () => startPick()
    .catch(err => store.say('⚠ That didn’t work: ' + err.message));
  store.onChange(what => {
    if (what === 'level') cancelPick();
    if (what === 'look') { if (!HD.on) { IM.hd = null; drawSrc(); } else drawInHd(); }
  });
}
