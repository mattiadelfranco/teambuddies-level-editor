// The things on an HD map (BETA) in the look of the game's HD version: trees, houses, bases, turrets, vehicles. hdmodels.wasm (the
// game's own painter, in hdmodelwork.js; tools/hd) turns the disc's models into triangles and pictures, each once, when it is first
// asked for. Both views, the palette and the pointer draw them from here. What the game doesn't redraw either keeps its original
// picture, face by face, as there.
import { api, b64u8 } from './api.js';
import { HD } from './hdground.js';
import { versionFor } from './simpler.js';

const OLD = 0, PICTURE = 1, PLAIN = 2, SMOOTH = 3, CROWN = 4, INK = 5;      // models.cpp: Kind
export const HULL = 6, PHOTO = 7;      // HULL is one of them too; PHOTO: one picture over all of a model, with its own light (ownmodels.js)
const models = new Map(), pictures = new Map(), waiting = new Map();      // models: null while they are being made
let painter = null, ids = 0, broken = false;
export const on = () => HD.on && (HD.ready || HD.again) && !broken;
export const look = () => (on() ? HD.plain ? '/hd-plain' : '/hd' : ''); // what a picture made of a thing is kept under, besides its name

async function start() {
  const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.arrayBuffer(); };
  const [wasm, arms] = await Promise.all([get('/js/hdmodels.wasm'), get('/js/hd_arms.dat')]);
  const w = new Worker('/js/hdmodelwork.js');
  w.onmessage = ({ data: d }) => {
    if (d.failed) { console.error(d.failed); missing(); d = { id: d.id, pictures: [] }; }
    for (const p of d.pictures) pictures.set(p.pic, p);
    const done = waiting.get(d.id);
    waiting.delete(d.id);
    if (done) done(d.pads || d.verts ? d : null);
  };
  w.onerror = stop;
  w.postMessage({ wasm, arms }, [wasm, arms]);
  return w;
}
let told = false;
function missing() {
  if (!told && HD.tell) HD.tell('', 'Some things on the map can’t be drawn in HD here: they show their original pictures.');
  told = true;
}
function stop() { // the original models show again
  broken = true;
  missing();
  for (const done of waiting.values()) done(null);
  waiting.clear();
}

const ask = (w, m) => { const id = ++ids; return new Promise(done => { waiting.set(id, done); w.postMessage({ id, ...m }); }); };
// the pads' pictures, for the ground: of each tile [key, u, v, palette] that is one's, [key, how it lies, 128 x 128 colours]
export async function pads(atlas, tiles) {
  try { const w = await (painter = painter || start()), d = !broken && await ask(w, { pads: tiles, atlas, plain: HD.plain }); return d ? d.pads : []; } catch (e) { stop(); return []; }
}

// a model of one of the disc's files: a level's by its name, a global entry's (no name) its largest. null: not known there. team: the
// game's number of the colour of the team whose it is; none: it has its own picture's
export function model(entry, name = '', team) {
  const key = entry + '/' + name.toUpperCase() + (HD.plain ? '/plain' : '') + (team === undefined ? '' : '/team' + team);
  if (!models.has(key)) {
    const plain = HD.plain;
    const p = (async () => {
      const w = await (painter = painter || start()), short = n => n.toUpperCase().replace(/\.[^.]*$/, '');
      const find = f => f.models.filter(([n]) => !name || short(n) === name.toUpperCase());
      let files = await api.files3d(entry), all = find(files);
      if (!all.length) all = find(files = await api.files3d(entry, true)); // brought in from another map, and saved since
      if (!all.length) return null;
      const [, data] = all.reduce((a, b) => (b[1].length > a[1].length ? b : a));
      if (broken) return null;
      const d = await ask(w, { from: entry, plain, tims: files.tims.map(([n, t]) => [n, b64u8(t)]), model: b64u8(data), team });
      return d && { verts: d.verts, parts: d.parts, how: d.how, key, lo: bound(d, Math.min, Infinity), hi: bound(d, Math.max, -Infinity) };
    })().catch(() => { stop(); return null; });
    const entry_ = { mesh: undefined, p };
    models.set(key, entry_);
    p.then(m => { entry_.mesh = m; });
  }
  return models.get(key);
}
// one model by its own bytes, for the Weapon workshop (weaponview.js): from names its pictures, team is the game's number of a colour
export async function draw(from, tims, data, team) {
  try { const w = await (painter = painter || start()); return broken ? null : await ask(w, { from, tims: tims.map(([n, t]) => [n, b64u8(t)]), model: b64u8(data), team }); } catch (e) { stop(); return null; }
}
export const picture = id => pictures.get(id);
export const keepPicture = (id, p) => pictures.set(id, p); // {w, h, canvas, repeats}, of a model made elsewhere
function bound(d, f, from) {
  const v = new Float32Array(d.verts), o = [from, from, from];
  for (const q of d.parts) if (q.kind !== INK && q.kind !== HULL) for (let i = q.first; i < q.first + q.n; i++) for (let k = 0; k < 3; k++) o[k] = f(o[k], v[i * 9 + k]);
  return o;
}

// ---------------------------------------------------------------- drawing: one for each canvas
const SUN = [-0.637, 0.700, -0.324]; // the game's light on things, from its left and front
const VS = `attribute vec3 aP;attribute vec3 aN;attribute vec2 aU;attribute vec4 aC;
  uniform mat4 uVP;uniform vec3 uT,uRight,uUp;uniform vec2 uTurn,uLine;uniform vec4 uBox;uniform highp int uKind;uniform float uWide,uSize;
  varying vec3 vN,vP;varying vec2 vU;varying vec4 vC;
  vec3 turn(vec3 v){return vec3(v.x*uTurn.x-v.z*uTurn.y,v.y,v.x*uTurn.y+v.z*uTurn.x);}
  void main(){
    vec3 p=turn(aP)*uSize+uT;vN=turn(aN);vU=aU;vC=aC;
    vec4 c=uVP*vec4(p,1.0);
    if(uKind==6){p+=vN*min(uWide,1.5*uLine.y*c.w/uBox.w);c=uVP*vec4(p,1.0);}
    if(uKind==5)c.xy+=aU*vec2(uLine.x/uLine.y,1.0)*min(uLine.y*c.w,uWide*uBox.w);
    if(uKind==4){vec3 q=p-uT-vec3(0.0,uBox.x,0.0);vU=vec2(0.5+dot(q,uRight)/(2.0*uBox.z),0.5-dot(q,uUp)/(2.0*(uBox.y*abs(uUp.y)+uBox.z*sqrt(max(0.0,1.0-uUp.y*uUp.y)))));vC.a=aU.x;}
    vP=p;gl_Position=c;}`;
// the light of the game's HD models (hd_model.cpp: LIGHT, lit), and the colours of a crown by where on it (hd_source.cpp: hd_crown)
const FS = `precision highp float;
  uniform highp int uKind;uniform sampler2D uTex;uniform vec3 uEye,uSun;uniform vec4 uTint;uniform float uTone;
  varying vec3 vN,vP;varying vec2 vU;varying vec4 vC;
  vec3 crown(float d){
    vec3 a=vec3(150.0,236.0,130.0),b=vec3(76.0,196.0,76.0),c=vec3(28.0,150.0,44.0),e=vec3(8.0,104.0,34.0),f=vec3(14.0,112.0,44.0);
    return (d<0.22?mix(a,b,d/0.22):d<0.5?mix(b,c,(d-0.22)/0.28):d<0.85?mix(c,e,(d-0.5)/0.35):mix(e,f,min(1.0,(d-0.85)/0.3)))/255.0;}
  vec3 tone(vec3 c){float grey=dot(c,vec3(0.299,0.587,0.114))*0.075;float high=max(c.r,max(c.g,c.b))*0.925+grey,k=high>0.4314?(0.4314+(high-0.4314)*0.9736)/high:1.0;return (c*0.925+grey)*k;}
  void main(){
    if(uKind==5||uKind==6){gl_FragColor=vec4(vC.rgb,uTint.a);return;}
    if(uKind==4){vec3 c=mix(crown(length(vec2((vU.x-0.36)*1.15,vU.y-0.24))),vec3(150.0,240.0,96.0)/255.0,vC.a);if(uTone>0.5)c=tone(c);gl_FragColor=vec4(c*uTint.rgb,uTint.a);return;}
    vec3 n=normalize(vN);
    if(uKind!=3&&uKind!=7&&dot(n,uEye-vP)<0.0)n=-n;
    float t=clamp((dot(n,uSun)+0.35)/1.2,0.0,1.0),l=vC.a+(1.03-vC.a)*t*t*(3.0-2.0*t);
    vec3 c=vC.rgb;
    if(uKind<2||uKind==7){vec4 q=texture2D(uTex,vU);if(q.a<0.5)discard;c*=q.rgb;}
    gl_FragColor=vec4(c*l*uTint.rgb,uTint.a);}`;

export class Painter {
  constructor(gl) {
    this.gl = gl; this.meshes = new Map(); this.texs = new Map();
    this.long = gl.getExtension('OES_element_index_uint');      // without it there are no simpler versions
    const p = this.p = gl.createProgram(), sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); };
    sh(gl.VERTEX_SHADER, VS); sh(gl.FRAGMENT_SHADER, FS);
    ['aP', 'aN', 'aU', 'aC'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    this.at = Object.fromEntries(['uVP', 'uT', 'uRight', 'uUp', 'uTurn', 'uLine', 'uBox', 'uKind', 'uWide', 'uTex', 'uEye', 'uSun', 'uTint', 'uTone', 'uSize'].map(n => [n, gl.getUniformLocation(p, n)]));
  }
  tex(id) {
    if (this.texs.has(id)) return this.texs.get(id);
    const gl = this.gl, q = pictures.get(id), t = gl.createTexture();
    this.texs.set(id, t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (q.canvas) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, q.canvas);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, q.w, q.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(q.data));
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, q.repeats ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, q.old ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, q.old ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR);
    if (!q.old) gl.generateMipmap(gl.TEXTURE_2D);
    return t;
  }
  mesh(m) {
    let o = this.meshes.get(m.key);
    if (o) return o;
    const gl = this.gl, buffer = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    o = { b: buffer(m.verts), ink: null, inkN: 0 };
    const q = m.parts.find(x => x.kind === INK);
    if (q) { // the faces eight times over, each moved a line's width on the screen another way
      const all = new Uint8Array(q.n * 36 * 8), f = new Float32Array(all.buffer);
      for (let k = 0; k < 8; k++) {
        all.set(new Uint8Array(m.verts, q.first * 36, q.n * 36), k * q.n * 36);
        for (let i = 0; i < q.n; i++) { f[(k * q.n + i) * 9 + 6] = Math.cos(k * Math.PI / 4); f[(k * q.n + i) * 9 + 7] = Math.sin(k * Math.PI / 4); }
      }
      o.ink = buffer(all); o.inkN = q.n * 8;
    }
    this.meshes.set(m.key, o);
    return o;
  }
  // the corners of a model's simpler versions, one list after the other, all faces and then all outlines of each
  corners(m) {
    const o = this.mesh(m), gl = this.gl;
    if (o.versions === m.versions) return gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.corners);
    const lists = m.versions.flatMap(v => (v.outline ? [v.faces, v.outline] : [v.faces])), all = new Uint32Array(lists.reduce((n, l) => n + l.length, 0));
    let at = 0;
    o.starts = new Map();
    for (const list of lists) { all.set(list, at); o.starts.set(list, at * 4); at += list.length; }
    o.corners = gl.createBuffer(); o.versions = m.versions;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, o.corners);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.STATIC_DRAW);
  }
  // things: [{ mesh, x, y, z, yaw, tint, size (times; 1) }]; cam: { vp, eye, right, up, scale (the picture's height for one of width at distance one), w, h, line (its width in pixels), wide (at most, in tiles) }
  draw(things, cam) {
    const gl = this.gl, L = this.at, by = new Map();
    things = things.filter(t => { // of a level's own models only what is in the picture, as fine as it is seen
      t.version = t.mesh.versions ? versionFor(t, cam) : 0;
      if (!this.long) t.version = Math.min(t.version, 0);
      return t.version >= 0;
    });
    if (!things.length) return;
    things.forEach((t, i) => { t.ref = i % 255 + 1; if (!by.has(t.mesh)) by.set(t.mesh, []); by.get(t.mesh).push(t); });
    gl.useProgram(this.p);
    for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
    gl.uniformMatrix4fv(L.uVP, false, cam.vp);
    gl.uniform3fv(L.uEye, cam.eye); gl.uniform3fv(L.uSun, cam.sun || SUN); gl.uniform3fv(L.uRight, cam.right); gl.uniform3fv(L.uUp, cam.up);
    gl.uniform2f(L.uLine, 2 * cam.line / cam.w, 2 * cam.line / cam.h); gl.uniform1f(L.uWide, cam.wide);
    gl.uniform1f(L.uTone, HD.plain ? 0 : 1); gl.uniform1i(L.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
    const bind = b => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 36, 24); gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 36, 32);
    };
    const each = (list, first, n, kind) => {
      for (const t of list) {
        gl.uniform3f(L.uT, t.x, t.y, t.z); gl.uniform2f(L.uTurn, Math.cos(t.yaw || 0), Math.sin(t.yaw || 0)); gl.uniform4fv(L.uTint, t.tint || [1, 1, 1, 1]); gl.uniform1f(L.uSize, t.size || 1);
        gl.stencilFunc(this.outside ? gl.NOTEQUAL : gl.ALWAYS, t.ref, 255);
        if (!t.version) { gl.drawArrays(gl.TRIANGLES, first, n); continue; }
        const version = t.mesh.versions[t.version - 1], corners = kind === HULL ? version.outline : version.faces;
        gl.drawElements(gl.TRIANGLES, corners.length, gl.UNSIGNED_INT, this.mesh(t.mesh).starts.get(corners));
      }
    };
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.STENCIL_TEST);
    gl.depthFunc(gl.LEQUAL);
    for (this.outside = false; ; this.outside = true) { // the things, then the black lines, outside what each has just covered
      gl.stencilOp(gl.KEEP, gl.KEEP, this.outside ? gl.KEEP : gl.REPLACE);
      for (const [m, list] of by) {
        const o = this.mesh(m);
        if (this.outside) {
          if (!o.ink || !cam.line) continue;
          bind(o.ink); gl.uniform1i(L.uKind, INK); gl.uniform4f(L.uBox, 0, 0, 0, cam.scale);
          each(list, 0, o.inkN);
          continue;
        }
        bind(o.b);
        if (list.some(t => t.version)) this.corners(m);
        for (const q of m.parts) {
          if (q.kind === INK) continue;
          gl.uniform1i(L.uKind, q.kind);
          gl.uniform4f(L.uBox, q.box[0], q.box[1], q.box[2], cam.scale);
          if (q.pic !== null) gl.bindTexture(gl.TEXTURE_2D, this.tex(q.pic));
          if (q.kind === SMOOTH || q.kind === HULL) { gl.enable(gl.CULL_FACE); gl.cullFace(q.kind === HULL ? gl.BACK : gl.FRONT); } // the view is a mirror image: the way round of a face is turned
          each(list, q.first, q.n, q.kind);
          gl.disable(gl.CULL_FACE);
        }
      }
      if (this.outside) break;
    }
    gl.disable(gl.STENCIL_TEST);
    gl.depthFunc(gl.LESS);
    for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
  }
}
