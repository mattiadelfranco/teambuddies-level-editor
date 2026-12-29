// The Weapon workshop's picture: a Buddy in the HD look with a weapon in its hands, as it stands and as it fires. The Buddy is
// drawn by the game's own code (hdmodels.js); the weapon's HD drawing is read here, from hd_arms.dat or from what the player
// brought in, so that its colours can change at once. Where each part goes is the disc's (tools/tb_hold.py).
import { api, b64u8 } from './api.js';
import { draw as drawModel, picture } from './hdmodels.js';
import { image } from './sheet.js';
import { COLOURS } from './teamcolours.js';

const SMOOTH = 3, HULL = 6, INK = 5, OLD = 0, PICTURE = 1, SIZE = 36;      // models.cpp: Kind, Vert
const BLACK = [14, 13, 13];
const TILE = 512, ROW = 64;                                               // hd_arms.cpp: read()
// the teams a weapon is shown with: the game's number of the colour, and its two shades
const shade = c => [1, 3, 5].map(at => parseInt(c.slice(at, at + 2), 16));
export const TEAMS = [0, 7, 2, 8].map(n => ({ n, name: COLOURS[n].name[0].toUpperCase() + COLOURS[n].name.slice(1), two: [shade(COLOURS[n].cloth), shade(COLOURS[n].band)] }));

export const hex = (r, g, b) => [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
const rgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));

// ---- the port's own drawings: hd_arms.cpp, read() ----
function drawing(v, at) {
  const f = k => v.getFloat32(at + k * 4, true), a = { hash: v.getUint32(at, true).toString(16).padStart(8, '0').toUpperCase(), tagged: v.getUint16(at + 4, true) > 0, looks: [], faces: [] };
  const flags = v.getUint16(at + 10, true), looks = v.getUint16(at + 12, true), corners = v.getUint16(at + 14, true), nodes = v.getUint16(at + 16, true);
  at += 18;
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
  if (flags & ROW) at += 10 + 24 * v.getUint16(at + 2, true) * v.getUint16(at + 4, true);    // a track's or a wheel's steps: only the game turns them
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
  if (pictureOn(b64)) throw new Error('its colours are in its picture');
  if (!own.has(b64)) { const u = b64u8(b64); own.set(b64, drawing(new DataView(u.buffer, u.byteOffset, u.length), 0)); }
  return own.get(b64);
}
// a model with a picture on it, as hd_textured.cpp reads it, {faces, image}: its corners' places in the picture are `uv`
const pictureOn = b64 => b64.startsWith('VEJIV');      // "TBHT"
function painted(b64) {
  if (!own.has(b64)) own.set(b64, (async () => {
    const u = b64u8(b64), v = new DataView(u.buffer, u.byteOffset, u.length), f = i => v.getFloat32(24 + i * 4, true), line = !!(v.getUint16(6, true) & 1), low = v.getUint8(8), repeats = v.getUint8(9), points = v.getUint32(12, true), corners = v.getUint32(16, true), wide = points > 65536 ? 4 : 2, first = 48 + points * 14, faces = [];
    const im = await image(btoa(Array.from(u.subarray(first + corners * wide), x => String.fromCharCode(x)).join('')));
    const point = i => { const o = 48 + (wide === 4 ? v.getUint32(first + i * 4, true) : v.getUint16(first + i * 2, true)) * 14, at = k => (f(k) + f(3 + k) * v.getUint16(o + k * 2, true) / 65535) / TILE, n = k => v.getInt8(o + 6 + k) / 127, t = k => v.getInt16(o + 10 + k * 2, true) / 32767 * repeats; return { p: [at(0), -at(1), at(2)], n: unit([n(0), -n(1), n(2)]), t: [t(0), t(1)] }; };
    for (let i = 0; i < corners; i += 3) { const c = [0, 1, 2].map(k => point(i + k)), mid = k => (c[0].t[k] + c[1].t[k] + c[2].t[k]) / 3; faces.push({ v: c.map(q => q.p), n: c.map(q => q.n), uv: c.map(q => q.t), on: im.id, holes: true, color: im.at(mid(0), mid(1)), team: 0, low, ink: line, piece: 0 }); }
    return { faces, image: im, low };
  })());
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
  return packedMesh(solid, hull);
}
function packedMesh(solid, hull, pic = null) {
  const all = [...solid, ...hull], b = new ArrayBuffer(all.length * SIZE), v = new DataView(b);
  all.forEach(([p, n, c, low, uv], i) => {
    for (let k = 0; k < 3; k++) { v.setFloat32(i * SIZE + k * 4, p[k], true); v.setFloat32(i * SIZE + 12 + k * 4, n[k], true); v.setUint8(i * SIZE + 32 + k, c[k]); }
    if (uv) for (let k = 0; k < 2; k++) v.setFloat32(i * SIZE + 24 + k * 4, uv[k], true);
    v.setUint8(i * SIZE + 35, low);
  });
  return { verts: b, parts: [{ kind: pic ? PICTURE : SMOOTH, pic, first: 0, n: solid.length }, { kind: HULL, pic: null, first: solid.length, n: hull.length }] };
}

// ---- what is on the disc of a weapon's folder and of the Buddy, asked for once ----
const kept = new Map();
const once = (key, f) => { if (!kept.has(key)) { const p = f(); kept.set(key, p); p.catch(() => kept.delete(key)); } return kept.get(key); };
const hold = (folder, row) => once(`f${folder}/${row}`, () => api.weaponHold(folder, row));
// the colours of a weapon's drawing, those that cover most first: [{color, share}]; null: the game has no HD drawing of it
export async function colorsOf(folder, models = {}) {
  const [w, all] = await Promise.all([things(typeof folder === 'object' ? folder : { folder }), known()]), area = {};
  let any = false;
  for (const p of w.parts) {
    const a = p.hash && (models[p.hash] ? mine(models[p.hash]) : all.get(p.hash));
    if (!a || folder.only && folder.only !== p.hash) continue;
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
const TALL = 0.26;      // half the height seen from a distance of one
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
    const gl = this.gl, own = typeof id === 'object', q = own ? {} : picture(id), t = gl.createTexture();
    this.texs.set(id, t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (own) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, id);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, q.w, q.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(q.data));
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
    const pics = new Set(things.flatMap(t => t.mesh.parts.map(q => q.pic)));
    for (const [id, t] of this.texs) if (typeof id === 'object' && !pics.has(id)) { gl.deleteTexture(t); this.texs.delete(id); }      // the player's: a new one at every change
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
    const gl = this.gl, L = this.at, w = this.cv.width, h = this.cv.height, tall = TALL;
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

// ---- models built in the workshop (shapes.js) ----
const YELLOW = [236, 196, 74];
// faces of build(), in the page's own axes, as triangles; picked: the piece with a yellow line around it; on: {cv, low} of the sheet their uv is of
function builtMesh(faces, team, picked, on = null) {
  const solid = [], hull = [], key = (p, k) => k + '/' + p.map(x => Math.round(x * 4000)).join(), ways = new Map();
  for (const f of faces) {
    const t = f.t = [];
    for (let i = 1; i + 1 < f.v.length; i++) {
      const q = [0, i, i + 1], c = cross(sub(f.v[i], f.v[0]), sub(f.v[i + 1], f.v[0]));
      if (dot(c, f.n[0]) + dot(c, f.n[i]) + dot(c, f.n[i + 1]) < 0) q.reverse();
      t.push(q);
    }
    if (!f.ink) continue;
    const c = cross(sub(f.v[1], f.v[0]), sub(f.v[2], f.v[0])), n = unit(dot(c, f.n[0]) < 0 ? c.map(x => -x) : c), as = n.map(x => Math.round(x * 50)).join();
    for (const v of f.v) { const k = key(v, f.piece); if (!ways.has(k)) ways.set(k, new Map()); ways.get(k).set(as, n); }
  }
  const outs = new Map([...ways].map(([k, m]) => { const all = [...m.values()], a = unit([0, 1, 2].map(i => all.reduce((x, n) => x + n[i], 0))), c = all.reduce((x, n) => x + dot(a, n), 0) / all.length; return [k, a.map(x => x * Math.min(1.9, 1 / Math.max(c, 0.3)))]; }));
  for (const f of faces) {
    const c = on ? [255, 255, 255] : f.team ? team[f.team - 1] : rgb(f.color), line = f.piece === picked ? YELLOW : BLACK;
    for (const t of f.t) for (const i of t) { solid.push([f.v[i], f.n[i], c, on ? on.low : f.low, on && f.uv[i]]); if (f.ink) hull.push([f.v[i], outs.get(key(f.v[i], f.piece)), line, 255]); }
  }
  return packedMesh(solid, hull, on && on.cv);
}
// where a part's pieces are measured: forward, up and right of a Buddy who holds it, from the middle of the game's own drawing,
// in hundredths of a tile. to: [forward, up, right] -> the page's; from: back; way: the same for a direction
function frameOf(place, [lo, hi]) {
  const rows = [6, 3, 0].map(r => [0, 1, 2].map(c => place[r + c])), axes = [], mid = lo.map((x, i) => (x + hi[i]) / 2);
  for (const row of rows) { const k = [0, 1, 2].filter(i => !axes.some(a => a[0] === i)).sort((a, b) => Math.abs(row[b]) - Math.abs(row[a]))[0]; axes.push([k, row[k] < 0 ? -1 : 1]); }
  const way = q => { const o = [0, 0, 0]; axes.forEach(([k, s], i) => { o[k] = q[i] * s; }); return o; }, back = p => axes.map(([k, s]) => p[k] * s);
  return { way, back, to: q => way(q).map((x, i) => x / 100 + mid[i]), from: p => back(sub(p, mid)).map(x => x * 100), size: back(sub(hi, lo)).map(x => Math.abs(x) * 100) };
}
const boxOf = pts => [Math.min, Math.max].map(f => [0, 1, 2].map(k => pts.reduce((m, p) => f(m, p[k]), f === Math.min ? 1e9 : -1e9)));
const things = src => (src.shot === undefined ? hold(src.folder, src.row || 0) : once('shot' + src.shot, () => api.shotHold(src.shot)));
// the parts of a weapon, or of its shot ({shot: folder}), that the game has an HD drawing of: [{hash, name, place, frame}]
export async function partsOf(src) {
  const [w, all] = await Promise.all([things(src), known()]), out = [];
  for (const p of w.parts) if (all.has(p.hash) && !out.some(o => o.hash === p.hash)) { const a = all.get(p.hash); out.push({ hash: p.hash, name: p.name, place: p.place, frame: frameOf(p.place, boxOf(a.faces.flatMap(f => f.c.map(i => a.corner(i).p)))) }); }
  return out;
}
// a drawing as a piece of shapes.js, in the measure of `frame`: the game's of that hash, or one the player brought in
export async function pieceOf(hash, data, frame) {
  const a = data && pictureOn(data) ? await painted(data) : data ? mine(data) : (await known()).get(hash), faces = a.image ? a.faces.map(f => ({ ...f, v: f.v.map(frame.from), n: f.n.map(n => frame.back(n)) })) : a.faces.map(f => { const l = a.looks[f.look], c = f.c.map(a.corner); return { v: c.map(q => frame.from(q.p)), n: c.map(q => frame.back(unit(q.n))), color: hex(...l.rgb), team: l.team, low: l.low, ink: !!l.ink }; });
  const [lo, hi] = boxOf(faces.flatMap(f => f.v)), at = lo.map((x, i) => (x + hi[i]) / 2), size = lo.map((x, i) => Math.max(0.01, hi[i] - x));
  for (const f of faces) f.v = f.v.map(p => sub(p, at));
  return { at, size, faces };
}
// a part's faces in the page's axes, and as the numbers tb_shapes.py makes a drawing of
export const inPage = (faces, frame) => faces.map(f => ({ ...f, v: f.v.map(frame.to), n: f.n.map(n => unit(frame.way(n))) }));
export const onSheet = faces => faces.map(f => f.v.flatMap((p, i) => [...p.map(x => +x.toFixed(6)), ...f.n[i].map(x => +x.toFixed(3)), ...f.uv[i].map(x => +x.toFixed(5))]));
export const asNumbers = faces => faces.map(f => [f.color, f.team, f.low, f.ink ? 1 : 0, f.v.flatMap((p, i) => [...p.map(x => +x.toFixed(6)), ...f.n[i].map(x => +x.toFixed(3))])]);

// a weapon's parts as meshes. look: {folder, row, colors, models, textured}, or {shot: folder, ...}; built: {hash: {faces of inPage(), on: their sheet or null}}, with `picked`
const meshes = new Map();
async function weaponThings(look, team, hot) {
  const [w, all] = await Promise.all([things(look), known()]), out = [];
  for (const p of w.parts) {
    if (!p.hash) continue;
    const built = look.built && look.built[p.hash], pictured = !built && look.textured && look.textured[p.hash];
    if (built) { out.push({ mesh: builtMesh(built.faces, team.two, look.picked, built.on), place: p.place, bone: p.name, weapon: true, faces: built.faces, hash: p.hash }); continue; }
    if (pictured) { const a = await painted(pictured); out.push({ mesh: builtMesh(a.faces, team.two, -1, { cv: a.image.cv, low: a.low }), place: p.place, bone: p.name, weapon: true }); continue; }
    const theirs = look.models && look.models[p.hash], a = theirs ? mine(theirs) : all.get(p.hash);
    const key = a ? null : `${look.shot ?? look.folder}/${look.row}/${p.name}`;
    if (key && !meshes.has(key)) meshes.set(key, drawModel(`weapon/${look.folder}/${look.row}`, w.tims, p.model));      // no HD drawing: the game's own model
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
    let held = null;      // tool: {down, move, up}: what the pointer does before it turns the view; down says if it is its own
    canvas.addEventListener('pointerdown', e => { canvas.focus({ preventScroll: true }); if (this.tool && this.tool.down(e)) { canvas.setPointerCapture(e.pointerId); return; } held = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (this.tool && this.tool.move(e)) return;
      if (!held) return;
      this.yaw += (e.clientX - held[0]) * 0.011; this.tilt = Math.max(-0.35, Math.min(1.3, this.tilt + (e.clientY - held[1]) * 0.008));
      held = [e.clientX, e.clientY]; this.draw();
    });
    for (const end of ['pointerup', 'pointercancel']) canvas.addEventListener(end, () => { held = null; if (this.tool) this.tool.up(); });
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.zoomBy(Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
    canvas.addEventListener('keydown', e => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (by) { e.preventDefault(); this.yaw += by[0] * 0.2; this.tilt = Math.max(-0.35, Math.min(1.3, this.tilt + by[1] * 0.12)); this.draw(); }
      if (e.key === '+' || e.key === '-') { e.preventDefault(); this.zoomBy(e.key === '+' ? 1.15 : 1 / 1.15); }
    });
  }
  zoomBy(k) { this.zoom = Math.max(0.6, Math.min(3.5, this.zoom * k)); this.draw(); }
  // look.flies: {shot: folder, models, colors, hover}: what it fires, seen as Fire is pressed; hover: also standing before the weapon
  async show(look, hot = null) {
    const turn = ++this.turn, team = TEAMS[this.team];
    const b = await once('buddy', api.buddyHold);
    this.look = look;
    const alone = look && (look.shot !== undefined || look.alone);
    const body = alone ? [] : await once('buddy' + team.n, () => Promise.all(b.parts.filter(p => p.hash).map(async p => ({ mesh: await drawModel('buddy', b.tims, p.model, team.n), bone: p.name }))));
    const { things, w } = look ? await weaponThings(look, team, hot) : { things: [], w: { parts: b.parts, frames: [] } };
    const shot = look && look.flies ? (await weaponThings(look.flies, team, null).catch(() => ({ things: [] }))).things : [];
    if (turn !== this.turn) return;      // another was asked for since
    cancelAnimationFrame(this.run);
    this.still = Object.fromEntries(w.parts.map(p => [p.name, p.place]));
    this.frames = w.frames || [];
    this.scene.set([...body.filter(t => t.mesh).map(t => ({ ...t, place: this.still[t.bone] || b.parts.find(p => p.name === t.bone).place })), ...things]);
    this.held = this.scene.things;
    const [lo, hi] = things.length ? this.scene.box(0, t => t.weapon && t.bone !== 'bone_back') : [[0, 0, 0], [0, 0, 0]];
    this.mouth = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]];
    this.shot = shot;
    this.hover = !!(look && look.flies && look.flies.hover);
    this.fly(this.hover ? [0.3] : []);
    this.pose(-1);
  }
  // what was fired, that far from the weapon each, in tiles; thrown things fall
  fly(all) {
    const fall = this.look && this.look.flies && this.look.flies.arc ? (d => d * 0.7 - d * d * 0.5) : () => 0;
    this.scene.set([...this.held, ...all.flatMap(d => this.shot.map(t => ({ ...t, bone: '', place: [...t.place.slice(0, 9), this.mouth[0], this.mouth[1] + (d > 0.3 ? fall(d - 0.3) : 0), this.mouth[2] + d] })))]);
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
      const out = shots.map(x => ((now - from) / 40 - x) * 0.09).filter(d => d > 0 && d < 2.4);
      this.fly(out.length || t < last ? out.map(d => d + 0.1) : this.hover ? [0.3] : []);
      this.pose(t < last && t - s < n ? t - s : -1);
      if (t >= last && out.length) this.run = requestAnimationFrame(run);
      if (t < last) this.run = requestAnimationFrame(run);
    };
    this.run = requestAnimationFrame(run);
  }
  draw() {
    const cv = this.cv, k = Math.min(2, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * k), h = Math.round(cv.clientHeight * k);
    if (!w || !h) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    let at = [0.06, 0.4, 0], far = 3.5 * Math.max(1, 1.1 * h / w);
    if (this.hover && this.shot.length) {      // room for the shot before the weapon: the middle goes that way
      const m = turned(this.yaw), z = (this.mouth[2] + 0.3) * 0.55;
      at = [m[8] * z, 0.4, m[10] * z]; far *= 1.3;
    }
    if (this.close) {      // near the part that is being made: its middle stays where it is as the view turns
      const { place, frame, wide } = this.close, m = mul(turned(this.yaw), matrix(place)), p = frame.to([0, 0, 0]);
      at = [0, 1, 2].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
      far = wide * 3.6 * Math.max(1, h / w);
    }
    this.cam = { at, far: far / this.zoom, k, w, h };
    this.scene.draw({ yaw: this.yaw, tilt: this.tilt, far: this.cam.far, at, line: 1.5 * k });
    if (this.drawn) this.drawn();
  }
  // where a place of a part's own is on the page's picture: [x, y, how far] in its pixels
  seen(p, place) {
    const m = mul(turned(this.yaw), matrix(place)), { at, far, k, w, h } = this.cam, q = [0, 1, 2].map(i => m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i] - at[i]);
    const s = Math.sin(this.tilt), c = Math.cos(this.tilt), z = -s * q[1] + c * q[2] + far, y = c * q[1] + s * q[2];
    return [(w / 2 + q[0] / z / TALL * h / 2) / k, (h / 2 - y / z / TALL * h / 2) / k, z];
  }
  // a movement on the page, in its pixels, at the depth of the part being made: [across, up, toward] of the view as its frame's forward, up, right
  pulled(dx, dy) { const s = 2 * TALL * this.cam.far * this.cam.k / this.cam.h * 100, a = this.axes(); return [0, 1, 2].map(i => a.right[i] * dx * s - a.up[i] * dy * s); }
  axes() {
    const m = mul(turned(this.yaw), matrix(this.close.place)), s = Math.sin(this.tilt), c = Math.cos(this.tilt), back = v => this.close.frame.back([0, 1, 2].map(i => m[i * 4] * v[0] + m[i * 4 + 1] * v[1] + m[i * 4 + 2] * v[2]));
    return { right: back([1, 0, 0]), up: back([0, c, s]), toward: back([0, s, -c]) };
  }
  // the piece under a place of the page's picture, -1 none
  at(x, y) {
    let best = [1e9, -1];
    for (const t of this.scene.things) for (const f of t.faces || []) {
      if (!f.ink) continue;
      const q = f.v.map(p => this.seen(p, t.place));
      let sign = 0, inside = true;
      for (let i = 0; i < q.length && inside; i++) { const a = q[i], b = q[(i + 1) % q.length], z = Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])); if (z && sign && z !== sign) inside = false; sign = sign || z; }
      const far = q.reduce((s, p) => s + p[2], 0) / q.length;
      if (inside && sign && far < best[0]) best = [far, f.piece];
    }
    return best[1];
  }
}

// a picture of the weapon alone, for lists: seen from its side
const scenes = new Map();
let queue = Promise.resolve();
function pictured(look, width, height, done) {
  const job = queue.then(async () => {
    const { things } = await weaponThings(look, TEAMS[0], null);
    if (!things.length) return null;
    const size = width + 'x' + height;
    if (!scenes.has(size)) scenes.set(size, new Scene(Object.assign(document.createElement('canvas'), { width, height })));
    const small = scenes.get(size), hand = things.filter(t => t.bone !== 'bone_back');
    small.set(hand.length && look.shot === undefined ? hand : things);
    const yaw = -1.2, [lo, hi] = small.box(yaw), at = lo.map((x, i) => (x + hi[i]) / 2);
    small.draw({ yaw, tilt: 0.15, far: 2.1 * Math.max(hi[1] - lo[1], (hi[0] - lo[0]) * height / width) + (hi[2] - lo[2]) / 2, at, line: 1.8 * height / 132 });
    return done(small.cv);
  });
  queue = job.catch(() => {});
  return job;
}
export const weaponPicture = look => pictured(look, 176, 132, cv => cv.toDataURL());
export const weaponIcon = look => pictured(look, 256, 256, cv => {      // the same as the game's icon of it: 64 x 64, base64
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, 64, 64);
  return c.toDataURL('image/png').split(',')[1];
});
