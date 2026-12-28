// The level's own HD models (hd/<name>.tbht in its .tbmap, tools/tb_scene.py): a file's bytes turned into triangles and a picture
// for hdmodels.js to draw, once each, when it is first asked for. The record is described in the game's docs/TBWEAPONS_FORMAT.md
// ("hd_textured"); runtime/hd_textured.cpp reads it there, and what is drawn of it is the same here.
import { api } from './api.js';
import { store } from './store.js';
import { HULL, PHOTO, keepPicture } from './hdmodels.js';
import { makeSimpler } from './simpler.js';

const HEADER_BYTES = 48, POINT_BYTES = 14, MAGIC = 0x54484254 /* "TBHT" */, VERSION = 1, OUTLINE = 1;
const SHORT_CORNERS = 65536;       // up to so many points, a corner is two bytes
const SQUARE = 512;                // the game's units along a square of the ground, in which the record is
const VERTEX_BYTES = 36;           // hdmodels.js: place, normal, texture coordinates, colour
const INK = [14, 13, 13];          // the outline's colour

const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = Math.hypot(...a); return l > 1e-9 ? a.map(v => v / l) : [0, 0, 0]; };

// {verts, parts, lo, hi, png, repeats, shape: what simpler.js makes simpler} of a record; an error when it is not one. Its picture
// is still to be read
export function parse(buffer) {
  const d = new DataView(buffer);
  if (buffer.byteLength < HEADER_BYTES || d.getUint32(0, true) !== MAGIC || d.getUint16(4, true) !== VERSION) throw new Error('not a model');
  const outlined = (d.getUint16(6, true) & OUTLINE) !== 0, dimmest = d.getUint8(8), repeats = d.getUint8(9);
  const points = d.getUint32(12, true), corners = d.getUint32(16, true), pngBytes = d.getUint32(20, true);
  const cornerBytes = points <= SHORT_CORNERS ? 2 : 4, cornersAt = HEADER_BYTES + points * POINT_BYTES, pngAt = cornersAt + corners * cornerBytes;
  if (corners % 3 || pngAt + pngBytes !== buffer.byteLength) throw new Error('damaged');
  const lowest = [0, 1, 2].map(k => d.getFloat32(24 + 4 * k, true)), size = [0, 1, 2].map(k => d.getFloat32(36 + 4 * k, true));
  // the game's down is this view's up
  const placeOf = p => { const v = [0, 1, 2].map(k => (lowest[k] + size[k] * d.getUint16(p + 2 * k, true) / 65535) / SQUARE); return [v[0], 0 - v[1], v[2]]; };
  const order = new Uint32Array(corners);
  for (let i = 0; i < corners; i++) {
    order[i] = cornerBytes === 2 ? d.getUint16(cornersAt + i * 2, true) : d.getUint32(cornersAt + i * 4, true);
    if (order[i] >= points) throw new Error('damaged');
  }

  const verts = new ArrayBuffer(corners * (outlined ? 2 : 1) * VERTEX_BYTES), f = new Float32Array(verts), bytes = new Uint8Array(verts);
  const put = (n, place, normal, u, v, colour, light) => {
    f.set(place, n * 9); f.set(normal, n * 9 + 3); f[n * 9 + 6] = u; f[n * 9 + 7] = v;
    bytes.set(colour, n * VERTEX_BYTES + 32); bytes[n * VERTEX_BYTES + 35] = light;
  };
  const white = [255, 255, 255];
  for (let i = 0; i < corners; i++) {
    const p = HEADER_BYTES + order[i] * POINT_BYTES;
    const normal = [d.getInt8(p + 6) / 127, 0 - d.getInt8(p + 7) / 127, d.getInt8(p + 8) / 127];
    put(i, placeOf(p), normal, d.getInt16(p + 10, true) / 32767 * repeats, d.getInt16(p + 12, true) / 32767 * repeats, white, dimmest);
  }
  const box = [0, 0, 0, 0], parts = [{ kind: PHOTO, pic: null, first: 0, n: corners, box }];
  if (outlined) {
    outline(d, order, placeOf).forEach(([place, way], i) => put(corners + i, place, way, 0, 0, INK, 255));
    parts.push({ kind: HULL, pic: null, first: corners, n: corners, box });
  }
  const lo = [lowest[0], 0 - (lowest[1] + size[1]), lowest[2]].map(v => v / SQUARE), hi = lo.map((v, k) => v + size[k] / SQUARE);
  const places = new Float32Array(points * 3), pictures = new Int16Array(points * 2);
  for (let i = 0; i < points; i++) {
    const p = HEADER_BYTES + i * POINT_BYTES;
    for (let k = 0; k < 3; k++) places[i * 3 + k] = lowest[k] + size[k] * d.getUint16(p + 2 * k, true) / 65535;
    for (let k = 0; k < 2; k++) pictures[i * 2 + k] = d.getInt16(p + 10 + 2 * k, true);
  }
  return { verts, parts, lo, hi, png: new Uint8Array(buffer, pngAt, pngBytes), repeats, shape: { places, pictures, repeats, corners: order } };
}

// the way round hdmodels.js wants a HULL's faces: a triangle's second corner and its third change places
const turned = i => (i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i);

// Every corner's place and the way the outline grows there: the same for all faces that meet at a place, also where the picture or
// the light has a seam and the record has several points there. Each face counts by its angle at the place.
function outline(d, order, placeOf) {
  const joined = new Map(), number = new Uint32Array(order.length), places = [], ways = [];
  for (let i = 0; i < order.length; i++) {
    const p = HEADER_BYTES + order[i] * POINT_BYTES, key = (d.getUint16(p, true) * 65536 + d.getUint16(p + 2, true)) * 65536 + d.getUint16(p + 4, true);
    if (!joined.has(key)) { joined.set(key, places.length); places.push(placeOf(p)); ways.push([0, 0, 0]); }
    number[i] = joined.get(key);
  }
  for (let i = 0; i < order.length; i += 3) {
    const at = [0, 1, 2].map(k => places[number[i + k]]);
    const facing = unit(cross(minus(at[2], at[0]), minus(at[1], at[0])));      // the other way round than in the game: up is down there
    for (let k = 0; k < 3; k++) {
      const one = unit(minus(at[(k + 1) % 3], at[k])), other = unit(minus(at[(k + 2) % 3], at[k]));
      const angle = Math.acos(Math.max(-1, Math.min(1, dot(one, other)))), way = ways[number[i + k]];
      for (let c = 0; c < 3; c++) way[c] += facing[c] * angle;
    }
  }
  const unitWays = ways.map(unit);
  return Array.from(number, (_, i) => { const n = number[turned(i)]; return [places[n], unitWays[n]]; });
}

// the picture on a canvas whose sides are powers of two, which a graphics card needs to repeat it and to make it smaller
async function pictureOf(png) {
  const image = await createImageBitmap(new Blob([png], { type: 'image/png' }), { premultiplyAlpha: 'none' });
  const side = n => Math.min(2048, 2 ** Math.ceil(Math.log2(n))), canvas = document.createElement('canvas');
  canvas.width = side(image.width); canvas.height = side(image.height);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const models = new Map();      // by level and name: {mesh: what hdmodels.js draws, undefined while it is read, null: it can't be drawn; p: a promise of it}
export function model(name) {
  const key = 'own/' + store.entry + '/' + name;
  if (!models.has(key)) {
    const entry = { mesh: undefined, p: null };
    entry.p = (async () => {
      const m = parse(await api.sceneModel(store.entry, name)), canvas = await pictureOf(m.png);
      keepPicture(key, { w: canvas.width, h: canvas.height, canvas, repeats: m.repeats > 1 });
      m.parts[0].pic = key;
      const mesh = { key, how: 1, verts: m.verts, parts: m.parts, lo: m.lo, hi: m.hi, versions: [] };
      makeSimpler(mesh, m.shape, m.parts.length > 1, turned);
      return mesh;
    })().catch(e => { console.error('the model ' + name, e); return null; });
    entry.p.then(mesh => { entry.mesh = mesh; });
    models.set(key, entry);
  }
  return models.get(key);
}

// ---- the level's two lists ----
let looks = null, looksRev = -1;
// how an object of the level is seen, by its model's name: {model, size, turn, up}; undefined: as itself
export function standIn(raw) {
  if (!store.view.hd || !store.ed || !store.ed.scene) return undefined;
  if (looksRev !== store.rev) {
    looks = new Map(store.ed.scene.instead_of.map(o => [o.object.toUpperCase(), o]));
    looksRev = store.rev;
  }
  return looks.get((raw || '').toUpperCase());
}
