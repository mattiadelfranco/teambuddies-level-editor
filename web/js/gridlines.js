// The grid's lines as the two views draw them (grid.js says where they are). Each line is a light one on a wider dark one,
// so that it is seen on snow and in the dark alike, and as thick from near as from afar.
import { store } from './store.js';
import { map } from './size.js';
import { EVERY, rank, strength } from './grid.js';

// by a line's rank: its colour (r, g, b, a) and its width in CSS pixels
const LIGHT = [[1, 1, 1, 0.42], [1, 1, 1, 0.8], [1, 0.82, 0.25, 1]], WIDE = [1, 1.6, 3];
const DARK = [[0, 0, 0, 0.22], [0, 0, 0, 0.4], [0, 0, 0, 0.75]], EDGE = 2;      // EDGE: how much wider the dark one is
const css = (c, a) => `rgba(${c.slice(0, 3).map(v => v * 255).join(',')},${c[3] * a})`;

// from above; px: a CSS pixel in world units, the canvas being set to them
export function paint(ctx, px) {
  for (let r = 0; r < 3; r++) {
    const a = strength(r, 8 / px);
    if (!a) continue;
    ctx.beginPath();
    for (let i = 0; i <= map.n; i++) {
      if (rank(i) !== r) continue;
      ctx.moveTo(i * 8, 0); ctx.lineTo(i * 8, map.w);
      ctx.moveTo(0, i * 8); ctx.lineTo(map.w, i * 8);
    }
    ctx.strokeStyle = css(DARK[r], a); ctx.lineWidth = (WIDE[r] + EDGE) * px; ctx.stroke();
    ctx.strokeStyle = css(LIGHT[r], a); ctx.lineWidth = WIDE[r] * px; ctx.stroke();
  }
}

// ---- in 3D: a ribbon along each tile's side, laid on the ground's own corners and given its width on the screen ----
const VERTEX = `attribute vec3 aP;attribute vec3 aQ;attribute vec2 aS;
  uniform mat4 uVP;uniform vec2 uHalf;uniform float uTile;uniform float uEdge;uniform vec4 uCol[3];uniform float uWide[3];
  varying vec4 vC;
  void main(){
    vec4 a=uVP*vec4(aP,1.0),b=uVP*vec4(aQ,1.0);
    if(b.w<0.5&&a.w>0.5)b=mix(a,b,(a.w-0.5)/(a.w-b.w));      // its other end is behind the eye
    int r=int(aS.y+0.5);
    vec4 c=r==0?uCol[0]:r==1?uCol[1]:uCol[2];
    float wide=(r==0?uWide[0]:r==1?uWide[1]:uWide[2])+uEdge,tile=uTile/max(a.w,0.5);
    c.a*=r==2?1.0:clamp(((r==1?${EVERY}.0:1.0)*tile-4.0)/6.0,0.0,1.0);      // strength() in grid.js
    vec2 way=(b.xy/max(b.w,0.5)-a.xy/max(a.w,0.5))*uHalf;
    way/=max(length(way),0.0001);
    a.xy+=vec2(-way.y,way.x)*aS.x*wide*0.5/uHalf*a.w;
    vC=c;gl_Position=a;}`;
const FRAGMENT = 'precision mediump float;varying vec4 vC;void main(){gl_FragColor=vC;}';
const ABOVE = 0.04;      // over the ground, in tiles

export class Lines {
  constructor(gl) {
    this.gl = gl;
    this.buffer = null;
    const p = this.program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    ['aP', 'aQ', 'aS'].forEach((name, i) => gl.bindAttribLocation(p, i, name));
    gl.linkProgram(p);
    this.at = Object.fromEntries(['uVP', 'uHalf', 'uTile', 'uEdge', 'uCol', 'uWide'].map(n => [n, gl.getUniformLocation(p, n)]));
  }

  // the ground's shape changed: made again when they are next drawn
  forget() { if (this.buffer) this.gl.deleteBuffer(this.buffer); this.buffer = null; }

  make() {
    const gl = this.gl, n = map.n, v = new Float32Array(2 * n * (n + 1) * 6 * 8);
    const corner = (x, z) => [x, store.hm[z * map.c + x] / 8 + ABOVE, z];
    let o = 0;
    const side = (a, b, r) => {      // two triangles: at each corner the other end, and which side of the line it goes to
      for (const [p, q, s] of [[a, b, 1], [a, b, -1], [b, a, 1], [a, b, 1], [b, a, 1], [b, a, -1]]) { v.set(p, o); v.set(q, o + 3); v[o + 6] = s; v[o + 7] = r; o += 8; }
    };
    for (let r = 0; r < 3; r++) for (let i = 0; i <= n; i++) {      // the strong ones last, over the others
      if (rank(i) !== r) continue;
      for (let k = 0; k < n; k++) { side(corner(i, k), corner(i, k + 1), r); side(corner(k, i), corner(k + 1, i), r); }
    }
    this.count = o / 8;
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
  }

  // vp: the view's matrix; w, h: its size in CSS pixels; tanF: half its height seen from a distance of 1
  draw(vp, w, h, tanF) {
    const gl = this.gl, at = this.at;
    gl.useProgram(this.program);
    if (!this.buffer) this.make();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    [[3, 0], [3, 12], [2, 24]].forEach(([size, from], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 32, from); });
    gl.uniformMatrix4fv(at.uVP, false, vp);
    gl.uniform2f(at.uHalf, w / 2, h / 2);
    gl.uniform1f(at.uTile, h / 2 / tanF);
    gl.uniform1fv(at.uWide, WIDE);
    gl.depthMask(false);
    for (const [colours, edge] of [[DARK, EDGE], [LIGHT, 0]]) {
      gl.uniform4fv(at.uCol, colours.flatMap((c, r) => (store.view.grid || r === 2 ? c : [0, 0, 0, 0])));
      gl.uniform1f(at.uEdge, edge);
      gl.drawArrays(gl.TRIANGLES, 0, this.count);
    }
    gl.depthMask(true);
  }
}
