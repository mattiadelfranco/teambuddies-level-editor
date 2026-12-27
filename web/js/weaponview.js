// The Weapon workshop's picture: a Buddy in the HD look with a weapon in its hands, as it stands and as it fires. The Buddy is
// drawn by the game's own code (hdmodels.js); the weapon's HD drawing is read here, from hd_arms.dat or from what the player
// brought in, so that its colours can change at once. Where each part goes is the disc's (tools/tb_hold.py).
import { api, b64u8 } from './api.js';
import { draw as drawModel, picture } from './hdmodels.js';

const SMOOTH = 3, HULL = 6, INK = 5, OLD = 0, PICTURE = 1, SIZE = 36;      // models.cpp: Kind, Vert
const BLACK = [14, 13, 13];
const TILE = 512;
// the game's number of a team's colour, and its two shades on a weapon (hd_buddy_shapes.inc: TEAMS)
export const TEAMS = [
  { n: 0, name: 'Blue', two: [[56, 110, 182], [34, 66, 130]] }, { n: 7, name: 'Red', two: [[222, 62, 32], [150, 28, 34]] },
  { n: 2, name: 'Green', two: [[127, 174, 62], [76, 110, 38]] }, { n: 8, name: 'Yellow', two: [[226, 230, 42], [148, 150, 14]] }];

export const hex = (r, g, b) => [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
const rgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));

// ---- the port's own drawings: hd_arms.cpp, read() ----
function drawing(v, at) {
  const f = k => v.getFloat32(at + k * 4, true), a = { hash: v.getUint32(at, true).toString(16).padStart(8, '0').toUpperCase(), tagged: v.getUint16(at + 4, true) > 0, looks: [], faces: [] };
  const flags = v.getUint16(at + 10, true), looks = v.getUint16(at + 12, true), corners = v.getUint16(at + 14, true), nodes = v.getUint16(at + 16, true);
  at += 18 + (flags & 4 ? 32 : 0);
  for (let i = 0; i < looks; i++, at += 5) { const ink = v.getUint8(at + 4); a.looks.push({ rgb: [0, 1, 2].map(k => v.getUint8(at + k)), low: v.getUint8(at + 3), ink: ink & 1, team: ink >> 1 & 3 }); }
  const first = at;
  // x, y, z of a corner's place, its normal and its way for the line around, y up
  a.corner = i => { const o = first + i * 12, s = (k, by) => v.getInt8(o + 6 + k) / by; return { p: [v.getInt16(o, true) / 16 / TILE, -v.getInt16(o + 2, true) / 16 / TILE, v.getInt16(o + 4, true) / 16 / TILE], n: [s(0, 127), -s(1, 127), s(2, 127)], out: [s(3, 64), -s(4, 64), s(5, 64)] }; };
  at += corners * 12;
  for (let i = 0; i < nodes; i++) {
    const plane = [f(0), -f(1), f(2)], n = v.getUint16(at + 20, true);
    at += 24;
    for (let k = 0; k < n; k++) {
      const look = v.getUint8(at), c = v.getUint8(at + 1), at2 = at + 2;
      a.faces.push({ look: look & 127, out: look & 128 ? plane.map(x => -x) : plane, c: Array.from({ length: c }, (_, j) => v.getUint16(at2 + j * 2, true)) });
      at += 2 + 2 * c;
    }
  }
  a.end = at;
  return a;
}
let drawings = null;
const known = () => (drawings = drawings || fetch('/js/hd_arms.dat').then(r => r.arrayBuffer()).then(b => {
  const v = new DataView(b), all = new Map();
  for (let at = 8, i = v.getUint32(4, true); i; i--) { const a = drawing(v, at); at = a.end; if (!all.has(a.hash) || !a.tagged) all.set(a.hash, a); }
  return all;
}));
const own = new Map();      // the player's, by their bytes
function mine(b64) {
  if (!own.has(b64)) { const u = b64u8(b64); own.set(b64, drawing(new DataView(u.buffer, u.byteOffset, u.length), 0)); }
  return own.get(b64);
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };

// a drawing as triangles, as put_arm (tools/hd/models.cpp) makes them; colors: {of the drawing: the player's}; hot: the one to show
function meshOf(a, colors, team, hot) {
  const solid = [], hull = [];
  for (const f of a.faces) {
    const l = a.looks[f.look], was = hex(...l.rgb);
    let c = l.team ? team[l.team - 1] : colors[was] ? rgb(colors[was]) : l.rgb;
    if (hot && (l.team || was !== hot)) c = c.map(x => Math.round(x * 0.3 + 26));
    const all = f.c.map(a.corner);
    for (let j = 2; j < all.length; j++) {
      const t = [all[0], all[j - 1], all[j]];
      if (dot(cross(sub(t[1].p, t[0].p), sub(t[2].p, t[0].p)), f.out) < 0) t.reverse();
      for (const q of t) { solid.push([q.p, unit(q.n), c, l.low]); if (l.ink) hull.push([q.p, q.out, BLACK, 255]); }
    }
  }
  const all = [...solid, ...hull], b = new ArrayBuffer(all.length * SIZE), v = new DataView(b);
  all.forEach(([p, n, c, low], i) => {
    for (let k = 0; k < 3; k++) { v.setFloat32(i * SIZE + k * 4, p[k], true); v.setFloat32(i * SIZE + 12 + k * 4, n[k], true); v.setUint8(i * SIZE + 32 + k, c[k]); }
    v.setUint8(i * SIZE + 35, low);
  });
  return { verts: b, parts: [{ kind: SMOOTH, pic: null, first: 0, n: solid.length }, { kind: HULL, pic: null, first: solid.length, n: hull.length }] };
}

// ---- what is on the disc of a weapon's folder and of the Buddy, asked for once ----
const kept = new Map();
const once = (key, f) => { if (!kept.has(key)) { const p = f(); kept.set(key, p); p.catch(() => kept.delete(key)); } return kept.get(key); };
const hold = (folder, row) => once(`f${folder}/${row}`, () => api.weaponHold(folder, row));
// the colours of a weapon's drawing, those that cover most first: [{color, share}]; null: the game has no HD drawing of it
export async function colorsOf(folder, models = {}) {
  const [w, all] = await Promise.all([hold(folder, 0), known()]), area = {};
  let any = false;
  for (const p of w.parts) {
    const a = p.hash && (models[p.hash] ? mine(models[p.hash]) : all.get(p.hash));
    if (!a) continue;
    any = true;
    for (const f of a.faces) {
      const l = a.looks[f.look];
      if (l.team) continue;
      const c = f.c.map(i => a.corner(i).p), k = hex(...l.rgb);
      for (let j = 2; j < c.length; j++) area[k] = (area[k] || 0) + Math.hypot(...cross(sub(c[j - 1], c[0]), sub(c[j], c[0])));
    }
  }
  const sum = Object.values(area).reduce((a, b) => a + b, 0);
  return any ? Object.entries(area).sort((a, b) => b[1] - a[1]).map(([color, s]) => ({ color, share: s / sum })) : null;
}
// the mesh a model of the player's goes in the place of, the one in the right hand if there is; null: the game has no HD drawing there
export async function handOf(folder) {
  const [w, all] = await Promise.all([hold(folder, 0), known()]), can = w.parts.filter(p => all.has(p.hash));
  return (can.find(p => p.name === 'bone_palm_r') || can[0] || { hash: null }).hash;
}

// ---- drawing ----
const VS = `attribute vec3 aP;attribute vec3 aN;attribute vec2 aU;attribute vec4 aC;
  uniform mat4 uVP,uM;uniform float uLine;uniform highp int uKind;varying vec3 vN,vP;varying vec2 vU;varying vec4 vC;
  void main(){vec4 p=uM*vec4(aP,1.0);vN=(uM*vec4(aN,0.0)).xyz;vU=aU;vC=aC;
    if(uKind==6)p.xyz+=vN*uLine*(uVP*p).w;
    vP=p.xyz;gl_Position=uVP*p;}`;
const FS = `precision highp float;uniform highp int uKind;uniform sampler2D uTex;uniform vec3 uEye,uSun;varying vec3 vN,vP;varying vec2 vU;varying vec4 vC;
  void main(){
    if(uKind==6){gl_FragColor=vec4(vC.rgb,1.0);return;}
    vec3 n=normalize(vN),c=vC.rgb;
    if(uKind!=3&&dot(n,uEye-vP)<0.0)n=-n;
    if(uKind<2){vec4 q=texture2D(uTex,vU);if(q.a<0.5)discard;c*=q.rgb;}
    float t=clamp((dot(n,uSun)+0.35)/1.2,0.0,1.0),l=vC.a+(1.03-vC.a)*t*t*(3.0-2.0*t);
    gl_FragColor=vec4(c*l,1.0);}`;
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const matrix = p => new Float32Array([p[0], p[3], p[6], 0, p[1], p[4], p[7], 0, p[2], p[5], p[8], 0, p[9], p[10], p[11], 1]);
const turned = a => new Float32Array([Math.cos(a), 0, Math.sin(a), 0, 0, 1, 0, 0, -Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]);

class Scene {
  constructor(canvas) {
    this.cv = canvas;
    const gl = this.gl = canvas.getContext('webgl', { antialias: true, alpha: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('This browser can’t draw in 3D.');
    const p = this.p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); }
    ['aP', 'aN', 'aU', 'aC'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    this.at = Object.fromEntries(['uVP', 'uM', 'uLine', 'uKind', 'uTex', 'uEye', 'uSun'].map(n => [n, gl.getUniformLocation(p, n)]));
    this.texs = new Map(); this.things = [];
  }
  tex(id) {
    if (this.texs.has(id)) return this.texs.get(id);
    const gl = this.gl, q = picture(id), t = gl.createTexture();
    this.texs.set(id, t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, q.w, q.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(q.data));
    for (const [k, w] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, q.old ? gl.NEAREST : gl.LINEAR], [gl.TEXTURE_MIN_FILTER, q.old ? gl.NEAREST : gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, w);
    return t;
  }
  // things: [{mesh, place}], place as tb_hold.py gives it
  set(things) {
    const gl = this.gl, had = new Map(this.things.map(t => [t.mesh, t.b]));
    for (const t of things) {
      if (had.has(t.mesh)) { t.b = had.get(t.mesh); continue; }
      t.b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, t.b);
      gl.bufferData(gl.ARRAY_BUFFER, t.mesh.verts, gl.STATIC_DRAW);
      had.set(t.mesh, t.b);
    }
    const now = new Set(things.map(t => t.b));
    for (const b of had.values()) if (!now.has(b)) gl.deleteBuffer(b);
    this.things = things;
  }
  // the box of what is shown, turned by yaw: [lowest, highest]
  box(yaw, only = () => true) {
    const lo = [9, 9, 9], hi = [-9, -9, -9];
    for (const t of this.things) if (only(t)) {
      const m = mul(turned(yaw), matrix(t.place)), v = new Float32Array(t.mesh.verts);
      for (const q of t.mesh.parts) if (q.kind !== INK && q.kind !== HULL) for (let i = q.first; i < q.first + q.n; i++) for (let k = 0; k < 3; k++) {
        const x = m[k] * v[i * 9] + m[4 + k] * v[i * 9 + 1] + m[8 + k] * v[i * 9 + 2] + m[12 + k];
        lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x);
      }
    }
    return [lo, hi];
  }
  // cam: {yaw, tilt, far, at: the point looked at}
  draw(cam) {
    const gl = this.gl, L = this.at, w = this.cv.width, h = this.cv.height, tall = 0.26;      // half the height seen from a distance of one
    const f = [0, -Math.sin(cam.tilt), Math.cos(cam.tilt)], u = [0, Math.cos(cam.tilt), Math.sin(cam.tilt)], eye = cam.at.map((x, i) => x - f[i] * cam.far);
    // x to the right, y up, z away: the game's own way round
    const near = 0.05, end = 60, sx = h / w / tall, sy = 1 / tall, a = (end + near) / (end - near), b = -2 * end * near / (end - near), e = [-eye[0], -dot(u, eye), -dot(f, eye)];
    const vp = new Float32Array([sx, 0, 0, 0, 0, sy * u[1], a * f[1], f[1], 0, sy * u[2], a * f[2], f[2], sx * e[0], sy * e[1], a * e[2] + b, e[2]]);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.useProgram(this.p);
    for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
    gl.uniformMatrix4fv(L.uVP, false, vp); gl.uniform3fv(L.uEye, eye); gl.uniform3fv(L.uSun, unit([-0.55, 0.72, -0.42])); gl.uniform1i(L.uTex, 0);
    gl.uniform1f(L.uLine, (cam.line || 2.2) * 2 * tall / h);
    for (const t of this.things) {
      gl.bindBuffer(gl.ARRAY_BUFFER, t.b);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, SIZE, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, SIZE, 12);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, SIZE, 24); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, SIZE, 32);
      gl.uniformMatrix4fv(L.uM, false, mul(turned(cam.yaw), matrix(t.place)));
      for (const q of t.mesh.parts) {
        if (q.kind === INK || !q.n) continue;
        gl.uniform1i(L.uKind, q.kind);
        if (q.kind === OLD || q.kind === PICTURE) gl.bindTexture(gl.TEXTURE_2D, this.tex(q.pic));
        if (q.kind === SMOOTH || q.kind === HULL) { gl.enable(gl.CULL_FACE); gl.cullFace(q.kind === HULL ? gl.BACK : gl.FRONT); } else gl.disable(gl.CULL_FACE);
        gl.drawArrays(gl.TRIANGLES, q.first, q.n);
      }
    }
    gl.disable(gl.CULL_FACE);
  }
}

// a weapon's parts as meshes. look: {folder, row, colors, models}
const meshes = new Map();
async function weaponThings(look, team, hot) {
  const [w, all] = await Promise.all([hold(look.folder, look.row || 0), known()]), out = [];
  for (const p of w.parts) {
    if (!p.hash) continue;
    const theirs = look.models && look.models[p.hash], a = theirs ? mine(theirs) : all.get(p.hash);
    const key = a ? null : `${look.folder}/${look.row}/${p.name}`;
    if (key && !meshes.has(key)) meshes.set(key, drawModel(`weapon/${look.folder}/${look.row}`, w.tims, p.model, 0));      // no HD drawing: the game's own model
    const mesh = a ? meshOf(a, look.colors || {}, team.two, hot) : await meshes.get(key);
    if (mesh) out.push({ mesh, place: p.place, bone: p.name, weapon: true });
  }
  return { things: out, w };
}

export class WeaponView {
  constructor(canvas) {
    this.scene = new Scene(canvas); this.cv = canvas;
    this.team = 0; this.yaw = -2.6; this.tilt = 0.12; this.zoom = 1; this.frame = -1; this.turn = 0;
    new ResizeObserver(() => this.draw()).observe(canvas);
    let held = null;
    canvas.addEventListener('pointerdown', e => { held = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (!held) return;
      this.yaw += (e.clientX - held[0]) * 0.011; this.tilt = Math.max(-0.35, Math.min(1.3, this.tilt + (e.clientY - held[1]) * 0.008));
      held = [e.clientX, e.clientY]; this.draw();
    });
    canvas.addEventListener('pointerup', () => { held = null; }); canvas.addEventListener('pointercancel', () => { held = null; });
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.zoomBy(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
    canvas.addEventListener('keydown', e => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (by) { e.preventDefault(); this.yaw += by[0] * 0.2; this.tilt = Math.max(-0.35, Math.min(1.3, this.tilt + by[1] * 0.12)); this.draw(); }
      if (e.key === '+' || e.key === '-') { e.preventDefault(); this.zoomBy(e.key === '+' ? 1.15 : 1 / 1.15); }
    });
  }
  zoomBy(k) { this.zoom = Math.max(0.6, Math.min(3.5, this.zoom * k)); this.draw(); }
  async show(look, hot = null) {
    const turn = ++this.turn, team = TEAMS[this.team];
    const b = await once('buddy', api.buddyHold);
    const body = await once('buddy' + team.n, () => Promise.all(b.parts.filter(p => p.hash).map(async p => ({ mesh: await drawModel('buddy', b.tims, p.model, team.n), bone: p.name }))));
    const { things, w } = look ? await weaponThings(look, team, hot) : { things: [], w: { parts: b.parts, frames: [] } };
    if (turn !== this.turn) return;      // another was asked for since
    this.still = Object.fromEntries(w.parts.map(p => [p.name, p.place]));
    this.frames = w.frames;
    this.scene.set([...body.filter(t => t.mesh).map(t => ({ ...t, place: this.still[t.bone] || b.parts.find(p => p.name === t.bone).place })), ...things]);
    this.folder = look && look.folder;
    this.pose(-1);
  }
  pose(n) {      // a frame of the movement, or -1: standing with it
    this.frame = n;
    const at = n >= 0 && this.frames[n] || this.still;
    for (const t of this.scene.things) t.place = at[t.bone] || this.still[t.bone] || t.place;
    this.draw();
  }
  // a few shots, at the weapon's own pace: how: {wait, burst, pause} in the game's steps, 25 a second
  fire({ wait, burst, pause }) {
    cancelAnimationFrame(this.run);
    const n = this.frames.length, from = performance.now(), shots = [0];
    if (!n) return;
    for (let k = 1; k < 12; k++) { const t = shots[k - 1] + wait + (burst > 1 && k % burst === 0 || burst <= 1 ? pause : 0); if (t > 50) break; shots.push(t); }
    const last = shots[shots.length - 1] + n;
    const run = now => {
      const t = Math.floor((now - from) / 40), s = shots.filter(x => x <= t).pop();
      this.pose(t < last && t - s < n ? t - s : -1);
      if (t < last) this.run = requestAnimationFrame(run);
    };
    this.run = requestAnimationFrame(run);
  }
  draw() {
    const cv = this.cv, k = Math.min(2, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * k), h = Math.round(cv.clientHeight * k);
    if (!w || !h) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    this.scene.draw({ yaw: this.yaw, tilt: this.tilt, far: 3.5 * Math.max(1, 1.1 * h / w) / this.zoom, at: [0.06, 0.4, 0], line: 1.5 * k });
  }
}

// a picture of the weapon alone, for lists: seen from its side
let small = null, queue = Promise.resolve();
export function weaponPicture(look) {
  const job = queue.then(async () => {
    const { things } = await weaponThings(look, TEAMS[0], null);
    if (!things.length) return null;
    small = small || new Scene(Object.assign(document.createElement('canvas'), { width: 176, height: 132 }));
    const hand = things.filter(t => t.bone !== 'bone_back');
    small.set(hand.length ? hand : things);
    const yaw = -1.2, [lo, hi] = small.box(yaw), at = lo.map((x, i) => (x + hi[i]) / 2);
    small.draw({ yaw, tilt: 0.15, far: 2.1 * Math.max(hi[1] - lo[1], (hi[0] - lo[0]) * 0.75) + (hi[2] - lo[2]) / 2, at, line: 1.8 });
    return small.cv.toDataURL();
  });
  queue = job.catch(() => {});
  return job;
}
