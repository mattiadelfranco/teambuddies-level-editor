// The map maker's own textures: any image, painted on the ground like the map's other tiles (tools/tb_pictures.py keeps them in
// the map). Each is a tile of the atlas, in sixteen colours, and an image that the HD look shows in its place, as the game does.
// Here are the panel in the brush's card and what hdground.js draws of them.
import { store } from './store.js';
import { api } from './api.js';
import * as TL from './tiles.js';
import * as SF from './surface.js';
import { map as MAP } from './size.js';

const $ = id => document.getElementById(id);
const el = (tag, more = {}, ...inside) => { const e = Object.assign(document.createElement(tag), more); e.append(...inside); return e; };
const SIDE = 512;                    // dots of the image that is sent: tb_pictures.py keeps no more
const MOST_FILE = 40 << 20;
export const GROUNDS = { plain: 0, lava: 4, poison: 7, water: 3, ice: 1, snow: 2, mud: 5 };      // as in the map -> surface.js
const EDGES = {
  soft: ['Blend in', 'The ground beside comes in with a wavy edge. Good for grass, sand and rock.'],
  straight: ['Straight', 'It fills its squares up to the edge. Good for floors and roads.'],
};

export const list = () => (store.lvl && store.lvl.pictures) || [];
const sent = () => `/api/ground_picture/${store.entry}/`;
const at = cell => list().find(p => p.cell === cell);
export const inHand = () => at(TL.T.stamp.cell);

// the squares of the map that show the tile, saved or not
function squaresOf(cell) {
  const tl = store.ed.tiles, across = TL.cellsX(), all = [];
  for (let i = 0; i < MAP.n * MAP.n; i++) if (SF.look(tl, i * 28, across).cell === cell) all.push(i);
  return all;
}

// ---- what the ground does where one is painted ----
let known = [];
function learn() {
  known.forEach(cell => SF.leave(cell));
  known = list().map(p => { SF.take(p.cell, Array(4).fill(GROUNDS[p.ground])); return p.cell; });
}

// ---- changing them: at once on the map's own files, as the tiles taken from other maps ----
let busy = '', wrong = '';
const show = () => store.emit('stamp');
async function ask(body, doing) {
  const entry = store.entry;
  busy = doing; wrong = '';
  show();
  try {
    const r = await api.groundPicture({ entry, ...body });
    if (entry !== store.entry) return null;
    const were = TL.cellsX();
    store.lvl.pictures = r.pictures;
    if (body.do !== 'change') await TL.loadAtlas(entry, true);
    SF.renumber(were, TL.cellsX());
    learn();
    return r;
  } catch (e) {
    wrong = e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.';
    return null;
  } finally { busy = ''; show(); }
}

// the middle of an image, as wide as high, as a PNG
async function squarePng(file) {
  if (file.size > MOST_FILE) throw new Error(`The file is bigger than ${MOST_FILE >> 20} MB. Choose a smaller picture.`);
  let image;
  try { image = await createImageBitmap(file); } catch (e) { throw new Error('This file isn’t a picture the page can read. Choose a PNG, JPG or WebP.'); }
  const whole = Math.min(image.width, image.height), side = Math.min(whole, SIDE), c = el('canvas', { width: side, height: side }), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(image, (image.width - whole) / 2, (image.height - whole) / 2, whole, whole, 0, 0, side, side);
  return c.toDataURL('image/png').split(',')[1];
}
const nameOf = file => file.name.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'My texture';

async function chosen(file, insteadOf) {
  if (!file) return;
  let png;
  try { png = await squarePng(file); } catch (e) { wrong = e.message; return show(); }
  const line = insteadOf ? { name: insteadOf.name, ground: insteadOf.ground, edges: insteadOf.edges } : { name: nameOf(file), ground: 'plain', edges: 'soft' };
  const r = await ask({ do: 'add', png, line, insteadOf: insteadOf && insteadOf.id }, insteadOf ? 'Changing the picture…' : 'Adding your texture…');
  if (!r) return;
  take(list().find(p => p.id === r.id));
  store.emit('tiles-restored');
  store.emit('atlas');
  store.say(insteadOf ? 'The squares painted with it show the new picture.' : `“${line.name}” is in your hand: drag on the map to paint with it.`);
}
function take(p) {
  Object.assign(TL.T.stamp, { cell: p.cell, autoClut: true });
  wrong = '';
  show();
}
async function change(p, line) {
  if (!await ask({ do: 'change', id: p.id, line }, 'Saving…') || !line.ground) return;
  const squares = store.ed.pth ? squaresOf(p.cell) : [], kind = GROUNDS[line.ground];
  if (!squares.length) return;
  store.beginGesture();
  for (const i of squares) for (let q = 0; q < 4; q++) SF.put(SF.cellOf(i, q), kind);
  SF.done();
  store.endGesture();
  store.say(`The ground changed on the ${squares.length === 1 ? 'square' : squares.length + ' squares'} painted with it too.`, 'undo');
}
async function remove(p) {
  const n = squaresOf(p.cell).length;
  if (n) {
    wrong = `${n === 1 ? 'One square of the map shows' : n + ' squares of the map show'} it. Paint something else there first, then remove it.`;
    return show();
  }
  if (!await ask({ do: 'remove', id: p.id }, 'Removing…')) return;
  const across = TL.cellsX();      // no step back brings its squares, which would have nothing to show
  store.forget(s => s.entry === store.entry && Array.from({ length: s.tiles.length / 28 }, (_, i) => i).some(i => SF.look(s.tiles, i * 28, across).cell === p.cell));
  if (TL.T.stamp.cell === p.cell) TL.T.stamp.cell = 0;
  store.emit('atlas');
  store.say(`“${p.name}” is no longer among your textures.`);
}

// ---- the panel ----
const fileButton = (text, cls, then) => {
  const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/*', disabled: !!busy });
  input.onchange = () => then(input.files[0]);
  return el('label', { className: cls }, text, input);
};
function settings(p) {
  const name = el('input', { type: 'text', id: 'op-name', maxLength: 40, value: p.name });
  name.onchange = () => change(p, { name: name.value });
  const ground = el('select', { id: 'op-ground' }, ...Object.entries(GROUNDS).map(([key, id]) => el('option', { value: key, textContent: SF.surface(id).name, selected: key === p.ground })));
  ground.onchange = () => change(p, { ground: ground.value });
  const edges = el('div', { className: 'chips' }, ...Object.entries(EDGES).map(([key, [label]]) => {
    const b = el('button', { type: 'button', textContent: label, onclick: () => key !== p.edges && change(p, { edges: key }) });
    b.setAttribute('aria-pressed', key === p.edges);
    return b;
  }));
  edges.setAttribute('role', 'group');
  edges.setAttribute('aria-label', 'Edges');
  return el('fieldset', { id: 'op-set', disabled: !!busy },
    el('div', { className: 'field' }, el('label', { htmlFor: 'op-name', textContent: 'Name' }), name),
    el('div', { className: 'field' }, el('label', { htmlFor: 'op-ground', textContent: 'What it is' }), ground),
    el('p', { className: 'hint', textContent: SF.surface(GROUNDS[p.ground]).say }),
    el('div', { className: 'field' }, el('label', { textContent: 'Edges' }), edges),
    el('p', { className: 'hint', textContent: EDGES[p.edges][1] }),
    el('div', { className: 'op-do' },
      fileButton('Change picture', 'link', file => chosen(file, p)),
      el('button', { type: 'button', className: 'link', textContent: 'Remove', onclick: () => remove(p) })));
}
let drawn = '';
export function render() {
  if (!store.lvl || !store.ed) return;
  const now = inHand(), all = list(), key = JSON.stringify([store.entry, all, now && now.id, busy, wrong, !!TL.T.look]);
  if (key === drawn) return;
  drawn = key;
  const focus = document.activeElement && $('op-box').contains(document.activeElement) && document.activeElement.id;
  $('op-box').replaceChildren(
    el('h4', { textContent: 'Your textures' }),
    ...(all.length ? [] : [el('p', { className: 'hint', textContent: 'Any picture of yours, as ground. It goes with the map: everybody who plays it sees it.' })]),
    el('div', { className: 'op-all' }, ...all.map(p => {
      const b = el('button', { type: 'button', title: p.name, onclick: () => take(p) }, el('img', { src: sent() + p.id, alt: '', draggable: false }));
      b.setAttribute('aria-label', p.name);
      b.setAttribute('aria-pressed', p === now);
      return b;
    })),
    fileButton(busy || 'Add your texture', 'add' + (busy ? ' off' : ''), file => chosen(file)),
    ...(wrong ? [el('p', { className: 'zc-warn', role: 'alert', textContent: wrong })] : []),
    ...(now ? [settings(now)] : []),
    ...(now && !TL.T.look ? [el('p', { className: 'hint', textContent: 'Here you see it in sixteen colours. In the game it has all of them.' })] : []));
  if (focus && $(focus)) $(focus).focus();
}
store.onChange(what => { if (what === 'level') { wrong = busy = ''; learn(); } });

// ---- in the HD look ----
// {rec: the tile's record, im: its image as the tile lies, so many dots a side, soft} of each
export async function images(side) {
  const all = await Promise.all(list().map(async p => {
    try {
      const image = await createImageBitmap(await (await fetch(sent() + p.id)).blob()), x = el('canvas', { width: side, height: side }).getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(image, 0, 0, side, side);
      return { rec: TL.record(p.cell, p.colours, 0), im: x.getImageData(0, 0, side, side), id: p.id };
    } catch (e) { console.error('the texture ' + p.name, e); return null; }
  }));
  return all.filter(Boolean);
}
export const isSoft = id => list().some(p => p.id === id && p.edges === 'soft');

// How far inside the picture a place of the map is, above 0 where it covers the ground: the same line as the game's
// (game/hd/ground/hd_blended_edge.cpp). others: the squares beside, [columns, rows] away, that show something else
const LINE = 0.13, WAVES = 0.09;
const wave = (x, z) => Math.sin(5.3 * x + 1.7 * Math.sin(3.1 * z)) * 0.5 + Math.sin(4.7 * z + 1.9 * Math.sin(2.9 * x)) * 0.5;
export function inside(column, row, along, down, others) {
  const off = (v, k) => Math.max(k - v, v - k - 1, 0);
  let far = 2;
  for (const [x, z] of others) far = Math.min(far, Math.hypot(off(along, x), off(down, z)));
  return far - LINE - WAVES * wave(column + along, row + down);
}
// the image on a square of the map, see-through up to that line. turn: which corner of it each corner of the square shows
export function edged(im, turn, column, row, others) {
  const n = im.width, out = new ImageData(n, n), from = new Uint32Array(im.data.buffer), to = new Uint32Array(out.data.buffer);
  const [a, b, c] = turn.map(q => [(q & 1) * (n - 1), (q >> 1) * (n - 1)]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = a[0] + (x * (b[0] - a[0]) + y * (c[0] - a[0])) / (n - 1), v = a[1] + (x * (b[1] - a[1]) + y * (c[1] - a[1])) / (n - 1);
    to[y * n + x] = from[Math.round(v) * n + Math.round(u)];
    out.data[(y * n + x) * 4 + 3] = 255 * Math.max(0, Math.min(1, 0.5 + n * inside(column, row, (x + 0.5) / n, (y + 0.5) / n, others)));
  }
  return out;
}
