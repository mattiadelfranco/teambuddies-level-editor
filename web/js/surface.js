// What the ground does to who walks on it: the low half byte of the level's .PTH, 128 x 128 half-tiles (store.ed.pth), which
// the game reads under each unit (docs/FORMATS.md, "Ground types"). A tile's picture says nothing about it to the game:
// here is what each picture usually goes with, learned from the level itself, so that both can be painted at once.
import { store } from './store.js';
import { b64u8 } from './api.js';
import { BLOCKED } from './aiwalk.js';
import { map as MAP } from './size.js';

// col: on the map while the Effect tool is in hand; say: measured in the game (EU disc)
export const SURFACES = [
  { id: 0, name: 'Plain ground', col: null, say: 'Nothing happens to who walks here.' },
  { id: 4, name: 'Lava', col: [255, 70, 20], say: 'Kills who stays in for about 8 seconds. Computer players walk round it, unless it cuts the map in two: then they hop over.' },
  { id: 7, name: 'Poison', col: [176, 70, 255], say: 'The same as lava, for computer players too.' },
  { id: 3, name: 'Water', col: [40, 130, 255], say: 'Puts out the fire of who is burning. It does not slow anybody.' },
  { id: 1, name: 'Ice', col: [60, 235, 255], say: 'Slippery: slow to start and slow to stop.' },
  { id: 2, name: 'Snow or sand', col: [255, 255, 255], say: 'A bit slow to walk on.' },
  { id: 5, name: 'Mud', col: [150, 95, 40], say: 'Everybody walks at half the speed.' },
];
const OTHER = { name: 'Another kind', col: [255, 220, 60], say: 'A kind of ground hardly any map has.' };      // 6 and 8
export const surface = id => SURFACES.find(s => s.id === id) || OTHER;
export const burns = id => id === 4 || id === 7;

// ---- changing it ----
const STEEP = 16;      // tb_walls.py CLIFF, in the height map's units
function steep(i) {
  const x = (i % MAP.h) >> 1, z = (i / MAP.h | 0) >> 1, hm = store.ed.hm, h = [0, 1, MAP.c, MAP.c + 1].map(k => hm[z * MAP.c + x + k]);
  return Math.max(...h) - Math.min(...h) >= STEEP;
}
let changed = false;
// half-tile i becomes ground of kind id. Where the computer players are kept out (BLOCKED) the game takes the ground for
// plain, for everybody (ENG 800574DC): what is painted there opens it again, unless it is a cliff
export function put(i, id) {
  const g = store.ed.pth;
  if (!g) return;
  const now = g[i] & ~15 & (id && !steep(i) ? ~BLOCKED : 255) | id;
  if (g[i] === now) return;
  g[i] = now;
  changed = true;
}
// after some put(): the page and the save know
export function done() {
  if (changed) store.apply(s => { s.ed.pthTouched = true; }, 'pth');
  changed = false;
}

// what a byte of the grid does: nothing where the computer players are kept out
const does = v => (v & BLOCKED ? 0 : v & 15);
// the four half-tiles of a tile, by quarter: 0 north-west, 1 north-east, 2 south-west, 3 south-east
export const cellOf = (tile, q) => ((tile / MAP.n | 0) * 2 + (q >> 1)) * MAP.h + (tile % MAP.n) * 2 + (q & 1);
export const kinds = tile => [0, 1, 2, 3].map(q => (store.ed.pth ? store.ed.pth[cellOf(tile, q)] & 15 : 0));

// ---- what a picture goes with ----
// the cell of the atlas (cols cells wide) a tile's record shows, and which corner of it lies in each quarter of the tile
export function look(tl, off, cols) {
  const s8 = v => (v > 127 ? v - 256 : v), u = tl[off] | tl[off + 1] << 8, v = tl[off + 2], d = [3, 4, 5, 6].map(k => s8(tl[off + k]));
  return { cell: (v >> 6) * cols + (u >> 6), corner: [0, 1, 2, 3].map(q => {
    const x = q & 1, y = 1 - (q >> 1);      // the record starts from the south
    return ((v & 63) + x * d[1] + y * d[3] > 31 ? 2 : 0) + ((u & 63) + x * d[0] + y * d[2] > 31 ? 1 : 0);
  }) };
}
// cell of the atlas -> what is under each corner of it, by what most of the level's tiles have there
export function learn(tiles, pth, cols) {
  const votes = new Map();
  for (let i = 0; i < MAP.n * MAP.n; i++) {
    const p = look(tiles, i * 28, cols);
    if (!votes.has(p.cell)) votes.set(p.cell, [{}, {}, {}, {}]);
    p.corner.forEach((c, q) => { const v = votes.get(p.cell)[c], k = pth[cellOf(i, q)] & 15; v[k] = (v[k] || 0) + 1; });
  }
  const most = v => +Object.keys(v).reduce((a, b) => (v[b] > v[a] ? b : a));
  return new Map([...votes].map(([cell, v]) => [cell, v.map(most)]));
}
let known = new Map(), from = null;
let taken = new Map();        // the pictures taken from other maps, and the maker's own: 'entry cell' -> the same
export function pictureKinds(cell, cols) {
  const own = taken.get(store.entry + ' ' + cell);
  if (own) return own;
  if (from !== store.lvl) {
    from = store.lvl;
    known = from.pth ? learn(b64u8(from.tiles), b64u8(from.pth), cols) : new Map();
  }
  return known.get(cell) || null;
}
export const take = (cell, corners) => { if (corners) taken.set(store.entry + ' ' + cell, corners); };
export const leave = cell => taken.delete(store.entry + ' ' + cell);
// the atlas is `now` cells wide, and was `were`: a cell's number goes by it
export function renumber(were, now) {
  if (were === now) return;
  taken = new Map([...taken].map(([key, corners]) => {
    const [entry, cell] = key.split(' ');
    return [entry === store.entry ? `${entry} ${(cell / were | 0) * now + cell % were}` : key, corners];
  }));
  from = null;
}
// tile i gets the ground its picture goes with; one never seen before leaves it as it is
export function likePicture(i, cols) {
  const p = look(store.ed.tiles, i * 28, cols), k = pictureKinds(p.cell, cols);
  if (k) p.corner.forEach((c, q) => put(cellOf(i, q), k[c]));
}

// ---- on the map ----
// each kind in its colour with a line around it, on a canvas `size` wide; the views draw it while the tool is in hand
export function paint(x, size) {
  const g = store.ed && store.ed.pth, c = size / MAP.h, w = c / 4;
  if (!g) return;
  for (const alpha of [0.4, 1]) for (let i = 0; i < MAP.h * MAP.h; i++) {
    const id = does(g[i]);
    if (!id) continue;
    const px = i % MAP.h, pz = i / MAP.h | 0, at = (dx, dz) => (px + dx < 0 || px + dx >= MAP.h || pz + dz < 0 || pz + dz >= MAP.h ? id : does(g[i + dz * MAP.h + dx]));
    x.fillStyle = `rgba(${surface(id).col},${alpha})`;
    if (alpha < 1) { x.fillRect(px * c, pz * c, c, c); continue; }
    if (at(-1, 0) !== id) x.fillRect(px * c, pz * c, w, c);
    if (at(1, 0) !== id) x.fillRect((px + 1) * c - w, pz * c, w, c);
    if (at(0, -1) !== id) x.fillRect(px * c, pz * c, c, w);
    if (at(0, 1) !== id) x.fillRect(px * c, (pz + 1) * c - w, c, w);
  }
}
