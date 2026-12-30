// The map from above: ground, layers and markers, with the view's transform (mirrored, turned, zoomed) in the canvas
// matrix so picking stays exact. Left drag on the ground or right drag moves over it, the wheel zooms, Shift + drag
// selects.
import { store } from './store.js';
import { items, shown, owner, isScenery, isSelected, padHalf, selectRect } from './items.js';
import { api, b64u8 } from './api.js';
import { brush, beginStroke, moveStroke, endStroke, strokeActive } from './terrain.js';
import * as TL from './tiles.js';
import * as AI from './aiwalk.js';
import * as FX from './effects.js';
import { paint as paintKinds } from './surface.js';
import { catalogPicture } from './catalog.js';
import * as P from './placing.js';
import * as LABELS from './labels.js';
import * as CARD from './card.js';
import * as STAGE from './stage.js';
import { COLORS, coloursOfThings } from './teams.js';
import { PA, setRect } from './playarea.js';
import { openFor } from './ctxmenu.js';
import { lines } from './mappanel.js';
import { spots } from './spots.js';
import { paint as paintGrid } from './gridlines.js';
import { shows as gridShows } from './grid.js';
import { map as MAP } from './size.js';
import * as HDM from './hdmodels.js';
import { standIn } from './ownmodels.js';

// the world is 8 units a tile: MAP.w across (512 on one of the game's maps)

let cv, ctx, ground = null, groundEntry = null;
let drag = null;        // the button held: {pan} the map, {place}, {area}, {box}, {tile}, {paint}, {ai} or {item: stage.js}
let cursor = null;      // the pointer in world units, null when it is not on the map
let px = 1;             // a CSS pixel in world units

function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
export function modelColor(n) {
  if (/BSE|BASE/i.test(n) && !/flag/i.test(n)) return '#ff3b30';
  if (/flag/i.test(n)) return '#ffd60a';
  return `hsl(${hash(n) % 360} 70% 60%)`;
}

// world(512) -> canvas px matrix honoring the view options
function matrix() {
  const v = store.view, s = Math.min(cv.width, cv.height) * 0.94 / MAP.w * v.zoom;
  const r = v.rot * Math.PI / 180, co = Math.cos(r) * s, si = Math.sin(r) * s;
  const mx = v.mirrorX ? -1 : 1, my = v.mirrorY ? -1 : 1;
  const a = co * mx, b = si * mx, c = -si * my, d = co * my;
  px = devicePixelRatio / s;
  return { a, b, c, d, e: cv.width / 2 - a * v.cx - c * v.cz, f: cv.height / 2 - b * v.cx - d * v.cz };
}
function invApply(m, px, py) {
  const det = m.a * m.d - m.b * m.c;
  const x = px - m.e, y = py - m.f;
  return [(m.d * x - m.c * y) / det, (m.a * y - m.b * x) / det];
}
function apply(m, x, y) {
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
}

function evtWorld(e) {
  const r = cv.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width * cv.width;
  const py = (e.clientY - r.top) / r.height * cv.height;
  return invApply(matrix(), px, py);
}

// a place of the map on the page, for the names and the card
const screen = m => (x, z) => apply(m, x, z).map(q => q / devicePixelRatio);

export function draw() {
  if (!store.lvl || !ctx || store.view.mode !== '2d') return;
  const w = Math.round(cv.clientWidth * devicePixelRatio), h = Math.round(cv.clientHeight * devicePixelRatio);
  if (!w || !h) return;
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const m = matrix(), v = store.view;
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);

  const gc = TL.groundCanvas();
  ctx.imageSmoothingEnabled = !!TL.T.look;      // the HD ground's pictures are smooth ones
  if (v.layers.ground && gc) ctx.drawImage(gc, 0, 0, MAP.w, MAP.w);
  else if (v.layers.ground) { ctx.fillStyle = '#1c2b1c'; ctx.fillRect(0, 0, MAP.w, MAP.w); }
  ctx.imageSmoothingEnabled = false;

  if (v.layers.hm) drawHeightmap();
  if (v.layers.pth) drawPth();
  if (v.layers.kinds) paintKinds(ctx, MAP.w);
  if (gridShows()) paintGrid(ctx, px);
  drawSections();
  drawMarkers();
  if (PA.rect) {   // the play area: what is cut away darkened
    const [x0, z0, x1, z1] = PA.rect.map(v => v * 8);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, MAP.w, z0); ctx.fillRect(0, z1, MAP.w, MAP.w - z1);
    ctx.fillRect(0, z0, x0, z1 - z0); ctx.fillRect(x1, z0, MAP.w - x1, z1 - z0);
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2 * px;
    ctx.strokeRect(x0, z0, x1 - x0, z1 - z0);
  }
  if (spots) drawSpots();
  if (drag && drag.box && drag.moved) {   // the selection rectangle being dragged
    const [x0, z0, x1, z1] = drag.box, lw = 1.5 * px;
    ctx.fillStyle = 'rgba(236,194,72,0.14)'; ctx.strokeStyle = '#ecc248'; ctx.lineWidth = lw;
    ctx.fillRect(x0, z0, x1 - x0, z1 - z0); ctx.strokeRect(x0, z0, x1 - x0, z1 - z0);
  }
  drawGhost();
  // AI-walk tool: half-tile brush cursor
  if (store.tool === 'ai' && cursor) {
    const s = AI.A.size, h = (s - 1) / 2;
    const x = Math.floor(cursor[0] / 4 - h) * 4, z = Math.floor(cursor[1] / 4 - h) * 4;
    ctx.strokeStyle = AI.A.mode === 'block' ? '#ff4646' : '#2ed573';
    ctx.lineWidth = 1.5 * px;
    ctx.strokeRect(x, z, s * 4, s * 4);
  }
  if (store.tool === 'effect' && cursor) {
    const g = FX.preview(...cursor);
    ctx.fillStyle = `rgba(${g.col},.45)`; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * px;
    ctx.fillRect(g.x, g.z, g.w, g.h); ctx.strokeRect(g.x, g.z, g.w, g.h);
  }
  // brush cursor (heights tool)
  if (store.tool === 'height' && cursor) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.5 * px;
    ctx.setLineDash([4 * px, 3 * px]);
    ctx.beginPath();
    ctx.arc(cursor[0], cursor[1], brush.radius * 8, 0, 7);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // tiles tool: animated-tile badges, hovered tile, fill-rect preview
  if (store.tool === 'tiles') {
    ctx.fillStyle = 'rgba(80,200,255,0.35)';
    for (const i of store.lvl.animTiles)
      ctx.fillRect((i % MAP.n) * 8 + 2.5, (i / MAP.n | 0) * 8 + 2.5, 3, 3);
    const lw = 1.5 * px, at = drag && drag.tile ? drag.tile[1] : cursor && cursor.map(v => v / 8);
    if (at && !(drag && drag.paint)) {
      const g = TL.ghost(...at, ...(drag && drag.tile || [])), r = [g.x * 8, g.z * 8, g.w * 8, g.h * 8];
      ctx.globalAlpha = 0.85;
      if (g.canvas) ctx.drawImage(g.canvas, ...r);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = TL.T.mode === 'pick' ? '#ffd60a' : TL.T.mode === 'clone' ? '#00d2d3' : '#fff';
      ctx.lineWidth = lw;
      if (g.hm) ctx.setLineDash([4 * px, 3 * px]);
      ctx.strokeRect(...r);
      ctx.setLineDash([]);
      if (g.things) drawPieces(g.things, r[0], r[1]);
    }
    if (TL.T.cloneSrc) {
      ctx.strokeStyle = 'rgba(0,210,211,0.9)'; ctx.lineWidth = lw;
      ctx.setLineDash([3 * px, 2 * px]);
      ctx.strokeRect(Math.floor(TL.T.cloneSrc[0]) * 8, Math.floor(TL.T.cloneSrc[1]) * 8, 8, 8);
      ctx.setLineDash([]);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const at = screen(m);
  LABELS.place(at);
  CARD.follow(at);
}

// what is being placed, under the pointer
function drawGhost() {
  if (P.armed && cursor) for (const at of P.ghosts(...cursor)) drawPieces(...at);
}
function drawPieces(list, ax, az) {
  for (const g of list) {
    const x = ax + g.dx * 8, z = az + g.dz * 8;
    if (g.square) {
      const h = g.square * 8;
      ctx.globalAlpha = 0.35; ctx.fillStyle = g.col; ctx.fillRect(x - h, z - h, 2 * h, 2 * h);
      ctx.globalAlpha = 1; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * px; ctx.strokeRect(x - h, z - h, 2 * h, 2 * h);
    } else {
      ctx.beginPath(); ctx.arc(x, z, Math.max(5 * px, 3), 0, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * px; ctx.stroke();
    }
  }
}

function drawSpots() {
  ctx.strokeStyle = '#ffc061'; ctx.fillStyle = 'rgba(255,192,97,0.3)'; ctx.lineWidth = 3 * px;
  for (const s of spots) {
    if (s.w === undefined) {
      ctx.beginPath(); ctx.arc(s.x, s.z, 11, 0, 7); ctx.fill(); ctx.stroke();
    } else {
      ctx.fillRect(s.x, s.z, s.w, s.h); ctx.strokeRect(s.x, s.z, s.w, s.h);
      if (Math.max(s.w, s.h) < 24) {   // a small zone: a ring to find it by
        ctx.beginPath(); ctx.arc(s.x + s.w / 2, s.z + s.h / 2, 20, 0, 7); ctx.stroke();
      }
    }
  }
}
function heightColor(t) {
  const stops = [[30, 60, 38], [64, 120, 66], [150, 140, 80], [190, 180, 160], [235, 235, 235]];
  const x = t * (stops.length - 1), i = Math.min(stops.length - 2, x | 0), f = x - i;
  return stops[i].map((a, k) => Math.round(a + (stops[i + 1][k] - a) * f));
}

function drawHeightmap() {
  const hm = store.hm;
  let mn = 32767, mx = -32768;
  for (const q of hm) { if (q < mn) mn = q; if (q > mx) mx = q; }
  const cell = MAP.w / MAP.n;
  for (let r = 0; r < MAP.n; r++) for (let c = 0; c < MAP.n; c++) {
    const q = (hm[r * MAP.c + c] + hm[r * MAP.c + c + 1] + hm[(r + 1) * MAP.c + c] + hm[(r + 1) * MAP.c + c + 1]) / 4;
    let col = heightColor((q - mn) / Math.max(1, mx - mn));
    const shade = 1 + (hm[r * MAP.c + c] - hm[r * MAP.c + Math.max(0, c - 1)]) * 0.03;
    col = col.map(x => Math.max(0, Math.min(255, Math.round(x * shade))));
    ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${store.view.layers.ground ? 0.65 : 1})`;
    ctx.fillRect(c * cell, r * cell, cell + 0.5, cell + 0.5);
  }
}

function drawPth() {
  const g = (store.ed && store.ed.pth) || (store.lvl.pth && b64u8(store.lvl.pth));
  if (!g) return;
  const cell = MAP.w / MAP.h;
  for (let r = 0; r < MAP.h; r++) for (let c = 0; c < MAP.h; c++) {
    const v = g[r * MAP.h + c];
    if (!v) continue;
    // red = blocked for the AI (bit 16); yellow = vanilla AI hints (2/3/5…)
    ctx.fillStyle = v & AI.BLOCKED ? 'rgba(255,70,70,.55)' : 'rgba(255,210,60,.5)';
    ctx.fillRect(c * cell, r * cell, cell, cell);
  }
}

function drawSections() {   // routes, outlines and the lists the editor only shows
  lines((x0, z0, x1, z1, col, alpha) => {
    ctx.globalAlpha = alpha;
    ctx.beginPath(); ctx.moveTo(x0, z0); ctx.lineTo(x1, z1);
    ctx.strokeStyle = '#000'; ctx.lineWidth = 4 * px; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = 2.5 * px; ctx.stroke();
    ctx.globalAlpha = 1;
  }, (x, z, col) => {
    ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = px;
    ctx.fillRect(x - 2.5, z - 2.5, 5, 5);
    ctx.strokeRect(x - 2.5, z - 2.5, 5, 5);
  });
}

// an object as its picture, upright however the map is turned; false while there is none (a dot stands for it then)
const pics = new Map();
function picture(it, on, team) {      // team: the game's number of its team's colour, if it is a team's
  const as = it.own || standIn(it.raw), key = store.entry + (as ? '/own/' + as.model : it.raw + HDM.look() + (team ?? ''));
  if (!pics.has(key)) {
    pics.set(key, null);
    catalogPicture(it.k, it.i).then(u => {
      if (!u) return;
      const im = new Image();
      im.onload = () => { pics.set(key, im); draw(); };
      im.src = u;
    }).catch(() => {});
  }
  const im = pics.get(key);
  if (!im) return false;
  const m = ctx.getTransform(), x = m.a * it.x + m.c * it.z + m.e, y = m.b * it.x + m.d * it.z + m.f;
  const k = Math.hypot(m.a, m.b), r = Math.max(11 * k * px, 9 * k);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (on) { ctx.beginPath(); ctx.arc(x, y, r * 1.05, 0, 7); ctx.fillStyle = 'rgba(236,194,72,.45)'; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
  ctx.drawImage(im, x - r, y - r, 2 * r, 2 * r);
  ctx.restore();
  return true;
}

function drawMarkers() {
  const sel = store.sel, on = it => isSelected(it) || P.isLit(it);
  const list = shown();
  // footprints first (pads 4x4 tiles, zones 8x8)
  for (const it of list) {
    if (it.k === 's0') {
      ctx.fillStyle = it.col + '55'; ctx.strokeStyle = on(it) ? '#fff' : it.col;
      ctx.lineWidth = (on(it) ? 3 : 1.5) * px;
      // the pad's square of crates around its centre, as the game has it (items: s0)
      const h = padHalf() * 8;
      ctx.fillRect(it.x - h, it.z - h, 2 * h, 2 * h); ctx.strokeRect(it.x - h, it.z - h, 2 * h, 2 * h);
    } else if (it.k === 'cz') {
      ctx.fillStyle = `rgba(255,159,26,${on(it) ? 0.3 : 0.12})`; ctx.strokeStyle = on(it) ? '#fff' : 'rgba(255,159,26,0.9)';
      ctx.lineWidth = (on(it) ? 3 : 1.5) * px;
      ctx.fillRect(it.x - 32, it.z - 32, 64, 64); ctx.strokeRect(it.x - 32, it.z - 32, 64, 64);
    } else if (it.k === 'sw') {
      ctx.fillStyle = it.col + '66'; ctx.strokeStyle = on(it) ? '#fff' : it.col;
      ctx.lineWidth = (on(it) ? 3 : 1.5) * px;
      ctx.fillRect(it.x - it.w / 2, it.z - it.h / 2, it.w, it.h); ctx.strokeRect(it.x - it.w / 2, it.z - it.h / 2, it.w, it.h);
    } else if (it.k === 'ea') {
      const r = [it.x - it.w / 2, it.z - it.h / 2, it.w, it.h];
      ctx.fillStyle = it.col + (on(it) ? '66' : '40'); ctx.strokeStyle = on(it) ? '#fff' : it.col; ctx.lineWidth = (on(it) ? 3 : 2) * px;
      ctx.setLineDash([5 * px, 4 * px]);
      ctx.fillRect(...r); ctx.strokeRect(...r);
      ctx.setLineDash([]);
    } else if (it.k === 'tp') {
      // teleport zone: its rect, plus an arrow to the paired destination
      const w = Math.max(it.w, 4), h = Math.max(it.h, 4);
      ctx.fillStyle = it.entrance ? 'rgba(197,108,240,0.18)' : 'rgba(127,143,166,0.16)';
      ctx.strokeStyle = it.col;
      ctx.lineWidth = 1.5 * px;
      ctx.fillRect(it.x - w / 2, it.z - h / 2, w, h);
      ctx.strokeRect(it.x - w / 2, it.z - h / 2, w, h);
      if (it.entrance) {
        const dst = list.find(o => o.k === 'tp' && o.i === it.dest);
        if (dst && dst !== it) {
          ctx.strokeStyle = 'rgba(197,108,240,0.75)';
          ctx.setLineDash([5 * px, 4 * px]);
          ctx.beginPath(); ctx.moveTo(it.x, it.z); ctx.lineTo(dst.x, dst.z); ctx.stroke();
          ctx.setLineDash([]);
          // arrow head at the destination
          const a = Math.atan2(dst.z - it.z, dst.x - it.x), s2 = 7 * px;
          ctx.beginPath();
          ctx.moveTo(dst.x, dst.z);
          ctx.lineTo(dst.x - Math.cos(a - 0.4) * s2 * 2, dst.z - Math.sin(a - 0.4) * s2 * 2);
          ctx.lineTo(dst.x - Math.cos(a + 0.4) * s2 * 2, dst.z - Math.sin(a + 0.4) * s2 * 2);
          ctx.closePath();
          ctx.fillStyle = 'rgba(197,108,240,0.85)'; ctx.fill();
        }
      }
    }
  }
  // owner line for selected turret
  if (sel && sel.k === 'tr' && store.ed.extra) {
    const it = list.find(o => o.k === 'tr' && o.i === sel.i);
    const rec = store.ed.extra[sel.i];
    if (it && rec && !(rec[8] > 0)) {
      const ow = owner(it);
      if (ow) {
        ctx.strokeStyle = COLORS[ow.team % COLORS.length];
        ctx.setLineDash([6 * px, 4 * px]); ctx.lineWidth = 2 * px;
        ctx.beginPath(); ctx.moveTo(it.x, it.z); ctx.lineTo(ow.base.x * 8, ow.base.z * 8); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }
  const teams = HDM.on() ? coloursOfThings() : new Map();
  for (const it of list) {
    if (isScenery(it.k) && !store.view.layers.obj && !P.choosing('in')) continue;
    const isSel = on(it);
    if (isScenery(it.k) && picture(it, isSel, it.k === 'in' ? teams.get(it.i) : undefined)) continue;
    ctx.strokeStyle = isSel ? '#fff' : '#000';
    ctx.lineWidth = (isSel ? 2.5 : 1) * px;
    ctx.fillStyle = it.k === 'in' ? modelColor(it.raw) : it.col;
    const wp = it.k === 'wp';
    const r = Math.max((wp ? 3 : it.small ? 4.5 : 7) * px, wp ? 1 : it.small ? 1.5 : 2.5);
    ctx.beginPath();
    if (it.k === 'hw' || it.k === 'pu' || it.k === 'bc') ctx.rect(it.x - r, it.z - r, 2 * r, 2 * r);   // things to take: square
    else ctx.arc(it.x, it.z, r, 0, 7);
    ctx.fill(); ctx.stroke();
  }
}

// the thing to choose (placing.js) at this place: an object by its picture, a crate zone by its square
function pickChoice(wx, wz) {
  let best = null, bd = Infinity;
  for (const it of shown(true)) {
    if (!P.armed.kinds.includes(it.k)) continue;
    const d = Math.hypot(it.x - wx, it.z - wz), over = it.k === 'cz' ? Math.abs(it.x - wx) <= 32 && Math.abs(it.z - wz) <= 32 : d < Math.max(14 * px, 9);
    if (over && d < bd) { bd = d; best = it; }
  }
  return best;
}
function pick(wx, wz) {
  let best = null, bd = 14 * px;
  for (const it of shown()) {
    if (isScenery(it.k) && !store.view.layers.obj) continue;
    const d = Math.hypot(it.x - wx, it.z - wz) * (isScenery(it.k) ? 1.25 : 1);
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}

export function loadGround(onReady) {
  if (groundEntry === store.entry && ground) return;
  groundEntry = store.entry;
  ground = new Image();
  ground.onload = () => {
    TL.setGroundImage(ground);      // shared canvas used by both views
    draw();
    if (onReady) onReady();
  };
  ground.src = api.groundUrl(store.entry);
}
export function reloadGround(onReady) { groundEntry = null; loadGround(onReady); }

// ---- moving over the map ----
const keep = v => {      // no farther than the map's edge at the middle of the page
  const free = MAP.w / 2 * (1 - 1 / v.zoom) + (v.zoom > 1 ? 40 : 0);
  v.cx = Math.max(MAP.w / 2 - free, Math.min(MAP.w / 2 + free, v.cx));
  v.cz = Math.max(MAP.w / 2 - free, Math.min(MAP.w / 2 + free, v.cz));
};
export function zoomBy(f, at) {      // at: the place of the canvas (px) that stays where it is
  const v = store.view, p = at || [cv.width / 2, cv.height / 2], a = invApply(matrix(), ...p);
  v.zoom = Math.max(1, Math.min(8, v.zoom * f));
  const b = invApply(matrix(), ...p);
  v.cx += a[0] - b[0]; v.cz += a[1] - b[1];
  keep(v);
  draw();
}
export function turnBy(deg) { store.apply(s => { s.view.rot = (s.view.rot + deg + 360) % 360; }, 'view'); }
export function whole() { store.apply(s => { Object.assign(s.view, { zoom: 1, cx: MAP.w / 2, cz: MAP.w / 2, rot: 0 }); }, 'view'); }
export function look(x, z) {
  const p = screen(matrix())(x, z), v = store.view;
  if (p[0] < 60 || p[1] < 60 || p[0] > cv.clientWidth - 60 || p[1] > cv.clientHeight - 60) { v.cx = x; v.cz = z; keep(v); }
  draw();
}
export function slide(right, up) {
  const v = store.view, m = matrix(), d = 60 * devicePixelRatio, a = invApply(m, right * d, -up * d), o = invApply(m, 0, 0);
  v.cx += a[0] - o[0]; v.cz += a[1] - o[1];
  keep(v);
  draw();
}

export function init2d(canvas) {
  cv = canvas;
  ctx = cv.getContext('2d');
  new ResizeObserver(draw).observe(cv);
  const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const under = (e, w) => LABELS.hit(...local(e)) || STAGE.switchAt(...w) || pick(...w);
  const inMap = v => Math.max(0, Math.min(MAP.w, v));

  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    zoomBy(Math.exp(-wheel(e) * 0.0022), local(e).map(q => q * devicePixelRatio));
  }, { passive: false });

  cv.addEventListener('mousedown', e => {
    e.preventDefault();
    if (document.activeElement) document.activeElement.blur();
    const w = evtWorld(e), [wx, wz] = w, pan = { pan: true, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, w, button: e.button };
    if (e.button || store.space) { drag = pan; return; }
    if (P.armed) { drag = { ...pan, place: true }; return; }
    if (PA.drawing) {   // the play area's first corner
      drag = { area: true, wx, wz };
      setRect(wx / 8, wz / 8, wx / 8 + 0.01, wz / 8 + 0.01);
    } else if (store.tool === 'height') beginStroke(wx / 8, wz / 8, e.altKey);
    else if (store.tool === 'ai') {
      drag = { ai: true };
      store.beginGesture();
      AI.paintAt(wx, wz, e.altKey);
    } else if (store.tool === 'effect') {
      drag = { effect: true };
      FX.press(wx, wz, e.altKey);
    } else if (store.tool === 'tiles') {
      const kind = TL.press(wx / 8, wz / 8, e.altKey);
      if (kind) drag = kind === 'rect' ? { tile: [[wx / 8, wz / 8], [wx / 8, wz / 8]] } : { paint: true };
    } else {
      const it = under(e, w);
      if (it) {
        const d = STAGE.press(it, e.shiftKey);
        drag = d && { item: d, wx, wz, x0: e.clientX, y0: e.clientY };
      } else drag = e.shiftKey ? { box: [wx, wz, wx, wz], x0: e.clientX, y0: e.clientY } : pan;
    }
    draw();
  });

  window.addEventListener('mousemove', e => {
    if (!store.lvl || store.view.mode !== '2d') return;
    const w = evtWorld(e), [wx, wz] = w, here = e.target === cv;
    cursor = here ? w : null;
    if (here) { store.mouse = w; STAGE.showCoords(wx, wz); }
    ghostPicture(here && P.armed ? screen(matrix())(...P.spot(...w)) : null);
    if (drag && drag.x0 !== undefined && !drag.moved) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) { if (P.armed) draw(); return; }      // a click that shook a little moves nothing
      drag.moved = true;
    }
    if (strokeActive()) moveStroke(wx / 8, wz / 8, e.altKey);
    else if (!drag) {
      const choice = here && P.armed && P.armed.kinds ? pickChoice(...w) : null;
      const it = choice ? P.point(choice) : here && store.tool === 'select' && !P.armed ? under(e, w) : null;
      if (P.lit && !choice) P.point(null);
      LABELS.hover(it, ...local(e));
      cv.style.cursor = choice ? it.bad ? 'not-allowed' : 'pointer' : P.armed ? 'crosshair' : it ? 'pointer' : store.tool === 'select' && !PA.drawing ? 'grab' : 'crosshair';
      if (!P.armed && store.tool === 'select') return;
    } else if (drag.pan) {
      const v = store.view, m = matrix(), k = devicePixelRatio;
      const a = invApply(m, drag.x * k, drag.y * k), b = invApply(m, e.clientX * k, e.clientY * k);
      v.cx += a[0] - b[0]; v.cz += a[1] - b[1];
      keep(v);
      drag.x = e.clientX; drag.y = e.clientY;
    } else if (drag.area) {
      setRect(drag.wx / 8, drag.wz / 8, wx / 8, wz / 8);
      store.emit('playarea');
    } else if (drag.ai) AI.paintAt(wx, wz, e.altKey);
    else if (drag.effect) FX.move(wx, wz, e.altKey);
    else if (drag.tile) drag.tile[1] = [wx / 8, wz / 8];
    else if (drag.paint) TL.paintAt(wx / 8, wz / 8, e.altKey);
    else if (drag.box) drag.box = [drag.box[0], drag.box[1], inMap(wx), inMap(wz)];
    else if (drag.item) STAGE.moving(drag.item, wx - drag.wx, wz - drag.wz);
    draw();
  });

  window.addEventListener('mouseup', e => {
    if (strokeActive()) { endStroke(); return; }   // ends its own gesture
    const d = drag;
    drag = null;
    if (!d || store.view.mode !== '2d') return;
    if (d.item) STAGE.release(d.item);
    else if (d.tile) TL.release(d.tile[0], d.tile[1]);
    else if (d.effect) FX.release();
    else if (d.paint) { TL.T.cloneDelta = null; store.endGesture(); } else if (d.ai) store.endGesture();
    else if (d.area) { PA.drawing = false; store.emit('playarea'); } else if (d.box) {
      const b = d.box;
      let n = 0;
      store.apply(() => { n = selectRect(b[0], b[1], b[2], b[3], true, store.view.layers.obj); }, 'select');
      STAGE.boxed(n);
    } else if (!d.moved && d.button === 2) {
      if (!P.stop() && store.tool !== 'ai') openFor(e.clientX, e.clientY, store.tool === 'select' ? under(e, d.w) : null, d.w);
    } else if (!d.moved && d.place) { if (P.armed && P.armed.kinds) P.choose(pickChoice(...d.w)); else P.placeAt(...d.w); }
    else if (!d.moved && !d.button && store.tool === 'select') STAGE.clickGround(...d.w);
    draw();
  });
}

// a wheel's turn, or two fingers on a trackpad (a pinch has ctrlKey and small steps), in one measure
export function wheel(e) {
  const d = e.deltaY * (e.deltaMode ? 30 : 1);
  return Math.max(-120, Math.min(120, d)) * (e.ctrlKey ? 5 : 1);
}

// from above, a thing being placed is its picture where it would stand
function ghostPicture(at) {
  const g = document.getElementById('ghost');
  g.hidden = !(at && g.getAttribute('src'));
  if (!g.hidden) g.style.transform = `translate(${at[0] - 32}px,${at[1] - 40}px)`;
}
