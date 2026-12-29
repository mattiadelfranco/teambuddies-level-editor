// The ground in the look of the game's HD version (BETA), for a map made for it: in both views, in the palette and under
// the pointer. One picture for each square, as in the original. hd.wasm (the game's own painter, hdwork.js; tools/hd)
// paints the game's level this map is made from, once: from that comes the library, one HD picture for every tile, taken
// from the place that shows it best. A square of the map shows its tile's picture, turned as the tile is; on a map that is
// still mostly that level, a square left as the game has it shows its own part of the painting. A tile the painter
// can't draw so that it is known again keeps its original picture, on the map and in the palette alike. A pad's tile is a
// picture of its own (hdmodels.js), laid with its shadow on whatever ground is there.
import { store } from './store.js';
import { b64u8 } from './api.js';
import * as TL from './tiles.js';
import { map } from './size.js';
import { pads } from './hdmodels.js';
import { ownTiles } from './padoverlay.js';
import * as OP from './ownpictures.js';

const BIG = 2048, SHELF = 2048, CELL = 128, SLOTS = 256, THUMB = 8; // what is painted at a time; the library: 16 x 16 pictures of 128
const BASE = 1, TILE = 2, PLAIN = 3, PAD = 4, BARE = 5; // what a square shows: its part of the painting, the library's picture, the original one, a pad on the ground there, nothing of its own
// on: this map is an HD one; ready: its pictures are there; again: they were, and are being painted anew; plain: a virtual one, whose colours stay as they are; has: the squares drawn here (the others are the ground's own);
// onReady, onChange: told when the pictures come or go, and when squares changed; tell: what to say meanwhile
export const HD = { on: false, ready: false, again: false, plain: false, has: new Uint8Array(4096), use: new Uint8Array(4096), slots: new Map(), onReady: null, onChange: null, tell: null };
let gl = null, P = null, fb = null, quad = null, big = null, small = null, shelf = null, one = null, half = null, part = null, bare = null;
let team = null, wasm = null, base = null, side = 1024, blocks = [], canvas = null;
const kept = new Map(); // the painting under the squares that show something else
let key = '', round = 0, busy = 0, now = null, seen = -1, dirty = false, fresh = false;

const program = (v, f) => {
  const p = gl.createProgram(), sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); };
  sh(gl.VERTEX_SHADER, v); sh(gl.FRAGMENT_SHADER, f);
  gl.bindAttribLocation(p, 0, 'aP'); gl.bindAttribLocation(p, 1, 'aC');
  gl.linkProgram(p);
  return { p, at: n => gl.getUniformLocation(p, n) };
};
export function setup(g) {
  gl = g;
  gl.getExtension('OES_element_index_uint');
  const pic = 'precision mediump float;varying vec2 vT;uniform sampler2D uT;void main(){gl_FragColor=vec4(texture2D(uT,vT).rgb,1.0);}';
  P = {
    bake: program('attribute vec3 aP;attribute vec4 aC;uniform vec2 uO;varying vec3 vC;void main(){vC=aC.rgb;gl_Position=vec4((aP.xz-uO)/4.0-1.0,0.0,1.0);}', 'precision mediump float;varying vec3 vC;void main(){gl_FragColor=vec4(vC,1.0);}'),
    lay: program('attribute vec3 aP;attribute vec4 aC;varying vec2 vT;void main(){vT=aC.xy;gl_Position=vec4(aP.xy*2.0-1.0,0.0,1.0);}', 'precision mediump float;varying vec2 vT;uniform sampler2D uT;void main(){gl_FragColor=texture2D(uT,vT);}'),
    put: program('attribute vec3 aP;attribute vec4 aC;varying vec2 vT;void main(){vT=aC.xy;gl_Position=vec4(aP.xy*2.0-1.0,0.0,1.0);}', pic),
    show: program('attribute vec3 aP;uniform mat4 uVP;uniform vec2 uO;varying vec2 vT;void main(){vT=(aP.xz-uO)/8.0;gl_Position=uVP*vec4(aP,1.0);}', pic),
  };
}
// the colours for heights and for what the ground does are painted on the ground's one picture: with them on, that is what shows
export const shows = () => { const v = store.view.layers; return HD.ready && v.ground && !v.hm && !v.pth && !v.kinds; };

// ---------------------------------------------------------------- pictures on the graphics card
function picture(n, mips) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  const x = mips && gl.getExtension('EXT_texture_filter_anisotropic');
  if (x) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  return t;
}
function offscreen(work) { // the 3D view's own state is put back after it
  const was = gl.getParameter(gl.VIEWPORT);
  if (!fb) { fb = gl.createFramebuffer(); quad = gl.createBuffer(); big = picture(BIG); small = picture(64); shelf = picture(SHELF); half = picture(SHELF / 2); one = picture(64); part = picture(512); }
  gl.activeTexture(gl.TEXTURE0);
  for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  try { work(); } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    gl.disableVertexAttribArray(0); gl.disableVertexAttribArray(1);
    gl.viewport(...was);
  }
}
const into = (t, x, y, n) => { gl.bindTexture(gl.TEXTURE_2D, null); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.viewport(x, y, n, n); };
const read = (n, out) => { gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, out); return out; };
const WHOLE = [[0, 0], [1, 0], [0, 1], [1, 1]];
function put(from, uv, by = P.put) { // fills what into() named; uv: where each of its corners is in `from` (bit 0 right, bit 1 further down the map)
  gl.useProgram(by.p); gl.uniform1i(by.at('uT'), 0);
  gl.bindTexture(gl.TEXTURE_2D, from);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(WHOLE.flatMap(([a, b], k) => [a, b, 0, ...uv[k]])), gl.STREAM_DRAW);
  gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
function paintBlock(d) { // the shapes of a block of squares, from above, into `big`
  const v = gl.createBuffer(), t = gl.createBuffer();
  into(big, 0, 0, BIG);
  gl.useProgram(P.bake.p); gl.uniform2f(P.bake.at('uO'), (d.k & 7) * 8, (d.k >> 3) * 8);
  gl.bindBuffer(gl.ARRAY_BUFFER, v); gl.bufferData(gl.ARRAY_BUFFER, d.v, gl.STREAM_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, t); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.t, gl.STREAM_DRAW);
  gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 16, 12);
  gl.drawElements(gl.TRIANGLES, d.nt, gl.UNSIGNED_INT, 0);
  gl.deleteBuffer(v); gl.deleteBuffer(t);
}
function tiny(tex) { // a block at 8 x 8 a square
  into(small, 0, 0, 64); put(tex, WHOLE);
  return read(64, new Uint8Array(64 * 64 * 4));
}
// where in a block's painting the corners of the picture of square i are
const cornersOf = (i, turn) => WHOLE.map((_, q) => { const c = turn.indexOf(q); return [((i & 7) + (c & 1)) / 8, ((i >> 6 & 7) + (c >> 1)) / 8]; });
function shelve(from, i, n, turn) { // the picture of square i of a block of the game's level, upright, into the library
  into(shelf, (n & 15) * CELL, (n >> 4) * CELL, CELL);
  put(from, cornersOf(i, turn));
}

// ---------------------------------------------------------------- the painters: the game's level is 64 x 64, 8 x 8 blocks
const blockOf = i => (i >> 9) * 8 + ((i & 63) >> 3);
// the wait must end, with the pictures or with a message: a minute without a word from anyone is taken as a failure
let quiet = 0;
const working = new Set();
const rest = () => { working.forEach(w => w.terminate()); working.clear(); team = null; };
function waiting(on) {
  clearTimeout(quiet);
  const mark = round;
  quiet = on ? setTimeout(() => { if (mark === round) failed(new Error('no answer from the painters')); }, 60000) : 0;
}
function worker(answer) {
  const w = new Worker('/js/hdwork.js');
  working.add(w);
  w.onmessage = m => {
    if (!working.has(w)) return; // given up, or done
    try {
      if (m.data.failed) throw new Error(m.data.failed);
      waiting(true);
      answer(m);
    } catch (e) { failed(e); }
  };
  w.onerror = () => failed(new Error('a painter stopped'));
  w.postMessage({ wasm });
  return w;
}
function got({ data: d }) {
  if ((d.n !== undefined ? d.n : d.done) !== round) return; // of a level left meanwhile
  if (d.done !== undefined) {
    HD.plain = d.plain;
    if (!--busy) library();
    return;
  }
  const b = blocks[d.k] || (blocks[d.k] = { tex: picture(side, true) });
  offscreen(() => {
    paintBlock(d);
    into(b.tex, 0, 0, side); put(big, WHOLE);
    gl.bindTexture(gl.TEXTURE_2D, b.tex); gl.generateMipmap(gl.TEXTURE_2D);
    b.thumb = tiny(b.tex);
  });
  for (const i of d.has) base.has[i] = 1;
  for (const [i, k] of d.single) base.single[i] = k; // 1 a ground, 2 a liquid
  for (const i of d.drawn) base.drawn.add(tileOf(base.tiles, i * 28));
}

// ---------------------------------------------------------------- the library
const tileOf = (t, o) => ((t[o + 2] >> 6) << 16) | ((t[o] | t[o + 1] << 8) >> 6 << 8) | t[o + 7]; // its picture and palette
const ownOf = (t, o) => ~tileOf(t, o); // the same for a tile whose picture the atlas doesn't have yet (TL.setOwnCells): below 0, so none of the others
const s8 = v => v << 24 >> 24;
// which corner of the picture each corner of the square shows (0..3)
function turnOf(t, o) {
  const u = t[o] & 63, v = t[o + 2] & 63, d = [3, 4, 5, 6].map(k => s8(t[o + k]));
  return WHOLE.map(([x, z]) => (u + x * d[0] + (1 - z) * d[2] > 31 ? 1 : 0) + (v + x * d[1] + (1 - z) * d[3] > 31 ? 2 : 0));
}
function thumbOf(b, i, turn) { // a painted square, small, turned as its picture is; null if a part of it is not painted
  const x0 = (i & 7) * THUMB, y0 = (i >> 6 & 7) * THUMB, out = new Uint8Array(THUMB * THUMB * 3), n = THUMB - 1;
  const at = turn.map(q => [q & 1, q >> 1]);
  for (let y = 0; y < THUMB; y++) for (let x = 0; x < THUMB; x++) {
    const a = Math.round(at[0][0] * n + x * (at[1][0] - at[0][0]) + y * (at[2][0] - at[0][0])), c = Math.round(at[0][1] * n + x * (at[1][1] - at[0][1]) + y * (at[2][1] - at[0][1])), q = ((y0 + y) * 64 + x0 + x) * 4;
    if (b[q + 3] < 250) return null;
    for (let k = 0; k < 3; k++) out[(c * THUMB + a) * 3 + k] = b[q + k];
  }
  return out;
}
// 4 x 4 colours of a small picture, and of the original one: coarse enough to leave the drawing free, fine enough to see
// that a side is missing or that nothing is there
const parts = (at, n) => { const out = new Float32Array(48), m = n / 4; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (let k = 0; k < 3; k++) out[((y / m | 0) * 4 + (x / m | 0)) * 3 + k] += at(y * n + x, k) / m / m; return out; };
const coarse = l => parts((p, k) => l[p * 3 + k], THUMB);
function original(rec) {
  const d = TL.renderRec(rec.slice().fill(128, 8, 24), 0, false).data, at = turnOf(rec, 0), l = parts((p, k) => d[p * 4 + k], 64), out = new Float32Array(48), c = at.map(q => [(q & 1) * 3, (q >> 1) * 3]);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const a = c[0][0] + x * (c[1][0] - c[0][0]) / 3 + y * (c[2][0] - c[0][0]) / 3, b = c[0][1] + x * (c[1][1] - c[0][1]) / 3 + y * (c[2][1] - c[0][1]) / 3;
    for (let k = 0; k < 3; k++) out[(b * 4 + a) * 3 + k] = l[(y * 4 + x) * 3 + k];
  }
  return out;
}
const hue = m => { const k = m.indexOf(Math.max(...m)); return m[k] - Math.max(...m.filter((_, j) => j !== k)) > 20 ? k : -1; }; // red, green, blue, or none clearly
function measure(o, h) { // how far a painted square is from the original picture: [overall colour, what is drawn in it, how much there was to draw, how much there is]
  const mo = [0, 0, 0], mh = [0, 0, 0];
  for (let p = 0; p < 48; p++) { mo[p % 3] += o[p] / 16; mh[p % 3] += h[p] / 16; }
  let d = 0, s = 0, f = 0, g = 0;
  for (let p = 0; p < 48; p++) { const a = o[p] - mo[p % 3], b = h[p] - mh[p % 3]; s += a * a; g += b * b; d += (a - b) * (a - b); }
  for (let k = 0; k < 3; k++) f += (mo[k] - mh[k]) ** 2;
  return [Math.sqrt(f), Math.sqrt(d / 48), Math.sqrt(s / 48), Math.sqrt(g / 48), hue(mo) >= 0 && hue(mh) >= 0 && hue(mo) !== hue(mh)];
}
const worse = m => m[0] / 2 + m[1] * (m[2] < 4 ? 4 : 1); // on a plain ground nothing else may lie
// Shown only if it can be recognised: with its light and dark where the original has them, or near enough to it. Of another
// colour altogether, or without what the original draws, the original stays.
export const good = s => {
  if (!s.m || s.m[0] > 150) return false;
  const [far, d, was, is, hues] = s.m, alike = (was * was + is * is - d * d) / (2 * was * is || 1);
  if (was > 10 && is > 8 && far < 112 && alike > (hues ? 0.5 : 0.25)) return true;
  return !hues && (s.single === 2 || (was < 10 || is > was * 0.28) && d < (s.single ? 32 : Math.max(18, was * 1.1)));
};
// told by eye to be the same thing though they measure otherwise: a number made from each original picture
const ALIKE = new Set([
  0xa53e1275, 0x4bf8f215, 0xea536295, 0xf686cc4d, 0xff28f90d, 0xc4c1f6f5, 0xb8f8b555, 0xeeb3a705, 0xf95f175d, 0xb0320efd, 0x4a71528d, 0x44b5050d,
  0xbe08440d, 0x4c285685, 0xdc0ee5fd, 0x15ed0d05, 0x3294f335, 0x5177e0e5, 0xb93c7a45, 0x3420a66d, 0xf5662e35, 0xf34bc255, 0x6a104845, 0x7734edbd,
  0x825e622d, 0xb4f2e445, 0xd41d4de5, 0xf87017c5, 0x576539a5, 0x19c55a95, 0x20982d35, 0x752272a5, 0xac9ef32d, 0xe13130cd, 0x5ed3e9b5,
]);
const slot = (t, o) => { const s = HD.slots.get(tileOf(t, o)); return s && s.good ? s : null; };
function add(rec) { // a tile's place in the library; none when it is full
  const k = tileOf(rec, 0);
  if (HD.slots.has(k) || HD.slots.size >= SLOTS) return null;
  const s = { n: HD.slots.size, rec, o: original(rec), m: null, single: 0, good: false };
  HD.slots.set(k, s);
  return s;
}
function library() { // for every tile the place on the game's level that shows it most like the original does
  const of = new Map(), flat = [];
  for (let i = 0; i < 4096; i++) if (base.has[i]) { const k = tileOf(base.tiles, i * 28); (of.get(k) || of.set(k, []).get(k)).push(i); }
  offscreen(() => {
    for (const all of of.values()) {
      const s = add(base.tiles.slice(all[0] * 28, all[0] * 28 + 28));
      if (!s) break;
      let from = -1;
      for (const i of all.length > 200 ? all.filter((_, j) => j % Math.ceil(all.length / 200) === 0) : all) {
        const l = thumbOf(blocks[blockOf(i)].thumb, i, turnOf(base.tiles, i * 28)), m = l && measure(s.o, coarse(l));
        if (m && (!s.m || worse(m) < worse(s.m))) { s.m = m; from = i; }
      }
      s.single = base.single[from < 0 ? all[0] : from];
      if (from >= 0) shelve(blocks[blockOf(from)].tex, from, s.n, turnOf(base.tiles, from * 28));
      if (s.single) flat.push(s);
    }
  });
  // what the level doesn't show: the map's other tiles, then the rest of the palette
  const more = rec => { const s = add(rec); if (s) flat.push(s); }, tl = store.ed.tiles;
  for (let o = 0; o < tl.length; o += 28) if (!HD.slots.has(tileOf(tl, o))) more(tl.slice(o, o + 28));
  for (let c = 0; c < TL.cellsX() * (TL.T.atlas.h >> 6); c++) more(TL.record(c, TL.autoClutFor(c), 0));
  shelveBest(flat);
}
// Tiles of one ground, and those the level doesn't show, are painted each in the middle of 5 x 5 of its own on a flat map:
// on the level a bank or a shadow may lie on every one of them. each: told of every one that is in `big`, by its place in recs and
// the square it is painted on; done: after the last.
const STEP = 5, ROW = 12;
function sheets(recs, atlas, each, done) {
  const mark = round, all = [];
  for (let j = 0; j < recs.length; j += ROW * ROW) all.push(recs.slice(j, j + ROW * ROW));
  if (!all.length) return done();
  const squareAt = j => ((j / ROW | 0) * STEP + 2) * 64 + (j % ROW) * STEP + 2;
  const w = worker(({ data: d }) => {
    if (mark !== round) { w.terminate(); working.delete(w); return; }
    if (d.done !== undefined) { if (d.done === all.length - 1) { w.terminate(); working.delete(w); done(); } return; }
    const seen = { has: new Set(d.has), single: new Map(d.single), drawn: new Set(d.drawn) };
    offscreen(() => {
      paintBlock(d);
      const small = tiny(big);
      all[d.n].forEach((_, j) => { if (blockOf(squareAt(j)) === d.k) each(d.n * ROW * ROW + j, squareAt(j), small, seen); });
    });
  });
  all.forEach((list, n) => {
    const tiles = new Uint8Array(4096 * 28);
    for (let i = 0; i < 4096; i++) tiles.set((list[Math.min(ROW - 1, (i & 63) / STEP | 0) + Math.min(ROW - 1, (i >> 6) / STEP | 0) * ROW] || list[0]).subarray(0, 24), i * 28);
    w.postMessage({ n, sheet: true, atlas, hm: new Int16Array(4225), tiles, trees: new Float32Array(0), blocks: [...new Set(list.map((_, j) => blockOf(squareAt(j))))] });
  });
}
function shelveBest(flat) { // those of the library that show better on a sheet than on the level
  sheets(flat.map(s => s.rec), base.atlas, (j, i, small, seen) => {
    const s = flat[j];
    if (seen.drawn.has(i)) base.drawn.add(tileOf(s.rec, 0));
    const turn = turnOf(s.rec, 0), l = seen.has.has(i) && thumbOf(small, i, turn), m = l && measure(s.o, coarse(l));
    if (m && (!s.m || worse(m) < worse(s.m) + (s.single === 2 ? 25 : 6))) { // in favour of the clean one, a liquid's most: a bank's edge on it would come again at every square
      if (!s.m) s.single = seen.single.get(i) || 0;
      s.m = m;
      shelve(big, i, s.n, turn);
    }
  }, finish);
}
// The HD pictures of another map's tiles, 64 x 64 each, null for one the painter has none of; atlas: that map's (TL.decodeAtlas)
export function picturesOf(recs, atlas) {
  const pictures = recs.map(() => null);
  return new Promise(done => {
    sheets(recs, colours(atlas), (j, i, _, seen) => {
      if (!seen.has.has(i)) return;
      into(small, 0, 0, 64);
      put(big, cornersOf(i, turnOf(recs[j], 0)));
      pictures[j] = new ImageData(new Uint8ClampedArray(read(64, new Uint8Array(64 * 64 * 4)).buffer), 64, 64);
    }, () => { waiting(false); done(pictures); });
  });
}
const finish = () => ended().catch(failed);
async function ended() {
  const mark = round, all = [...HD.slots].filter(([, s]) => !s.m).map(([k, s]) => [k, s.rec[0] | s.rec[1] << 8, s.rec[2], s.rec[7]]).map(([k, u, v, c]) => [k, u & ~63, v & ~63, c]);
  const got = [...await pads(base.atlas, all), ...await ownPads()];
  const mine = await OP.images(CELL);
  if (mark !== round) return;
  base.pads = new Map();
  for (const [k, way, px] of got) (base.pads.get(k) || base.pads.set(k, []).get(k))[way] = new ImageData(new Uint8ClampedArray(px.buffer), 128, 128);
  for (const p of mine) { // the maker's own textures: their image, whatever the painter made of them
    const s = HD.slots.get(tileOf(p.rec, 0)) || add(p.rec);
    if (!s) continue;
    s.own = p;
    offscreen(() => {
      gl.bindTexture(gl.TEXTURE_2D, one); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.im);
      into(shelf, (s.n & 15) * CELL, (s.n >> 4) * CELL, CELL); put(one, WHOLE);
    });
  }
  const n = SHELF / 2;
  offscreen(() => { into(half, 0, 0, n); put(shelf, WHOLE); base.shelf = read(n, new Uint8Array(n * n * 4)); });
  for (const [k, s] of HD.slots) s.good = !!s.own || !!s.m && base.drawn.has(k) || good(s) || !!s.m && ALIKE.has(sum(TL.renderRec(s.rec.slice().fill(128, 8, 24), 0, false).data));
  for (const [u, v, clut, i] of base.frames) { // moving water: its other pictures look like the one the level shows
    const s = HD.slots.get(v << 16 | u << 8 | clut), like = HD.slots.get(tileOf(base.tiles, i * 28));
    if (s && !s.good && like && like.good) { s.n = like.n; s.good = true; }
  }
  if (!base.mine) { // nothing of the painting shows: only the library is kept
    drop();
    side = map.n > 64 || navigator.deviceMemory <= 4 ? 512 : 1024;
  }
  rest();
  const px = map.n * TL.tilePx();
  canvas = canvas || document.createElement('canvas');
  canvas.width = canvas.height = px;
  base.pics = new Map();
  waiting(false);
  HD.ready = dirty = fresh = true; HD.again = false;
  if (HD.tell) HD.tell('');
  sync();
  look(true);
}
// a pad just made larger or smaller shows pictures the atlas gets at the next save: they lie in one of their own until then
async function ownPads() {
  const own = new Map(ownTiles().map(t => [ownOf(t, 0), [ownOf(t, 0), t[0] & ~63, 0, t[7]]]));
  if (!own.size) return [];
  const cells = TL.T.own, w = cells.length * 64, idx = new Uint8Array(w * 64);
  cells.forEach((cell, n) => { for (let y = 0; y < 64; y++) idx.set(cell.subarray(y * 64, y * 64 + 64), y * w + n * 64); });
  return pads({ w, h: 64, idx, rgb: base.atlas.rgb }, [...own.values()]);
}
const padAt = (t, o, own) => base.pads.get(own ? ownOf(t, o) : tileOf(t, o));
const padOf = (t, o, own) => { const p = padAt(t, o, own), turn = p && turnOf(t, o); return p && p[turn[0] * 4 + turn[1]]; }; // its picture as it lies
function beside(i, n, fn, far = 1) { for (let z = Math.max(0, (i / n | 0) - far); z <= Math.min(n - 1, (i / n | 0) + far); z++) for (let x = Math.max(0, i % n - far); x <= Math.min(n - 1, i % n + far); x++) if (z * n + x !== i) fn(z * n + x); }
const ownPicture = (t, o) => { const s = slot(t, o); return s && s.own; };
// the squares beside i, [columns, rows] away, that show something else than a texture of the maker's; none for one with straight edges
function seams(i, t, o) {
  const own = ownPicture(t, o), all = [], tl = store.ed.tiles;
  if (own && OP.isSoft(own.id)) beside(i, map.n, j => { if (!ownPicture(tl, j * 28)) all.push([j % map.n - i % map.n, (j / map.n | 0) - (i / map.n | 0)]); });
  return all;
}
function groundBy(i) { // for a pad on a map that doesn't say what is under it, or a texture that blends in: the commonest ground around
  const n = new Map(), tl = store.ed.tiles;
  beside(i, map.n, j => { if (!padAt(tl, j * 28) && !ownPicture(tl, j * 28)) { const k = tileOf(tl, j * 28), e = n.get(k); if (e) e[0]++; else n.set(k, [1, j * 28]); } }, 2);
  const all = [...n.values()];
  return all.length ? all.reduce((a, b) => (b[0] > a[0] ? b : a))[1] : i * 28;
}
let sheet = null;
const drawing = im => { sheet = sheet || document.createElement('canvas'); sheet.width = im.width; sheet.height = im.height; sheet.getContext('2d').putImageData(im, 0, 0); return sheet; };
function drop() {
  for (const b of blocks) if (b) gl.deleteTexture(b.tex);
  for (const t of kept.values()) gl.deleteTexture(t);
  blocks = []; kept.clear();
}
// the HD picture of a tile as it lies turned, 64 x 64 (null: none, the original is what shows)
function pictureOf(t, o) {
  const p = padOf(t, o);
  if (p) {
    const c = document.createElement('canvas'), x = c.getContext('2d');
    if (!p.small) { c.width = c.height = 64; x.drawImage(drawing(p), 0, 0, 64, 64); p.small = x.getImageData(0, 0, 64, 64); }
    return p.small;
  }
  const s = slot(t, o);
  if (!s) return null;
  const turn = turnOf(t, o), k = s.n * 16 + turn[0] * 4 + turn[1], had = base.pics.get(k);
  if (had) return had;
  const im = new ImageData(64, 64), at = turn.map(q => [(q & 1) * 63, (q >> 1) * 63]), x0 = (s.n & 15) * 64, y0 = (s.n >> 4) * 64;
  const from = new Uint32Array(base.shelf.buffer), to = new Uint32Array(im.data.buffer), W = SHELF / 2;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const u = at[0][0] + (x * (at[1][0] - at[0][0]) + y * (at[2][0] - at[0][0])) / 63, v = at[0][1] + (x * (at[1][1] - at[0][1]) + y * (at[2][1] - at[0][1])) / 63;
    to[y * 64 + x] = from[(y0 + Math.round(v)) * W + x0 + Math.round(u)];
  }
  base.pics.set(k, im);
  return im;
}
function look(on) { // what the palette, the view from above and the pointer take their pictures from
  TL.T.look = on ? { rec: pictureOf, get canvas() { sync(); return canvas; } } : null;
  TL.T.lookN++;
  if (HD.onReady) HD.onReady();
}

// While the painters work, a map without the original pictures shows its last painting, or a bare ground when it has none yet
const NO_GROUND = '#3b4248';
function lookMeanwhile(sameMap) {
  HD.again = sameMap;
  const last = canvas, still = document.createElement('canvas'), x = still.getContext('2d');
  still.width = still.height = map.n * TL.tilePx();
  if (sameMap && last && last.width === still.width) x.drawImage(last, 0, 0);
  else { x.fillStyle = NO_GROUND; x.fillRect(0, 0, still.width, still.width); }
  TL.T.look = { rec: () => null, canvas: still };
  TL.T.lookN++;
  if (HD.onReady) HD.onReady();
}

// ---------------------------------------------------------------- what every square shows
const same = (a, i, b, j) => { for (let k = 0; k < 8; k++) if (a[i + k] !== b[j + k]) return false; return true; };
function copyBlock(k) { // a painted block into the map's one picture
  const n = 8 * TL.tilePx(), im = new ImageData(n, n);
  offscreen(() => { into(part, 0, 0, n); put(blocks[k].tex, WHOLE); read(n, new Uint8Array(im.data.buffer)); });
  canvas.getContext('2d').putImageData(im, (k & 7) * n, (k >> 3) * n);
}
function squareOf(b, X, Z, n) { // a square of a painted block, n x n
  const d = new ImageData(n, n);
  into(small, 0, 0, n); put(b.tex, WHOLE.map(([p, q]) => [((X & 7) + p) / 8, ((Z & 7) + q) / 8])); read(n, new Uint8Array(d.data.buffer));
  return d;
}
function lay(x, b, X, Z, n, im) { // over what the square shows, on both pictures
  const px = TL.tilePx();
  x.drawImage(drawing(im), X * px, Z * px, px, px);
  gl.bindTexture(gl.TEXTURE_2D, one); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
  into(b.tex, (X & 7) * n, (Z & 7) * n, n);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  put(one, WHOLE, P.lay);
  gl.disable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}
// the shadow of the pads beside a square (by: one bit each, row by row), on a pad's own square all over: hd_land.cpp has it so
const shadows = new Map();
function shadowOf(by) {
  if (!shadows.has(by)) {
    const im = new ImageData(64, 64), [gx, gz] = [-0.056, -0.042], out = v => Math.max(0, Math.abs(v - 0.5) - 0.5);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      let d = 9;
      for (let k = 0; k < 9; k++) if (by >> k & 1) d = Math.min(d, Math.hypot(out((x + 0.5) / 64 + gx - k % 3 + 1), out((y + 0.5) / 64 + gz - (k / 3 | 0) + 1)));
      const t = Math.min(1, (d + 0.04) / 0.34);
      im.data[(y * 64 + x) * 4 + 3] = 255 * 0.28 * (1 - t * t * (3 - 2 * t));
    }
    shadows.set(by, im);
  }
  return shadows.get(by);
}
export function sync() {
  if (!HD.ready || !dirty && seen === TL.drawn.n) return;
  const N = map.n, B = N / 8, all = N * N, tl = store.ed.tiles, jobs = [], x = canvas.getContext('2d'), px = TL.tilePx();
  if (tl.length !== all * 28 || now.length !== all) return; // another map is being opened
  dirty = false; seen = TL.drawn.n;
  if (fresh) { fresh = false; if (base.mine) for (let k = 0; k < 64; k++) if (blocks[k]) copyBlock(k); }
  const shade = new Uint16Array(all);
  if (!HD.plain) for (let i = 0; i < all; i++) {
    const [r, own] = TL.drawn.at.get(i) || [null, false];
    if (padAt(r || tl, r ? 0 : i * 28, own)) { shade[i] |= 16; beside(i, N, j => { shade[j] |= 1 << ((i / N | 0) - (j / N | 0) + 1) * 3 + i % N - j % N + 1; }); }
  }
  for (let i = 0; i < all; i++) {
    const [r, own] = TL.drawn.at.get(i) || [null, false], t = r || tl, o = r ? 0 : i * 28;
    let use = BASE, under = -1;
    if (padOf(t, o, own)) { // under it: the painting where the level has a pad or this very ground, else the tile of the map there
      use = PAD;
      if (padAt(tl, i * 28)) { if (!base.mine || !padAt(base.tiles, i * 28)) under = groundBy(i); } else if (!base.mine || !same(tl, i * 28, base.tiles, i * 28)) under = i * 28;
    } else if (own || !base.mine || !same(t, o, base.tiles, i * 28)) use = !own && slot(t, o) ? TILE : PLAIN;
    else if (!base.has[i]) { // a pad's: the ground has it
      if (now[i] !== BARE) { x.drawImage(TL.T.canvas, i % N * px, (i / N | 0) * px, px, px, i % N * px, (i / N | 0) * px, px, px); now[i] = BARE; }
      HD.has[i] = HD.use[i] = 0;
      continue;
    }
    const others = use === TILE ? seams(i, t, o) : [];
    if (others.length) under = groundBy(i);
    HD.has[i] = 1;
    let id = use === BASE && shade[i] ? 1000 + shade[i] : use;
    if (use !== BASE) {
      id = use + (own ? 8 : 0) + shade[i] * 16;
      for (let k = 0; k < 24; k++) id = Math.imul(id ^ t[o + k], 16777619) >>> 0;
      for (let k = 0; k < 8; k++) id = Math.imul(id ^ (under < 0 ? 0 : tl[under + k]), 16777619) >>> 0;
      for (const [a, b] of others) id = Math.imul(id ^ 9 + a + b * 3, 16777619) >>> 0;
      id = id > BARE ? id : id + 16;
    }
    if (now[i] === id || use === BASE && !shade[i] && !now[i]) { now[i] = id; HD.use[i] = use; continue; }
    now[i] = id; HD.use[i] = use;
    jobs.push([i, use, t, o, own, under, others]);
  }
  if (jobs.length) offscreen(() => {
    const touched = new Set(), back = [];
    for (const [i, use, rec, off, own, under, others] of jobs) {
      const [t, o] = use === PAD || others.length ? [tl, under] : [rec, off], s = (use === TILE || use === PAD && under >= 0) && slot(t, o) || null, X = i % N, Z = i / N | 0, k = (Z >> 3) * B + (X >> 3), b = blocks[k] || (blocks[k] = { tex: picture(side, true) }), n = side / 8;
      touched.add(b);
      const painted = use === BASE || use === PAD && under < 0;
      if (base.mine && !kept.has(i) && (use !== BASE || shade[i])) { // its own part of the painting, for an undo
        const t = picture(n);
        into(b.tex, 0, 0, side);
        gl.bindTexture(gl.TEXTURE_2D, t); gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, (X & 7) * n, (Z & 7) * n, n, n, 0);
        kept.set(i, t);
      }
      if (painted) {
        if (kept.has(i)) { into(b.tex, (X & 7) * n, (Z & 7) * n, n); put(kept.get(i), WHOLE); } // there whenever a pad is near
        if (use === BASE && !shade[i]) { back.push([b, X, Z]); continue; }
        const d = new ImageData(px, px); // from the copy: the block's smaller sizes are made after all this
        into(small, 0, 0, px); put(kept.get(i), WHOLE); read(px, new Uint8Array(d.data.buffer));
        x.putImageData(d, X * px, Z * px);
      } else {
        const im = s ? pictureOf(t, o) : TL.renderRec(t, o, own && use !== PAD); // under a pad: a tile of the level
        TL.blit(x, im, X, Z);
        if (!s) { gl.bindTexture(gl.TEXTURE_2D, one); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); }
        into(b.tex, (X & 7) * n, (Z & 7) * n, n);
        if (s) put(shelf, turnOf(t, o).map(q => [((s.n & 15) + (q & 1)) / 16, ((s.n >> 4) + (q >> 1)) / 16])); else put(one, WHOLE);
      }
      if (shade[i]) lay(x, b, X, Z, n, shadowOf(shade[i]));
      if (use === PAD) lay(x, b, X, Z, n, padOf(rec, off, own));
      if (others.length) lay(x, b, X, Z, n, OP.edged(ownPicture(rec, off).im, turnOf(rec, off), X, Z, others));
    }
    for (const b of touched) { gl.bindTexture(gl.TEXTURE_2D, b.tex); gl.generateMipmap(gl.TEXTURE_2D); }
    for (const [b, X, Z] of back) x.putImageData(squareOf(b, X, Z, px), X * px, Z * px);
  });
  if (HD.onChange) HD.onChange();
}

function failed(e) {
  console.error(e);
  round++;
  waiting(false);
  rest();
  HD.ready = HD.again = false;
  if (HD.tell) HD.tell('', 'The HD look can’t be drawn here. The map shows its original pictures; nothing of it has changed. To try again, choose Original and then HD in Map info.');
  look(false);
}
const sum = (a, h = 2166136261) => { for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i], 16777619); return h >>> 0; };
const colours = a => ({ w: a.w, h: a.h, idx: a.idx, rgb: Uint8Array.from(a.cluts.flatMap(c => c.flatMap(q => q.slice(0, 3)))) }); // an atlas for the painters
// after every change of the page's: starts the painting when this map, its tiles or its look are others
export async function update() {
  const A = TL.T.atlas;
  dirty = true;
  if (!gl) { // no 3D in this browser, so no painting either
    if (HD.on && !key && HD.tell) HD.tell('', 'The HD look needs WebGL, which this browser doesn’t give. The map shows its original pictures.');
    key = HD.on ? 'none' : '';
    return;
  }
  const there = A && TL.T.entry === store.entry, want = HD.on && there ? store.entry + ' ' + map.n + ' ' + (A.sum || (A.sum = sum(A.idx, sum(A.cluts.flat(2))))) : '';
  if (want === key) return;
  const sameMap = HD.ready && want.split(' ')[0] === key.split(' ')[0];
  key = want;
  const mark = ++round, was = HD.ready;
  HD.ready = HD.again = false; busy = 0;
  waiting(!!want);
  drop();
  if (want && store.lvl.onlyHd) lookMeanwhile(sameMap);
  else if (was) look(false);
  if (HD.tell) HD.tell(want ? 'Drawing the ground in HD…' : '');
  if (!want) return;
  try {
    const r = await (await fetch('/api/base/' + store.entry)).json();
    if (r.err) throw new Error(r.err);
    wasm = wasm || await WebAssembly.compile(await (await fetch('/js/hd.wasm')).arrayBuffer());
    if (mark !== round) return;
    const h = b64u8(r.hm), tiles = b64u8(r.tiles), n = map.n;
    // drawn: the tiles whose picture is one of the game's own drawings, in a level made without a disc: there is no original to be told by
    base = { tiles, drawn: new Set(), frames: r.frames, has: new Uint8Array(4096), single: new Uint8Array(4096), mine: n === 64 && mostly(tiles, store.ed.tiles),
      atlas: colours(A) };
    HD.slots = new Map(); HD.has = new Uint8Array(n * n); HD.use = new Uint8Array(n * n);
    now = new Uint32Array(n * n); seen = -1; side = navigator.deviceMemory <= 4 ? 512 : 1024;
    if (!team) team = Array.from({ length: Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) }, () => worker(got));
    const list = team.map(() => []), hm = new Int16Array(h.buffer.slice(h.byteOffset, h.byteOffset + h.byteLength));
    for (let k = 0; k < 64; k++) list[(k + (k >> 3) * 3) % team.length].push(k);
    team.forEach((w, i) => { if (list[i].length) { busy++; w.postMessage({ n: mark, atlas: base.atlas, hm, tiles, trees: new Float32Array(0), blocks: list[i] }); } });
  } catch (e) { if (mark === round) failed(e); }
}
// the map is still that level: at least half of what isn't its commonest tile is where the level has it (an empty map, or
// one the generator made, has none of it)
function mostly(a, b) {
  const n = new Map();
  let all = 0, kept = 0;
  for (let o = 0; o < a.length; o += 28) { const k = tileOf(a, o); n.set(k, (n.get(k) || 0) + 1); }
  const plain = [...n].sort((p, q) => q[1] - p[1])[0][0];
  for (let o = 0; o < a.length; o += 28) if (tileOf(a, o) !== plain) { all++; kept += same(a, o, b, o); }
  return kept * 2 >= all;
}

// ---------------------------------------------------------------- the 3D view
export function planes() { // the ground's shape, block by block
  const N = map.n, V = N + 1, B = N / 8, hm = store.ed.hm, tl = store.ed.tiles, v = new Float32Array(V * V * 3), t = new Uint16Array(N * N * 6), of = [];
  for (let i = 0; i < V * V; i++) { v[i * 3] = i % V; v[i * 3 + 1] = hm[i] / 8; v[i * 3 + 2] = i / V | 0; }
  let n = 0;
  for (let k = 0; k < B * B; k++) {
    const from = n;
    for (let q = 0; q < 64; q++) {
      const x = k % B * 8 + (q & 7), z = (k / B | 0) * 8 + (q >> 3), i = z * N + x, a = z * V + x, b = a + 1, c = a + V, d = c + 1;
      if (!HD.has[i]) continue;
      for (const p of tl[i * 28 + 24] & 2 ? [a, b, c, b, d, c] : [a, b, d, a, d, c]) t[n++] = p;
    }
    of[k] = [from, n - from];
  }
  bare = bare || { v: gl.createBuffer(), t: gl.createBuffer() };
  gl.bindBuffer(gl.ARRAY_BUFFER, bare.v); gl.bufferData(gl.ARRAY_BUFFER, v, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bare.t); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, t.subarray(0, n), gl.DYNAMIC_DRAW);
  bare.of = of;
}
export function draw(m) {
  if (!bare) return;
  const B = map.n / 8, o = P.show.at('uO');
  for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
  gl.useProgram(P.show.p);
  gl.uniformMatrix4fv(P.show.at('uVP'), false, m);
  gl.uniform1i(P.show.at('uT'), 0);
  gl.activeTexture(gl.TEXTURE0);
  gl.enableVertexAttribArray(0);
  gl.bindBuffer(gl.ARRAY_BUFFER, bare.v); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bare.t);
  blocks.forEach((b, k) => {
    if (!b || !bare.of[k] || !bare.of[k][1]) return;
    gl.uniform2f(o, k % B * 8, (k / B | 0) * 8);
    gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.drawElements(gl.TRIANGLES, bare.of[k][1], gl.UNSIGNED_SHORT, bare.of[k][0] * 2);
  });
}
// for the checks: a square as the 3D view has it, 64 x 64
export function shown(i) {
  const N = map.n, X = i % N, Z = i / N | 0, b = blocks[(Z >> 3) * N / 8 + (X >> 3)];
  let d = new ImageData(64, 64);
  if (b) offscreen(() => { d = squareOf(b, X, Z, 64); });
  return d;
}
