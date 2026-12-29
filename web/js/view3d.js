// 3D view (WebGL1, no deps). Same store/items as the 2D view.
// Engine facts baked in: heights h/8 tiles positive up; instances and extra
// at tile (x/8, 64-z/8); models come placed part by part as the game places
// them (server: tb_lod.placed), turned by the instance's +14 (instYaw), and the
// screen's x flipped (vp) so the view is the game's way round.
import { recordModel } from './statics.js';
import { store } from './store.js';
import { lines } from './mappanel.js';
import { shown, heightAt, isScenery, isSelected, padHalf, selectRect } from './items.js';
import { api, b64u8 } from './api.js';
import { brush, beginStroke, moveStroke, endStroke } from './terrain.js';
import * as TL from './tiles.js';
import * as AI from './aiwalk.js';
import * as FX from './effects.js';
import { paint as paintKinds } from './surface.js';
import * as P from './placing.js';
import * as LABELS from './labels.js';
import * as CARD from './card.js';
import * as STAGE from './stage.js';
import { COLORS, coloursOfThings } from './teams.js';
import { PA, setRect } from './playarea.js';
import { openFor } from './ctxmenu.js';
import { spots } from './spots.js';
import { wheel } from './view2d.js';
import { map } from './size.js';
import * as HDG from './hdground.js';
import * as HDM from './hdmodels.js';
import * as OWN from './ownmodels.js';
import { Lines } from './gridlines.js';
import { shows as gridShows } from './grid.js';

const E3 = {
  cv: null, gl: null, pr: null, loc: null,
  entry: null, terr: null, models: null, texs: {}, ground: null,
  groundImg: null, gizmo: null,
  cam: { yaw: Math.PI, pitch: 0.95, dist: 84, tx: 32, tz: 29 },      // as the game shows a map, all of it
  goal: null,           // where the camera is going, a little at a time: the same five numbers
  drag: null, raf: 0, on: false,
};
try { Object.assign(E3.cam, JSON.parse(localStorage.tbCam || '{}')); } catch (e) {}

function saveCam() { try { localStorage.tbCam = JSON.stringify({ yaw: E3.cam.yaw, pitch: E3.cam.pitch, dist: E3.cam.dist }); } catch (e) {} }

// ---- moving the view: the disc, the buttons, the mouse (input) and the keys (main.js) all end here ----
const within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const limits = c => { c.pitch = within(c.pitch, 0.2, 1.5); c.dist = within(c.dist, 6, 140 * map.n / 64); c.tx = within(c.tx, 0, map.n); c.tz = within(c.tz, 0, map.n); };
function go(fn) { E3.goal = E3.goal || { ...E3.cam }; fn(E3.goal); limits(E3.goal); }
function move(fn) { E3.goal = null; fn(E3.cam); limits(E3.cam); saveCam(); }
function travel(now) {
  const dt = within(now - (E3.last || now), 0, 100);
  E3.last = now;
  if (!E3.goal) return;
  const k = 1 - Math.exp(-dt / 70), c = E3.cam, g = E3.goal;
  let far = 0;
  for (const q of ['yaw', 'pitch', 'dist', 'tx', 'tz']) { c[q] += (g[q] - c[q]) * k; far = Math.max(far, Math.abs(g[q] - c[q])); }
  if (far < 0.003) { Object.assign(c, g); E3.goal = null; saveCam(); }
}
export const turnBy = a => go(g => { g.yaw += a; });
export const zoomBy = f => go(g => { g.dist *= f; });
export const whole = () => go(g => {
  const a = E3.cv.clientWidth / Math.max(1, E3.cv.clientHeight);
  Object.assign(g, { yaw: Math.PI + Math.round((g.yaw - Math.PI) / (2 * Math.PI)) * 2 * Math.PI, pitch: 0.95, dist: Math.max(84, 108 / a) * map.n / 64, tx: map.n / 2, tz: 29 * map.n / 64 });
});
// turned and tilted by a drag of dx, dy pixels: the map follows the pointer
export const orbit = (dx, dy) => move(c => { c.yaw += dx * 0.008; c.pitch += dy * 0.006; });
// along the screen, as far as the zoom shows
export function slideCam(right, fwd) {
  if (!E3.right || !E3.fwd) return;
  const k = E3.cam.dist * 0.08, fx = E3.fwd[0], fz = E3.fwd[2], fl = Math.hypot(fx, fz) || 1;
  move(c => { c.tx += (E3.right[0] * right + fx / fl * fwd) * k; c.tz += (E3.right[2] * right + fz / fl * fwd) * k; });
}
export function look(tx, tz) {
  const p = E3.vp && project([tx, heightAt(tx, tz), tz], E3.vp, E3.cv.clientWidth, E3.cv.clientHeight);
  if (p && p[0] > 90 && p[1] > 90 && p[0] < E3.cv.clientWidth - 420 && p[1] < E3.cv.clientHeight - 90) return;
  go(g => { g.tx = tx; g.tz = tz; });
}
export const ready = () => !!E3.gl;

// ---------------------------------------------------------------- setup ----
export function init3d(canvas) {
  E3.cv = canvas;
  window.E3D = E3;              // debug handle (console)
  const mm = document.getElementById('minimap');
  if (mm) mm.onclick = e => {
    const r = mm.getBoundingClientRect();
    go(g => { g.tx = (e.clientX - r.left) / r.width * map.n; g.tz = (1 - (e.clientY - r.top) / r.height) * map.n; });   // z up (drawMinimap)
    mmLast = 0;
  };
  const gl = canvas.getContext('webgl', { antialias: true, stencil: true });
  E3.gl = gl;
  if (!gl) return;
  const vs = `attribute vec3 aP;attribute vec3 aN;attribute vec2 aU;
    uniform mat4 uVP;uniform vec3 uT;uniform float uRot;
    varying vec2 vU;varying vec3 vN;
    void main(){float cr=cos(uRot),sr=sin(uRot);
    vec3 p=vec3(aP.x*cr-aP.z*sr,aP.y,aP.x*sr+aP.z*cr)+uT;
    vN=vec3(aN.x*cr-aN.z*sr,aN.y,aN.x*sr+aN.z*cr);
    vU=aU;gl_Position=uVP*vec4(p,1.0);}`;
  const fs = `precision mediump float;
    uniform bool uTexOn;uniform sampler2D uTex;uniform vec4 uCol;uniform float uLit;
    varying vec2 vU;varying vec3 vN;
    void main(){vec4 c=uCol;
    if(uTexOn){vec4 t=texture2D(uTex,vU);if(t.a<0.5)discard;c=vec4(c.rgb*t.rgb,c.a);}
    if(uLit>0.5){vec3 L=normalize(vec3(0.35,0.8,0.5));
      float l=0.58+0.42*max(dot(normalize(vN),L),0.0);c=vec4(c.rgb*l,c.a);}
    gl_FragColor=c;}`;
  const sh = (t, s) => {
    const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x));
    return x;
  };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(pr); gl.useProgram(pr);
  E3.pr = pr;
  E3.loc = Object.fromEntries(['uVP', 'uT', 'uRot', 'uTexOn', 'uCol', 'uLit']
    .map(n => [n, gl.getUniformLocation(pr, n)]));
  E3.loc.aP = gl.getAttribLocation(pr, 'aP');
  E3.loc.aN = gl.getAttribLocation(pr, 'aN');
  E3.loc.aU = gl.getAttribLocation(pr, 'aU');
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  E3.gizmo = { box: mesh(boxGeo()), cone: mesh(coneGeo(10)), cyl: mesh(cylGeo(10)) };
  HDG.setup(gl);
  E3.things = new HDM.Painter(gl);
  E3.grid = new Lines(gl);
  HDG.HD.onChange = () => { E3.cover = true; };
  gl.useProgram(pr);
  input();
}

export function show3d(on) {
  cancelAnimationFrame(E3.raf);
  E3.on = on;
  if (on) { load(); frame(performance.now()); }
}

// ------------------------------------------------------------ gizmo geo ----
function boxGeo() {
  const v = [], q = (a, b, c, d, n) => [a, b, c, a, c, d].forEach(p => v.push(...p, ...n, 0, 0));
  const p = [[-.5, 0, -.5], [.5, 0, -.5], [.5, 0, .5], [-.5, 0, .5],
             [-.5, 1, -.5], [.5, 1, -.5], [.5, 1, .5], [-.5, 1, .5]];
  q(p[0], p[1], p[2], p[3], [0, -1, 0]); q(p[4], p[7], p[6], p[5], [0, 1, 0]);
  q(p[0], p[4], p[5], p[1], [0, 0, -1]); q(p[3], p[2], p[6], p[7], [0, 0, 1]);
  q(p[0], p[3], p[7], p[4], [-1, 0, 0]); q(p[1], p[5], p[6], p[2], [1, 0, 0]);
  return v;
}
function coneGeo(n) {
  const v = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.2832, b = (i + 1) / n * 6.2832;
    const x1 = Math.cos(a) * .5, z1 = Math.sin(a) * .5, x2 = Math.cos(b) * .5, z2 = Math.sin(b) * .5;
    v.push(0, 1, 0, 0, 1, 0, 0, 0, x1, 0, z1, x1, 0, z1, 0, 0, x2, 0, z2, x2, 0, z2, 0, 0);
    v.push(0, 0, 0, 0, -1, 0, 0, 0, x2, 0, z2, 0, -1, 0, 0, 0, x1, 0, z1, 0, -1, 0, 0, 0);
  }
  return v;
}
function cylGeo(n) {
  const v = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * 6.2832, b = (i + 1) / n * 6.2832;
    const x1 = Math.cos(a) * .5, z1 = Math.sin(a) * .5, x2 = Math.cos(b) * .5, z2 = Math.sin(b) * .5;
    v.push(x1, 0, z1, x1, 0, z1, 0, 0, x1, 1, z1, x1, 0, z1, 0, 0, x2, 1, z2, x2, 0, z2, 0, 0);
    v.push(x1, 0, z1, x1, 0, z1, 0, 0, x2, 1, z2, x2, 0, z2, 0, 0, x2, 0, z2, x2, 0, z2, 0, 0);
    v.push(0, 1, 0, 0, 1, 0, 0, 0, x1, 1, z1, 0, 1, 0, 0, 0, x2, 1, z2, 0, 1, 0, 0, 0);
  }
  return v;
}
function mesh(arr) {
  const gl = E3.gl, b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
  return { vbo: b, n: arr.length / 8 };
}

// -------------------------------------------------------------- loading ----
function tex(img) {
  const gl = E3.gl, t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // PSX-style point sampling (bilinear smears texels on steep faces)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  return t;
}

export function load() {
  if (!store.lvl || E3.entry === store.entry) return;
  E3.entry = store.entry;
  if (E3.side !== map.n) {            // a map of another size: the camera back to where all of it shows
    if (E3.side || map.n !== 64) Object.assign(E3.cam, { dist: 84 * map.n / 64, tx: map.n / 2, tz: 29 * map.n / 64 });
    E3.side = map.n;
  }
  E3.models = null; E3.texs = {}; E3.ground = null; E3.groundImg = null;
  buildTerrain();
  const entry = store.entry;
  const img = new Image();
  img.onload = () => { if (E3.entry === entry) { E3.groundImg = img; composeGround(); } };
  img.src = api.groundUrl(entry);
  api.models3d(entry).then(jd => {
    if (E3.entry !== entry || !jd.models) return;
    const gl = E3.gl;
    for (const [name, uri] of Object.entries(jd.tex || {})) {
      const im = new Image();
      im.onload = () => { E3.texs[name] = tex(im); };
      im.src = uri;
    }
    E3.models = {};
    for (const [name, batches] of Object.entries(jd.models))
      E3.models[name] = buildBatches(batches);
    // unsaved imports from other levels need their meshes too
    for (const m of store.ed.addModels || []) importModel(m.from, m.name);
  }).catch(() => store.say('⚠ The 3D models could not be loaded. Close the editor and open it again.'));
}

function buildBatches(batches) {
  const gl = E3.gl;
  return batches.map(b => {
    const n = b.p.length / 3, arr = new Float32Array(n * 8);
    for (let i = 0; i < n; i++)
      arr.set([b.p[3 * i], b.p[3 * i + 1], b.p[3 * i + 2],
               b.n[3 * i], b.n[3 * i + 1], b.n[3 * i + 2],
               b.u[2 * i], b.u[2 * i + 1]], i * 8);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    const lo = [0, 1, 2].map(k => b.p.reduce((v, q, i) => (i % 3 === k ? Math.min(v, q) : v), Infinity)), hi = [0, 1, 2].map(k => b.p.reduce((v, q, i) => (i % 3 === k ? Math.max(v, q) : v), -Infinity));
    return { vbo, n, lo, hi, tex: b.t, col: [b.c[0] / 128, b.c[1] / 128, b.c[2] / 128, 1] };
  });
}

// global models (turrets): lazy per-DAT-entry cache shared by all levels
const GLB = { meshes: new Map(), texs: new Map(), loading: new Set() };
function globalMesh(dat) {
  if (GLB.meshes.has(dat)) return GLB.meshes.get(dat);
  if (!GLB.loading.has(dat)) {
    GLB.loading.add(dat);
    api.global3d(String(dat)).then(j => {
      for (const [name, uri] of Object.entries(j.tex || {})) {
        if (GLB.texs.has(name)) continue;
        const im = new Image();
        im.onload = () => { GLB.texs.set(name, tex(im)); };
        im.src = uri;
      }
      const first = Object.values(j.models)[0];
      if (first) GLB.meshes.set(dat, buildBatches(first));
    }).catch(() => {});
  }
  return null;
}

// register a model from ANOTHER level (import preview): mesh + its textures
export function importModel(from, name) {
  api.models3d(String(from)).then(j => {
    const key = name.toUpperCase();
    if (!j.models[key] || !E3.models) return;
    for (const [tn, uri] of Object.entries(j.tex || {})) {
      if (E3.texs[tn]) continue;
      const im = new Image();
      im.onload = () => { E3.texs[tn] = tex(im); };
      im.src = uri;
    }
    if (!E3.models[key]) E3.models[key] = buildBatches(j.models[key]);
  }).catch(() => {});
}

export function reload() { E3.entry = null; if (E3.on) load(); }
export function refreshTerrainMesh() { buildTerrain(); }

// compose ground + heightmap + PTH layers into one terrain texture
export function composeGround() {
  if (!E3.gl) return;
  const v = store.view.layers;
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const x = c.getContext('2d');
  const gc = TL.groundCanvas();
  if (v.ground && gc) x.drawImage(gc, 0, 0, 2048, 2048);
  else if (v.ground && E3.groundImg) x.drawImage(E3.groundImg, 0, 0, 2048, 2048);
  else { x.fillStyle = v.ground ? '#1c2b1c' : '#3a4048'; x.fillRect(0, 0, 2048, 2048); }
  if (v.hm) {
    const hm = store.hm;
    let mn = 32767, mx = -32768;
    for (const q of hm) { if (q < mn) mn = q; if (q > mx) mx = q; }
    const stops = [[30, 60, 38], [64, 120, 66], [150, 140, 80], [190, 180, 160], [235, 235, 235]];
    const cell = 2048 / map.n;
    x.globalAlpha = v.ground ? 0.65 : 1;
    for (let r = 0; r < map.n; r++) for (let cc = 0; cc < map.n; cc++) {
      const q = (hm[r * (map.n + 1) + cc] + hm[r * (map.n + 1) + cc + 1] + hm[(r + 1) * (map.n + 1) + cc] + hm[(r + 1) * (map.n + 1) + cc + 1]) / 4;
      const t = (q - mn) / Math.max(1, mx - mn), s = t * 4 | 0, f = t * 4 - s;
      const a = stops[Math.min(3, s)], b = stops[Math.min(4, s + 1)];
      x.fillStyle = `rgb(${a.map((w, k) => Math.round(w + (b[k] - w) * f)).join(',')})`;
      x.fillRect(cc * cell, r * cell, cell + 1, cell + 1);
    }
    x.globalAlpha = 1;
  }
  if (v.pth && (store.ed.pth || store.lvl.pth)) {
    const g = store.ed.pth || b64u8(store.lvl.pth), cell = 2048 / (2 * map.n);
    for (let r = 0; r < 2 * map.n; r++) for (let cc = 0; cc < 2 * map.n; cc++) {
      const q = g[r * 2 * map.n + cc];
      if (!q) continue;
      x.fillStyle = q & 16 ? 'rgba(255,70,70,.55)' : 'rgba(255,210,60,.5)';
      x.fillRect(cc * cell, r * cell, cell, cell);
    }
  }
  if (v.kinds) paintKinds(x, 2048);
  if (E3.ground) E3.gl.deleteTexture(E3.ground);
  E3.ground = tex(c);
}

function buildTerrain() {
  const gl = E3.gl, hm = store.hm;
  if (!gl || !hm) return;
  const N = map.n, V = N + 1;
  const H = (i, j) => hm[Math.max(0, Math.min(N, j)) * V + Math.max(0, Math.min(N, i))] / 8;
  const P = new Float32Array(V * V * 8);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const o = (j * V + i) * 8;
    P[o] = i; P[o + 1] = H(i, j); P[o + 2] = j;
    // engine-style vertex normals (MAP_VNORMS) for gouraud shading
    const dx = (H(i + 1, j) - H(i - 1, j)) / 2, dz = (H(i, j + 1) - H(i, j - 1)) / 2;
    const il = 1 / Math.hypot(dx, 1, dz);
    P[o + 3] = -dx * il; P[o + 4] = il; P[o + 5] = -dz * il;
    P[o + 6] = i / N; P[o + 7] = j / N;
  }
  const I = new Uint16Array(N * N * 6), hd = HDG.shows();      // the HD ground draws its own squares
  let k = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    if (hd && HDG.HD.has[j * N + i]) continue;
    const a = j * V + i, b = a + 1, c = a + V, d = a + V + 1;
    I[k++] = a; I[k++] = b; I[k++] = c; I[k++] = b; I[k++] = d; I[k++] = c;
  }
  if (E3.terr) { gl.deleteBuffer(E3.terr.vbo); gl.deleteBuffer(E3.terr.ibo); }
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, P, gl.STATIC_DRAW);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I.subarray(0, k), gl.STATIC_DRAW);
  E3.terr = { vbo, ibo, n: k };
  E3.grid.forget();
  E3.hd = hd;
  if (hd) HDG.planes();
}

// ------------------------------------------------------------- matrices ----
function mMul(a, b) {
  const o = new Float32Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + c] * b[r * 4 + k];
    o[r * 4 + c] = s;
  }
  return o;
}
function vp(w, h) {
  const c = E3.cam;
  const ex = c.tx + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw);
  const ey = Math.max(1, c.dist * Math.sin(c.pitch));
  const ez = c.tz + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw);
  const f = [c.tx - ex, 0 - ey, c.tz - ez];
  const fl = Math.hypot(...f); f[0] /= fl; f[1] /= fl; f[2] /= fl;
  const up = [0, 1, 0];
  const s = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
  const sl = Math.hypot(...s); s[0] /= sl; s[1] /= sl; s[2] /= sl;
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
  const V = new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0,
    -(s[0] * ex + s[1] * ey + s[2] * ez), -(u[0] * ex + u[1] * ey + u[2] * ez),
    (f[0] * ex + f[1] * ey + f[2] * ez), 1]);
  const fov = 0.9, n = 0.5, fa = 600, t = Math.tan(fov / 2), a = w / h;
  const p = new Float32Array([1 / (t * a), 0, 0, 0, 0, 1 / t, 0, 0,
    0, 0, -(fa + n) / (fa - n), -1, 0, 0, -2 * fa * n / (fa - n), 0]);
  // The scene's y is the game's turned up (its RAM has y down): a mirror image of the game's world. Turned back here:
  // the screen's x flipped (the PlayStation's GTE: right-handed, y down; every rotation the game makes has a positive
  // determinant), so the 3D view shows the levels the way round the game does; screen right is then -s.
  const m = mMul(p, V);
  m[0] = -m[0]; m[4] = -m[4]; m[8] = -m[8]; m[12] = -m[12];
  E3.eye = [ex, ey, ez]; E3.fwd = f; E3.right = [-s[0], -s[1], -s[2]]; E3.up = u; E3.tanF = t; E3.aspect = a;
  return m;
}
function project(p, m, w, h) {
  const cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  if (cw <= 0) return null;
  return [(cx / cw * .5 + .5) * w, (1 - (cy / cw * .5 + .5)) * h, cw];
}
function ray(mx, my, w, h) {
  const nx = mx / w * 2 - 1, ny = 1 - my / h * 2;
  const d = [0, 1, 2].map(i =>
    E3.fwd[i] + nx * E3.tanF * E3.aspect * E3.right[i] + ny * E3.tanF * E3.up[i]);
  const l = Math.hypot(...d);
  return [d[0] / l, d[1] / l, d[2] / l];
}
// the tile coordinates under the pointer: on the ground as it is drawn, walls included; with planeY, on that level plane
function groundHit(mx, my, w, h, planeY) {
  const d = ray(mx, my, w, h), e = E3.eye, hm = store.hm;
  let t = Infinity, low = 0;
  if (planeY === undefined && hm) {
    const cut = (x, y, z, ax, ay, az, bx, by, bz) => {      // the triangle at x, y, z with these two sides (Moller-Trumbore)
      const px = d[1] * bz - d[2] * by, py = d[2] * bx - d[0] * bz, pz = d[0] * by - d[1] * bx, det = ax * px + ay * py + az * pz;
      if (Math.abs(det) < 1e-9) return;
      const sx = e[0] - x, sy = e[1] - y, sz = e[2] - z, u = (sx * px + sy * py + sz * pz) / det;
      if (u < 0 || u > 1) return;
      const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (v < 0 || u + v > 1) return;
      const far = (bx * qx + by * qy + bz * qz) / det;
      if (far > 0 && far < t) t = far;
    };
    for (let j = 0; j < map.n; j++) for (let i = 0; i < map.n; i++) {      // the same two triangles as buildTerrain
      const k = j * (map.n + 1) + i, y0 = hm[k] / 8, y1 = hm[k + 1] / 8, y2 = hm[k + map.n + 1] / 8, y3 = hm[k + map.n + 2] / 8;
      cut(i, y0, j, 1, y1 - y0, 0, 0, y2 - y0, 1);
      cut(i + 1, y3, j + 1, -1, y2 - y3, 0, 0, y1 - y3, -1);
      if (y0 < low) low = y0;
    }
  }
  // past the edge of the map: the plane under all of it, so that the answer stays outside
  if (t === Infinity) t = Math.abs(d[1]) < 1e-4 ? -1 : ((planeY === undefined ? low : planeY) - e[1]) / d[1];
  return t > 0 ? [e[0] + d[0] * t, e[2] + d[2] * t] : null;
}

// --------------------------------------------------------------- render ----
function drawMesh(m, tx, ty, tz, rot, col, texId, lit) {
  const gl = E3.gl, L = E3.loc;
  gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo);
  gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 32, 0);
  gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, 32, 12);
  gl.vertexAttribPointer(L.aU, 2, gl.FLOAT, false, 32, 24);
  gl.uniform3f(L.uT, tx, ty, tz);
  gl.uniform1f(L.uRot, rot || 0);
  gl.uniform4fv(L.uCol, col);
  gl.uniform1f(L.uLit, lit ? 1 : 0);
  if (texId) { gl.uniform1i(L.uTexOn, 1); gl.bindTexture(gl.TEXTURE_2D, texId); }
  else gl.uniform1i(L.uTexOn, 0);
  gl.drawArrays(gl.TRIANGLES, 0, m.n);
}
function drapedQuad(cx, cz, half, col) {
  const gl = E3.gl, L = E3.loc, N = 4, v = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = cx - half + 2 * half * i / N, x1 = cx - half + 2 * half * (i + 1) / N;
    const z0 = cz - half + 2 * half * j / N, z1 = cz - half + 2 * half * (j + 1) / N;
    const q = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    [q[0], q[1], q[2], q[0], q[2], q[3]].forEach(p =>
      v.push(p[0], heightAt(p[0], p[1]) + 0.06, p[1], 0, 1, 0, 0, 0));
  }
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW);
  gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 32, 0);
  gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, 32, 12);
  gl.vertexAttribPointer(L.aU, 2, gl.FLOAT, false, 32, 24);
  gl.uniform3f(L.uT, 0, 0, 0); gl.uniform1f(L.uRot, 0);
  gl.uniform4fv(L.uCol, col); gl.uniform1f(L.uLit, 0); gl.uniform1i(L.uTexOn, 0);
  gl.drawArrays(gl.TRIANGLES, 0, v.length / 8);
  gl.deleteBuffer(b);
}

const rgba = (hex, a) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).concat(a);

// a thing in its HD look, drawn with the others at the end of its round (flushThings); false: the original has to show
const things = [];
function thingHd(entry, name, x, y, z, yaw, tint, team) {
  const m = HDM.on() && HDM.model(String(entry), name, team).mesh;
  if (!m || !m.how) return false;
  things.push({ mesh: m, x, y, z, yaw, tint });
  return true;
}
// the same with one of the level's own HD models; as: {model, size, turn, up}. It stands on the ground, whatever stands there
const degrees = d => (d || 0) * Math.PI / 180;
function thingOwn(as, x, z, yaw, tint) {
  const m = OWN.model(as.model).mesh;
  if (m) things.push({ mesh: m, x, y: heightAt(x, z) + (as.up || 0), z, yaw: yaw + degrees(as.turn), size: as.size || 1, tint });
  return !!m;
}
function flushThings() {
  if (!things.length) return;
  const gl = E3.gl, L = E3.loc, w = E3.cv.width, h = E3.cv.height;
  E3.things.draw(things.splice(0), { vp: E3.vp, eye: E3.eye, right: E3.right, up: E3.up, scale: 1 / E3.tanF, w, h, line: h / 400, wide: 0.03 });
  gl.useProgram(E3.pr);
  for (const a of [L.aP, L.aN, L.aU]) gl.enableVertexAttribArray(a);
}
// the level a model comes from: this one, or the one it was taken from since the last save
const homeOf = name => { const a = (store.ed.addModels || []).find(q => q.name.toUpperCase() === name); return a ? a.from : store.entry; };

function items3() {
  // shown() in canvas world (8/tile) -> tile units for the 3D scene
  return shown(true).map(it => ({ ...it, tx: it.x / 8, tz: it.z / 8 }));
}

// the object's turn as the game makes it (ENG 800A5AC8 reads it, 80073950 builds the matrix from it negated):
// R = Ry(-t) = x' = x cos t - z sin t, z' = x sin t + z cos t, which is this shader's turn by +t; t = PND +14, or
// 2048 - (+14) when |+12| > 500
function instYaw(r1) {
  let t = (r1 >>> 16) & 0xfff;
  if (Math.abs((r1 << 16) >> 16) > 500) t = (2048 - t) & 0xfff;
  return t / 4096 * 6.2832;
}

function frame(now) {
  if (!E3.on) return;
  E3.raf = requestAnimationFrame(frame);
  travel(now);
  render();
}
setInterval(() => { if (E3.on && E3.gl) try { render(); } catch (e) { console.error(e); } }, 250);

function render() {
  const gl = E3.gl, L = E3.loc, c = E3.cv;
  if (!gl || !store.lvl) return;
  if (E3.entry !== store.entry) load();
  HDG.sync();
  if (E3.cover || E3.hd !== HDG.shows()) { E3.cover = false; buildTerrain(); }
  gl.useProgram(E3.pr);
  const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
  if (c.width !== w * dpr || c.height !== h * dpr) { c.width = w * dpr; c.height = h * dpr; }
  gl.viewport(0, 0, c.width, c.height);
  gl.clearColor(0.055, 0.057, 0.071, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const m = vp(w, h);
  gl.uniformMatrix4fv(L.uVP, false, m);
  E3.vp = m;
  gl.enableVertexAttribArray(L.aP);
  gl.enableVertexAttribArray(L.aN);
  gl.enableVertexAttribArray(L.aU);
  if (E3.terr) {
    gl.bindBuffer(gl.ARRAY_BUFFER, E3.terr.vbo);
    gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, 32, 12);
    gl.vertexAttribPointer(L.aU, 2, gl.FLOAT, false, 32, 24);
    gl.uniform3f(L.uT, 0, 0, 0); gl.uniform1f(L.uRot, 0); gl.uniform1f(L.uLit, 1);
    gl.uniform4f(L.uCol, 1, 1, 1, 1);
    if (E3.ground) { gl.uniform1i(L.uTexOn, 1); gl.bindTexture(gl.TEXTURE_2D, E3.ground); }
    else { gl.uniform1i(L.uTexOn, 0); gl.uniform4f(L.uCol, 0.22, 0.28, 0.2, 1); }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, E3.terr.ibo);
    gl.drawElements(gl.TRIANGLES, E3.terr.n, gl.UNSIGNED_SHORT, 0);
  }
  if (HDG.shows()) {
    HDG.draw(m);
    gl.useProgram(E3.pr);
    for (const a of [L.aP, L.aN, L.aU]) gl.enableVertexAttribArray(a);
  }
  if (gridShows()) {
    E3.grid.draw(m, w, h, E3.tanF);
    gl.useProgram(E3.pr);
    for (const a of [L.aP, L.aN, L.aU]) gl.enableVertexAttribArray(a);
  }
  const list = items3(), on = it => isSelected(it) || P.isLit(it);
  // real models for instances
  if (store.view.layers.obj || P.choosing('in')) {
    const teams = HDM.on() ? coloursOfThings() : new Map();
    for (const it of list) {
      if (it.k === 'hm' && !thingOwn(it.own, it.tx, it.tz, 0)) drawMesh(E3.gizmo.box, it.tx, heightAt(it.tx, it.tz), it.tz, 0, [1, 0.62, 0.9, 1], null, true);
      if (it.k !== 'in') continue;
      const name = (store.lvl.models[it.m] || '').toUpperCase();
      const ms = E3.models && E3.models[name];
      const y = (it.alt || 0) / 8;
      const yaw = instYaw(it.rot), as = OWN.standIn(name);
      if (as && thingOwn(as, it.tx, it.tz, yaw, P.isLit(it) ? [1.7, 1.5, 0.9, 1] : null)) continue;
      if (thingHd(homeOf(name), name, it.tx, y, it.tz, yaw, P.isLit(it) ? [1.7, 1.5, 0.9, 1] : null, teams.get(it.i))) continue;
      if (ms) for (const b of ms)
        drawMesh(b, it.tx, y, it.tz, yaw, P.isLit(it) ? [b.col[0] * 1.7, b.col[1] * 1.5, b.col[2] * 0.9, 1] : b.col, b.tex ? E3.texs[b.tex] : null, true);
      else drawMesh(E3.gizmo.box, it.tx, y, it.tz, yaw, [0.55, 0.55, 0.6, 1], null, true);
    }
  }
  // gizmos
  for (const it of list) {
    const isSel = on(it);
    if (it.k === 's0') {
      // the pad's square as the game has it: the crates' square around its centre (what a unit or
      // crate must be on), light unless selected (the painted pad shows through)
      const h = padHalf();
      drapedQuadRect(it.tx - h, it.tz - h, it.tx + h, it.tz + h,
        rgba(COLORS[it.i % COLORS.length], isSel ? 0.75 : 0.35));
    } else if (it.k === 'cz') {
      const c = isSel ? [0.93, 0.76, 0.28, 1] : [1, 0.5, 0.05, 0.9], w = isSel ? 0.22 : 0.12, x = it.tx, z = it.tz;
      drapedQuad(x, z, 4, [c[0], c[1], c[2], isSel ? 0.45 : 0.3]);
      for (const q of [[x - 4, z - 4, x + 4, z - 4 + w], [x - 4, z + 4 - w, x + 4, z + 4], [x - 4, z - 4, x - 4 + w, z + 4], [x + 4 - w, z - 4, x + 4, z + 4]]) drapedQuadRect(...q, c);
    } else if (it.k === 'sw') {
      drapedQuadRect(it.tx - it.w / 16, it.tz - it.h / 16, it.tx + it.w / 16, it.tz + it.h / 16, rgba(it.col, isSel ? 0.7 : 0.35));
    } else if (it.k === 'ea') {
      const [x0, z0, x1, z1] = [it.tx - it.w / 16, it.tz - it.h / 16, it.tx + it.w / 16, it.tz + it.h / 16], c = isSel ? [1, 1, 1, 1] : rgba(it.col, 1), w = 0.12;
      drapedQuadRect(x0, z0, x1, z1, rgba(it.col, isSel ? 0.5 : 0.35));
      for (const q of [[x0, z0, x1, z0 + w], [x0, z1 - w, x1, z1], [x0, z0, x0 + w, z1], [x1 - w, z0, x1, z1]]) drapedQuadRect(...q, c);
    } else if (it.k === 'tp') {
      const hw = Math.max(it.w / 16, 0.25), hh = Math.max(it.h / 16, 0.25);
      const col = it.entrance ? [0.77, 0.42, 0.94, isSel ? 0.6 : 0.32]
                              : [0.5, 0.56, 0.65, isSel ? 0.55 : 0.28];
      drapedQuadRect(it.tx - hw, it.tz - hh, it.tx + hw, it.tz + hh, col);
      if (it.entrance) {
        const dst = list.find(o => o.k === 'tp' && o.i === it.dest);
        if (dst && dst !== it) {
          gl.depthMask(false);
          drapedLine(it.tx, it.tz, dst.tx, dst.tz, [0.77, 0.42, 0.94, 0.8]);
          gl.depthMask(true);
        }
      }
    } else if (it.k === 's6') {
      // the unit's own model (its global entry, catalog s6Models), as the game places its parts; a cone while it
      // loads or when the type has none (dummies)
      const y = heightAt(it.tx, it.tz);
      const type = store.ed.s6 ? store.ed.s6.records[it.i][0] : -1;
      const dat = store.cat.s6Models && store.cat.s6Models[type];
      const hd = dat && thingHd(dat, '', it.tx, y, it.tz, 0), gm = dat && !hd ? globalMesh(dat) : null;
      if (hd || gm) {
        for (const b of gm || [])
          drawMesh(b, it.tx, y, it.tz, 0, b.col, b.tex ? GLB.texs.get(b.tex) : null, true);
        if (isSel) drawMesh(E3.gizmo.cone, it.tx, y + 1.2, it.tz, 0, [0.98, 0.79, 0.14, 0.9], null, true);
      } else {
        drawMesh(E3.gizmo.cone, it.tx, y, it.tz, 0, [0.98, 0.79, 0.14, isSel ? 1 : 0.85], null, true);
      }
    } else if (it.k === 'tr') {
      // spawn yaw = (-rot)^0x800 -> rot+0x800 in our Y-up frame
      const yaw = (((it.rot & 4095) + 2048) & 4095) / 4096 * 6.2832;
      const y = heightAt(it.tx, it.tz);
      const dat = store.ed.extra && recordModel(store.ed.extra[it.i]);
      const hd = dat && thingHd(dat, '', it.tx, y, it.tz, yaw), gm = dat && !hd ? globalMesh(dat) : null;
      if (hd || gm) {
        for (const b of gm || [])
          drawMesh(b, it.tx, y, it.tz, yaw, b.col, b.tex ? GLB.texs.get(b.tex) : null, true);
        if (isSel) drawMesh(E3.gizmo.cyl, it.tx, y, it.tz, 0, [0, 0.82, 0.83, 0.3], null, false);
      } else {
        drawMesh(E3.gizmo.cyl, it.tx, y, it.tz, yaw,
          [0, 0.82, 0.83, isSel ? 1 : 0.85], null, true);
      }
    } else if (!isScenery(it.k)) {   // a point of a PLD list
      drawMesh(it.k === 'hw' || it.k === 'bc' ? E3.gizmo.box : E3.gizmo.cone, it.tx, heightAt(it.tx, it.tz), it.tz, 0,
        rgba(it.col, isSel ? 1 : 0.85), null, true);
    }
  }
  flushThings();
  // routes, outlines and the lists the editor only shows
  gl.depthMask(false);
  lines((x0, z0, x1, z1, col, alpha) => drapedLine(x0 / 8, z0 / 8, x1 / 8, z1 / 8, rgba(col, alpha)),
    (x, z, col) => drawMesh(E3.gizmo.cone, x / 8, heightAt(x / 8, z / 8), z / 8, 0, rgba(col, 0.9), null, true));
  gl.depthMask(true);
  // selection beacon (each selected item)
  for (const it of list) {
    if (isSelected(it)) {
      const y = heightAt(it.tx, it.tz);
      drawMesh(E3.gizmo.box, it.tx, y, it.tz, 0, [1, 1, 1, 0.35], null, false);
      gl.depthMask(false);
      drawMesh(E3.gizmo.cyl, it.tx, y, it.tz, 0, [1, 1, 1, 0.18], null, false);
      gl.depthMask(true);
    }
  }
  if (P.lit && P.lit.k === 'in') drapedRing(P.lit.x / 8, P.lit.z / 8, 1.9, [0.93, 0.76, 0.28, 1], 0.3);
  if (spots) {      // what the page points at
    gl.depthMask(false);
    for (const q of spots) {
      if (q.w === undefined) drapedRing(q.x / 8, q.z / 8, 1.6, [1, 0.75, 0.38, 0.95], 0.22);
      else drapedQuadRect(q.x / 8, q.z / 8, (q.x + q.w) / 8, (q.z + q.h) / 8, [1, 0.75, 0.38, 0.5]);
    }
    gl.depthMask(true);
  }
  if (PA.rect) {    // the part of the map to keep: the rest darkened
    const [x0, z0, x1, z1] = PA.rect, dark = [0, 0, 0, 0.6];
    gl.depthMask(false);
    for (const q of [[0, 0, map.n, z0], [0, z1, map.n, map.n], [0, z0, x0, z1], [x1, z0, map.n, z1]]) if (q[2] > q[0] && q[3] > q[1]) drapedQuadRect(...q, dark, map.n);
    gl.depthMask(true);
  }
  if (store.tool === 'ai' && E3.brushPos) {
    const s = AI.A.size, q = E3.brushPos.map(v => Math.floor(v * 2 - (s - 1) / 2) / 2);
    drapedQuadRect(q[0], q[1], q[0] + s / 2, q[1] + s / 2, AI.A.mode === 'block' ? [1, 0.27, 0.27, 0.6] : [0.18, 0.84, 0.45, 0.6]);
  }
  if (store.tool === 'effect' && E3.brushPos) {
    const g = FX.preview(E3.brushPos[0] * 8, E3.brushPos[1] * 8);
    drapedQuadRect(g.x / 8, g.z / 8, (g.x + g.w) / 8, (g.z + g.h) / 8, [...g.col.map(v => v / 255), 0.7]);
  }
  drawGhost();
  // brush ring (heights tool)
  if (store.tool === 'height' && E3.brushPos) {
    gl.depthMask(false);
    drapedRing(E3.brushPos[0], E3.brushPos[1], brush.radius, [1, 1, 1, 0.7]);
    gl.depthMask(true);
  }
  if (store.tool === 'tiles' && (E3.rectA || E3.brushPos)) drawPaint();
  if (E3.selA && E3.selB) {   // the selection's rectangle (Shift+drag from empty ground)
    gl.depthMask(false);
    drapedQuadRect(Math.min(E3.selA[0], E3.selB[0]), Math.min(E3.selA[1], E3.selB[1]),
      Math.max(E3.selA[0], E3.selB[0]), Math.max(E3.selA[1], E3.selB[1]), [0.93, 0.76, 0.28, 0.35]);
    gl.depthMask(true);
  }
  drawMinimap();
  drawDisc();
  const at = (x, z, y) => project([x / 8, y, z / 8], m, w, h);
  LABELS.place(at);
  CARD.follow(at);
}

// what the paint tool would put there: its picture, on the ground or at the copy's own heights, over whatever hides it
let paintTex = null, paintN = 0;
function drawPaint() {
  const gl = E3.gl, L = E3.loc, g = TL.ghost(...(E3.rectB || E3.brushPos), E3.rectA, E3.rectB), T = TL.T.mode;
  const line = T === 'pick' ? [1, 0.84, 0.04, 1] : T === 'clone' || T === 'copy' ? [0, 0.82, 0.83, 1] : [1, 1, 1, 1];
  const y = (i, j) => (g.hm ? (g.hm[j * (g.w + 1) + i] + g.up) / 8 : heightAt(g.x + i, g.z + j)) + 0.1;
  const v = [], put = (i, j) => v.push(g.x + i, y(i, j), g.z + j, 0, 1, 0, i / g.w, j / g.h);
  for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) put(i + a, j + b);
  if (T === 'clone' && TL.T.cloneSrc) { const [cx, cz] = TL.T.cloneSrc.map(Math.floor); drapedQuadRect(cx, cz, cx + 1, cz + 1, [0, 0.82, 0.83, 0.6]); }
  if (g.canvas) {
    gl.clear(gl.DEPTH_BUFFER_BIT);
    if (paintN !== g.n) { if (paintTex) gl.deleteTexture(paintTex); paintTex = tex(g.canvas); paintN = g.n; }
  } else gl.depthMask(false);
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW);
  drawMesh({ vbo: b, n: v.length / 8 }, 0, 0, 0, 0, g.canvas ? [1, 1, 1, 0.85] : [line[0], line[1], line[2], 0.35], g.canvas ? paintTex : null, false);
  gl.deleteBuffer(b);
  gl.depthMask(true);
  if (g.things) drawPieces(g.things, g.x, g.z, (x, z) => y(Math.min(g.w, Math.round(x - g.x)), Math.min(g.h, Math.round(z - g.z))));
  // its edge
  const e = [], w = 0.07, side = (i0, j0, i1, j1) => {
    const dx = j1 === j0 ? 0 : w, dz = j1 === j0 ? w : 0, p = [[i0, j0, -1], [i1, j1, -1], [i1, j1, 1], [i0, j0, -1], [i1, j1, 1], [i0, j0, 1]];
    for (const [i, j, s] of p) e.push(g.x + i + dx * s, y(i, j) + 0.05, g.z + j + dz * s, 0, 1, 0, 0, 0);
  };
  for (let i = 0; i < g.w; i++) { side(i, 0, i + 1, 0); side(i, g.h, i + 1, g.h); }
  for (let j = 0; j < g.h; j++) { side(0, j, 0, j + 1); side(g.w, j, g.w, j + 1); }
  const b2 = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b2);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(e), gl.STREAM_DRAW);
  drawMesh({ vbo: b2, n: e.length / 8 }, 0, 0, 0, 0, line, null, false);
  gl.deleteBuffer(b2);
}

// what is being placed, under the pointer: see-through until it is put down
function drawGhost() {
  if (P.armed && E3.ghostAt) for (const [list, x, z] of P.ghosts(...E3.ghostAt.map(v => v * 8))) drawPieces(list, x / 8, z / 8, heightAt);
}
function drawPieces(list, ax, az, groundAt) {
  for (const g of list) {
    const x = ax + g.dx, z = az + g.dz, y = g.y === undefined ? groundAt(x, z) : g.y;
    if (g.square) {
      drapedQuadRect(x - g.square, z - g.square, x + g.square, z + g.square, rgba(g.col, 0.55));
      continue;
    }
    if (g.own) {
      thingOwn(g.own, x, z, g.yaw || 0, [1, 1, 1, 0.6]);
      drapedRing(x, z, 0.9, [0.93, 0.76, 0.28, 0.95], 0.1);
      continue;
    }
    const yaw = g.yaw !== undefined ? g.yaw : g.rot === undefined ? g.dat ? Math.PI : 0 : instYaw(g.rot), name = (g.model || '').toUpperCase();
    const hd = thingHd(g.dat || g.from || homeOf(name), g.dat ? '' : name, x, y, z, yaw, [1, 1, 1, 0.6], g.team);
    const ms = hd ? null : g.dat ? globalMesh(g.dat) : E3.models && E3.models[name];
    if (ms) for (const b of ms) drawMesh(b, x, y, z, yaw, [b.col[0], b.col[1], b.col[2], 0.6], b.tex ? (g.dat ? GLB.texs.get(b.tex) : E3.texs[b.tex]) : null, true);
    drapedRing(x, z, 0.9, [0.93, 0.76, 0.28, 0.95], 0.1);
  }
  flushThings();
}

// the disc that turns the view shows how the map is turned and tilted now
let disc = '';
function drawDisc() {
  const c = E3.cam, now = `rotate(${((c.yaw - Math.PI) * 57.2958).toFixed(1)} 42 42)`;
  if (now === disc) return;
  disc = now;
  document.getElementById('orbit-turn').setAttribute('transform', now);
  document.getElementById('orbit').setAttribute('aria-valuenow', Math.round((((c.yaw - Math.PI) * 57.2958) % 360 + 360) % 360));
}

function drapedLine(x0, z0, x1, z1, col) {
  const gl = E3.gl, L = E3.loc, N = 24, v = [], w = 0.12;
  const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len * w, nz = dx / len * w;
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N;
    const ax = x0 + dx * a, az = z0 + dz * a, bx = x0 + dx * b, bz = z0 + dz * b;
    const q = [[ax - nx, az - nz], [ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz]];
    [q[0], q[1], q[2], q[0], q[2], q[3]].forEach(p =>
      v.push(p[0], heightAt(p[0], p[1]) + 0.12, p[1], 0, 1, 0, 0, 0));
  }
  const b2 = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b2);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW);
  gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 32, 0);
  gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, 32, 12);
  gl.vertexAttribPointer(L.aU, 2, gl.FLOAT, false, 32, 24);
  gl.uniform3f(L.uT, 0, 0, 0); gl.uniform1f(L.uRot, 0);
  gl.uniform4fv(L.uCol, col); gl.uniform1f(L.uLit, 0); gl.uniform1i(L.uTexOn, 0);
  gl.drawArrays(gl.TRIANGLES, 0, v.length / 8);
  gl.deleteBuffer(b2);
}

function drapedQuadRect(x0, z0, x1, z1, col, most = 16) {
  const gl = E3.gl, L = E3.loc, v = [];
  const nx = Math.max(1, Math.min(most, Math.ceil(x1 - x0))), nz = Math.max(1, Math.min(most, Math.ceil(z1 - z0)));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const ax = x0 + (x1 - x0) * i / nx, bx = x0 + (x1 - x0) * (i + 1) / nx;
    const az = z0 + (z1 - z0) * j / nz, bz = z0 + (z1 - z0) * (j + 1) / nz;
    const q = [[ax, az], [bx, az], [bx, bz], [ax, bz]];
    [q[0], q[1], q[2], q[0], q[2], q[3]].forEach(p =>
      v.push(p[0], heightAt(p[0], p[1]) + 0.08, p[1], 0, 1, 0, 0, 0));
  }
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW);
  gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 32, 0);
  gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, 32, 12);
  gl.vertexAttribPointer(L.aU, 2, gl.FLOAT, false, 32, 24);
  gl.uniform3f(L.uT, 0, 0, 0); gl.uniform1f(L.uRot, 0);
  gl.uniform4fv(L.uCol, col); gl.uniform1f(L.uLit, 0); gl.uniform1i(L.uTexOn, 0);
  gl.drawArrays(gl.TRIANGLES, 0, v.length / 8);
  gl.deleteBuffer(b);
}

// ---- minimap (3D mode): ground overview + camera indicator ----
let mmLast = 0;
function drawMinimap() {
  const mm = document.getElementById('minimap');
  if (!mm || mm.hidden) return;
  const now = performance.now();
  if (now - mmLast < 150) return;
  mmLast = now;
  const x = mm.getContext('2d'), s = 160 / map.n;
  const gc = TL.groundCanvas();
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, 160, 160);
  x.setTransform(1, 0, 0, -1, 0, 160);   // z up, as the 2D view and the game have the level
  if (gc) x.drawImage(gc, 0, 0, 160, 160);
  else { x.fillStyle = '#1c2b1c'; x.fillRect(0, 0, 160, 160); }
  const c = E3.cam;
  const ex = c.tx + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw);
  const ez = c.tz + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw);
  x.strokeStyle = '#fff'; x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(ex * s, ez * s); x.lineTo(c.tx * s, c.tz * s); x.stroke();
  x.fillStyle = '#ecc248';
  x.beginPath(); x.arc(ex * s, ez * s, 4, 0, 7); x.fill();
  x.strokeStyle = '#000'; x.stroke();
  x.fillStyle = '#fff';
  x.beginPath(); x.arc(c.tx * s, c.tz * s, 3, 0, 7); x.fill();
  x.setTransform(1, 0, 0, 1, 0, 0);
}

function drapedRing(cx, cz, r, col, w = 0.08) {
  const gl = E3.gl, L = E3.loc, N = 40, v = [];
  for (let i = 0; i < N; i++) {
    const a = i / N * 6.2832, b = (i + 1) / N * 6.2832;
    const p = [[cx + Math.cos(a) * (r - w), cz + Math.sin(a) * (r - w)],
               [cx + Math.cos(a) * (r + w), cz + Math.sin(a) * (r + w)],
               [cx + Math.cos(b) * (r + w), cz + Math.sin(b) * (r + w)],
               [cx + Math.cos(b) * (r - w), cz + Math.sin(b) * (r - w)]];
    [p[0], p[1], p[2], p[0], p[2], p[3]].forEach(q =>
      v.push(q[0], heightAt(q[0], q[1]) + 0.1, q[1], 0, 1, 0, 0, 0));
  }
  const b2 = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b2);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW);
  gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 32, 0);
  gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, 32, 12);
  gl.vertexAttribPointer(L.aU, 2, gl.FLOAT, false, 32, 24);
  gl.uniform3f(L.uT, 0, 0, 0); gl.uniform1f(L.uRot, 0);
  gl.uniform4fv(L.uCol, col); gl.uniform1f(L.uLit, 0); gl.uniform1i(L.uTexOn, 0);
  gl.drawArrays(gl.TRIANGLES, 0, v.length / 8);
  gl.deleteBuffer(b2);
}

// ---------------------------------------------------------------- input ----
// the thing to choose (placing.js) under the pointer: an object by the box its model takes on the screen, the nearest to
// the eye first; a crate zone by its square on the ground
function pickChoice(mx, my) {
  const w = E3.cv.clientWidth, h = E3.cv.clientHeight, g = groundHit(mx, my, w, h);
  let best = null, bd = Infinity;
  for (const it of items3()) {
    if (!P.armed.kinds.includes(it.k)) continue;
    let d = Infinity;
    if (it.k === 'cz') { if (g && Math.abs(g[0] - it.tx) <= 4 && Math.abs(g[1] - it.tz) <= 4) d = Math.hypot(g[0] - it.tx, g[1] - it.tz); } else {
      const name = (it.raw || '').toUpperCase(), hd = HDM.on() && HDM.model(String(homeOf(name)), name).mesh;
      const ms = (E3.models && E3.models[name]) || (hd ? [hd] : [{ lo: [-0.5, 0, -0.5], hi: [0.5, 1, 0.5] }]), y = (it.alt || 0) / 8, a = instYaw(it.rot), c = Math.cos(a), s = Math.sin(a);
      const lo = [0, 1, 2].map(k => Math.min(...ms.map(b => b.lo[k]))), hi = [0, 1, 2].map(k => Math.max(...ms.map(b => b.hi[k]))), p = [];
      for (const x of [lo[0], hi[0]]) for (const u of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) p.push(project([it.tx + x * c - z * s, y + u, it.tz + x * s + z * c], E3.vp, w, h));
      if (p.some(q => !q)) continue;
      const xs = p.map(q => q[0]), ys = p.map(q => q[1]), pad = 4;
      if (mx >= Math.min(...xs) - pad && mx <= Math.max(...xs) + pad && my >= Math.min(...ys) - pad && my <= Math.max(...ys) + pad) d = Math.min(...p.map(q => q[2]));
    }
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}
function pick3(mx, my) {
  const tag = LABELS.hit(mx, my);
  if (tag) return { ...tag, tx: tag.x / 8, tz: tag.z / 8 };
  const w = E3.cv.clientWidth, h = E3.cv.clientHeight, g = groundHit(mx, my, w, h), sw = g && STAGE.switchAt(g[0] * 8, g[1] * 8);
  if (sw) return { ...sw, tx: sw.x / 8, tz: sw.z / 8 };
  let best = null, bd = 26;
  for (const it of items3()) {
    if (isScenery(it.k) && !store.view.layers.obj) continue;
    const y = it.k === 'in' ? (it.alt || 0) / 8 : heightAt(it.tx, it.tz);
    const p = project([it.tx, y + 0.4, it.tz], E3.vp, w, h);
    if (!p) continue;
    const d = Math.hypot(p[0] - mx, p[1] - my) * (isScenery(it.k) ? 1.25 : 1);
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}

// The left button does the section's work: drags a thing, or the ground to move over the map; places, paints, sculpts.
// The right button, or Alt + left, turns the view; the middle one, or Space + left, moves over the map. The wheel, or
// two fingers up and down, zooms; two fingers sideways turn.
function input() {
  const c = E3.cv;
  let d = null;      // the button held: {what, x, y: the last place, x0, y0: the first, moved}
  const local = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hit = (p, y) => { const g = groundHit(p[0], p[1], c.clientWidth, c.clientHeight, y); return g && isFinite(g[0]) && isFinite(g[1]) ? g : null; };
  const inMap = g => g && [within(g[0], 0, map.n), within(g[1], 0, map.n)];

  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('mousedown', e => {
    e.preventDefault();
    if (document.activeElement) document.activeElement.blur();
    const p = local(e), g = hit(p);
    LABELS.hover(null);
    d = { what: 'pan', x: p[0], y: p[1], x0: p[0], y0: p[1], moved: false, button: e.button, g };
    if (e.button === 2 || e.ctrlKey) { d.what = 'orbit'; d.menu = true; return; }
    if (e.button === 1 || store.space) return;
    if (P.armed) { d.place = true; return; }
    if (PA.drawing) {
      if (!g) return;
      d.what = 'area'; d.plane = heightAt(...g);
      setRect(g[0], g[1], g[0] + 0.01, g[1] + 0.01);
    } else if (store.tool === 'height') {
      if (!g) return;
      d.what = 'sculpt'; d.plane = heightAt(...g);      // stable picking plane for the stroke
      beginStroke(g[0], g[1], e.altKey);
    } else if (store.tool === 'ai') {
      if (!g) return;
      d.what = 'ai';
      store.beginGesture();
      AI.paintAt(g[0] * 8, g[1] * 8, e.altKey);
    } else if (store.tool === 'effect') {
      if (!g) return;
      d.what = 'effect'; d.plane = heightAt(...g);
      FX.press(g[0] * 8, g[1] * 8, e.altKey);
    } else if (store.tool === 'tiles') {
      if (!g) return;
      const kind = TL.press(g[0], g[1], e.altKey);
      d.what = kind || 'none';
      if (kind === 'rect') { E3.rectA = E3.rectB = g; }
    } else if (e.altKey) d.what = 'orbit';
    else {
      const it = pick3(...p);
      if (it) {
        d.item = STAGE.press(it, e.shiftKey);
        d.what = d.item ? 'move' : 'none';
        d.plane = it.k === 'in' ? (it.alt || 0) / 8 : heightAt(it.tx, it.tz);
        d.g = hit(p, d.plane);
      } else if (e.shiftKey && g) { d.what = 'box'; d.plane = heightAt(...g); E3.selA = E3.selB = g; }
    }
  });

  window.addEventListener('mousemove', e => {
    if (!E3.on || !E3.vp || !E3.tanF) return;
    const p = local(e), here = e.target === c;
    if (!d || ['sculpt', 'ai', 'paint', 'effect', 'none'].includes(d.what) || d.place) {
      const g = here ? inMap(hit(p, d ? d.plane : undefined)) : null;
      if (g) { store.mouse = [g[0] * 8, g[1] * 8]; STAGE.showCoords(...store.mouse); }
      E3.ghostAt = E3.brushPos = g;
      if (!d) {
        const choice = here && P.armed && P.armed.kinds ? pickChoice(...p) : null;
        const it = choice ? P.point(choice) : here && store.tool === 'select' && !P.armed && !PA.drawing ? pick3(...p) : null;
        if (P.lit && !choice) P.point(null);
        LABELS.hover(it, ...p);
        c.style.cursor = choice ? it.bad ? 'not-allowed' : 'pointer' : P.armed || PA.drawing || store.tool !== 'select' ? 'crosshair' : it ? 'pointer' : 'grab';
        return;
      }
      if (d.what === 'sculpt' && g) moveStroke(g[0], g[1], e.altKey);
      if (d.what === 'ai' && g) AI.paintAt(g[0] * 8, g[1] * 8, e.altKey);
      if (d.what === 'effect' && g) FX.move(g[0] * 8, g[1] * 8, e.altKey);
      if (d.what === 'paint' && g) TL.paintAt(g[0], g[1], e.altKey);
      if (!d.place) return;
    }
    if (!d.moved && Math.hypot(p[0] - d.x0, p[1] - d.y0) < 4) return;      // a click that shook a little moves nothing
    const dx = p[0] - d.x, dy = p[1] - d.y;
    d.moved = true; d.x = p[0]; d.y = p[1];
    if (d.what === 'orbit') orbit(dx, dy);
    else if (d.what === 'pan') {
      const k = E3.cam.dist * 0.0016, fx = E3.fwd[0], fz = E3.fwd[2], fl = Math.hypot(fx, fz) || 1;
      move(q => { q.tx += (fx / fl * dy - E3.right[0] * dx) * k; q.tz += (fz / fl * dy - E3.right[2] * dx) * k; });
    } else {
      const g = inMap(hit(p, d.plane));
      if (!g) return;
      if (d.what === 'move' && d.g) STAGE.moving(d.item, (g[0] - d.g[0]) * 8, (g[1] - d.g[1]) * 8);
      if (d.what === 'rect') E3.rectB = g;
      if (d.what === 'box') E3.selB = g;
      if (d.what === 'area') { setRect(d.g[0], d.g[1], g[0], g[1]); store.emit('playarea'); }
    }
  });

  window.addEventListener('mouseup', e => {
    const q = d;
    d = null;
    if (!q || !E3.on) return;
    const still = !q.moved && e.target === c;
    if (q.what === 'sculpt') endStroke();
    else if (q.what === 'effect') FX.release();
    else if (q.what === 'paint') { store.endGesture(); TL.T.cloneDelta = null; } else if (q.what === 'ai') store.endGesture();
    else if (q.what === 'rect') { const a = E3.rectA, b = E3.rectB; E3.rectA = E3.rectB = null; TL.release(a, b); } else if (q.what === 'area') { PA.drawing = false; store.emit('playarea'); } else if (q.what === 'move') STAGE.release(q.item);
    else if (q.what === 'box') {
      const a = E3.selA, b = E3.selB;
      let n = 0;
      E3.selA = E3.selB = null;
      if (!q.moved) return;
      store.apply(() => { n = selectRect(a[0] * 8, a[1] * 8, b[0] * 8, b[1] * 8, true, store.view.layers.obj); }, 'select');
      STAGE.boxed(n);
    } else if (still && q.menu) {      // a right-click that did not turn the view
      if (!P.stop() && store.tool !== 'ai') openFor(e.clientX, e.clientY, store.tool === 'select' ? pick3(q.x0, q.y0) : null, q.g && [q.g[0] * 8, q.g[1] * 8]);
    } else if (still && q.place && P.armed && P.armed.kinds) P.choose(pickChoice(q.x0, q.y0));
    else if (still && q.place) {
      const g = inMap(q.g);
      if (g) P.placeAt(g[0] * 8, g[1] * 8);
    } else if (still && !q.button && store.tool === 'select') {
      const g = inMap(q.g);
      if (g) STAGE.clickGround(g[0] * 8, g[1] * 8);
    }
  });

  c.addEventListener('dblclick', e => {   // double-click on the ground: the view goes there
    const p = local(e), g = store.tool === 'select' && !P.armed && !pick3(...p) && inMap(hit(p));
    if (g) go(q => { q.tx = g[0]; q.tz = g[1]; q.dist *= 0.7; });
  });
  c.addEventListener('wheel', e => {
    e.preventDefault();
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2) { orbit(-e.deltaX * 0.5, 0); return; }
    const f = Math.exp(wheel(e) * 0.0022), g = inMap(hit(local(e)));
    move(q => {      // towards the place under the pointer
      const was = q.dist;
      q.dist = within(q.dist * f, 6, 140);
      if (g && q.dist < was) { const k = 1 - q.dist / was; q.tx += (g[0] - q.tx) * k; q.tz += (g[1] - q.tz) * k; }
    });
  }, { passive: false });
}
