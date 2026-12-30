// The grid over the ground: whether it is shown, where its lines are and what lands on them. Its lines are counted from
// the middle of the map, so that they fall the same way on every side of it whatever the map's size. How it is drawn is in
// gridlines.js.
import { store } from './store.js';
import { map } from './size.js';

const $ = id => document.getElementById(id);
export const EVERY = 8;      // tiles from a strong line to the next
const TILE = 8, HALF = 4;    // in the world's units

// what a line is: 0 one of every tile, 1 a strong one, 2 the middle of the map
export const rank = i => (i === map.m ? 2 : (i - map.m) % EVERY ? 0 : 1);
// how much a line shows, 0 to 1, by the size of a tile on the screen (CSS pixels): from afar the thin ones would be a haze
// (with the grid hidden only the middle shows, while the map repeats around it: symmetry.js)
export const strength = (r, tilePx) => (r === 2 ? 1 : !store.view.grid ? 0 : Math.max(0, Math.min(1, ((r ? EVERY : 1) * tilePx - 4) / 6)));

export const shows = () => store.view.grid || store.view.symmetry !== 'off';
export const snaps = () => store.view.grid && store.view.snap;
// The place a thing put at canvas world (wx, wz) takes: on a line or in the middle of a tile. middle: for what stands only
// on whole tiles (a pad, a crate zone), how far its own middle is from a line.
export function snapped(wx, wz, middle) {
  if (!snaps()) return [wx, wz];
  return [wx, wz].map(v => (middle === undefined ? Math.round(v / HALF) * HALF : Math.round((v - middle) / TILE) * TILE + middle));
}
// How far a drag by (dx, dz) moves what is dragged: the thing held (it) lands on the grid and the others keep their places
// around it. whole: a pad or a crate zone is among them, so all of them move by whole tiles.
export function snappedBy(it, dx, dz, whole) {
  if (!snaps()) return [dx, dz];
  if (whole) return [dx, dz].map(v => Math.round(v / TILE) * TILE);
  const [x, z] = snapped(it.x + dx, it.z + dz);
  return [x - it.x, z - it.z];
}

const kept = (name, was) => { try { return localStorage[name] ? localStorage[name] === 'on' : was; } catch (e) { return was; } };
const keep = (name, on) => { try { localStorage[name] = on ? 'on' : 'off'; } catch (e) {} };
function show() {
  const v = store.view;
  $('grid-on').checked = v.grid;
  $('grid-more').hidden = !v.grid;
  $('grid-snap').checked = v.snap;
}
function set(what) {
  store.apply(s => { Object.assign(s.view, what); }, 'view');
  keep('tbGrid', store.view.grid);
  keep('tbSnap', store.view.snap);
  show();
}
export const toggle = () => set({ grid: !store.view.grid });
export function wire() {
  store.view.grid = kept('tbGrid', false);
  store.view.snap = kept('tbSnap', true);
  $('grid-on').onchange = e => set({ grid: e.target.checked });
  $('grid-snap').onchange = e => set({ snap: e.target.checked });
  show();
}
