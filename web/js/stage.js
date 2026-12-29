// The map on the page, whichever view shows it: which one is on, going to a place, and what a click on a thing does.
import { store } from './store.js';
import * as It from './items.js';
import * as P from './placing.js';
import * as V2 from './view2d.js';
import * as V3 from './view3d.js';
import { selectTeam, teamOf } from './card.js';
import { snappedBy } from './grid.js';

const $ = id => document.getElementById(id);
export const is3d = () => store.view.mode === '3d';

export function setMode(mode) {
  if (mode === '3d' && !V3.ready()) mode = '2d';      // no WebGL here
  store.view.mode = mode;
  try { localStorage.tbView = mode; } catch (e) {}
  document.body.dataset.view = mode;
  $('cv2d').hidden = mode !== '2d';
  $('cv3d').hidden = mode !== '3d';
  $('minimap').hidden = mode !== '3d';
  $('ghost').hidden = true;
  V3.show3d(mode === '3d');
  for (const k of ['2d', '3d']) { $('v' + k).classList.toggle('on', mode === k); $('v' + k).setAttribute('aria-pressed', mode === k); }
  store.emit('view');
}

// the map moved so that this place (canvas world) is in sight, clear of the card beside it
export const look = (x, z) => (is3d() ? V3.look(x / 8, z / 8) : V2.look(x, z));
export const turn = by => (is3d() ? V3.turnBy(by * Math.PI / 4) : V2.turnBy(by * 90));
export const zoom = by => (is3d() ? V3.zoomBy(by > 0 ? 1 / 1.35 : 1.35) : V2.zoomBy(by > 0 ? 1.35 : 1 / 1.35));
export const whole = () => (is3d() ? V3.whole() : V2.whole());

// the switch at this place of the ground. It is part of the ground's picture, so it answers in every section: selecting it
// opens the one it is in (ui.js)
let openSwitch = () => {};
export const onSwitch = fn => { openSwitch = fn; };
export const switchAt = (wx, wz) => It.items().find(o => o.k === 'sw' && Math.abs(o.x - wx) <= o.w / 2 + 1 && Math.abs(o.z - wz) <= o.h / 2 + 1);

// ---- pressing a thing: it is selected at once, and a drag from there moves what is selected ----
// what the views need to start a drag; null when the press only added it to the selection or left it out
export function press(it, shift) {
  if (shift) { store.apply(() => It.toggleSelected(it), 'select'); return null; }
  const was = It.isSelected(it);
  if (!was) select(it);
  return { it, was, start: It.selectionStart(), moved: false };
}
export function select(it) {
  if (it.k === 'sw' && !It.shown().some(o => o.k === 'sw')) openSwitch();
  if (it.k === 's0') selectTeam(it.i);
  else store.apply(() => It.setSelection([it]), 'select');
}
export function moving(d, dx, dz) {
  if (!d.moved) { d.moved = true; store.beginGesture(); document.body.classList.add('dragging'); }
  store.apply(() => It.moveSelectionBy(d.start, ...snappedBy(d.it, dx, dz, d.start.some(s => It.onWholeTiles(s.it.k)))));
}
export function release(d) {
  document.body.classList.remove('dragging');
  if (d.moved) { store.endGesture(); store.emit('moved'); return; }
  if (d.was && It.selection().length > 1 && !(d.it.k === 's0' && teamOf() === d.it.i)) select(d.it);      // one of several clicked: only that one
  else store.emit('again');
}

// the smallest area that hurts, heals or freezes this place is in
export const areaUnder = (wx, wz) => It.shown().filter(o => o.k === 'ea' && Math.abs(o.x - wx) <= o.w / 2 && Math.abs(o.z - wz) <= o.h / 2).sort((a, b) => a.w * a.h - b.w * b.h)[0];

// a click on the ground: the area or crate zone whose square it is in, else nothing is selected any more
export function clickGround(wx, wz) {
  const zone = It.shown().filter(o => o.k === 'cz' && Math.abs(o.x - wx) <= 32 && Math.abs(o.z - wz) <= 32)
    .sort((a, b) => Math.hypot(a.x - wx, a.z - wz) - Math.hypot(b.x - wx, b.z - wz))[0] || areaUnder(wx, wz);
  if (zone && !It.isSelected(zone)) { select(zone); return; }
  if (store.sel) store.apply(() => It.clearSelection(), 'select');
  if (!store.view.coords) return;
  const s = `level ${store.entry}, tile ${(wx / 8).toFixed(2)}, ${(wz / 8).toFixed(2)}`;
  if (navigator.clipboard) navigator.clipboard.writeText(s).catch(() => {});
  store.say('Copied: ' + s);
}
export function boxed(n) { if (!n) store.say('Nothing in that rectangle.'); }      // else the card says how many
export function showCoords(wx, wz) {
  const el = $('st-pos');
  el.hidden = !store.view.coords;
  if (!el.hidden) el.textContent = `Tile ${(wx / 8).toFixed(2)}, ${(wz / 8).toFixed(2)}   Height ${It.heightAt(wx / 8, wz / 8).toFixed(1)}`;
}
export const placing = () => !!P.armed;
