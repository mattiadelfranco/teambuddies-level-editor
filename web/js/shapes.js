// The Weapon workshop's own models: simple shapes, each moved, turned, sized, bent and coloured, or painted with a picture, and
// the game's drawings among them as one more piece. Plain numbers in and out: nothing of the page, nothing of WebGL.
//   piece: {kind, at: [forward, up, right], turn: [degrees around each], size: [long, high, wide], taper, bend, twist,
//           corners: [[x, y, z] x 8] (how far each corner of its box is pulled, in parts of its size), flip (as in a mirror),
//           color: "RRGGBB", low (how dark its shade is, 0-255), pic: {id, all, size, x, y}, data, colors (kind "model")}
// Lengths are hundredths of a tile, along the way the weapon points (forward), up and to its right.
// build() gives faces: {v: [[forward, up, right] ...], n: [their normals], color, team, low, ink}, whatever way round.
const TAU = Math.PI * 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
export const MOST_COLORS = 24;

// ---- the shapes, in a box from -0.5 to 0.5 ----
// a line [[along, away from the middle] ...] turned around: faces of corners' numbers, `s` the smooth surface they are of (0: flat)
function turned(line, around, smooth, closed, cut) {
  const R = [], seg = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]], n = cut && Math.abs(b[0] - a[0]) > 0.2 ? Math.ceil(Math.abs(b[0] - a[0]) * cut) : 1;
    for (let k = 0; k < n; k++) { R.push(mix(a, b, k / n)); seg.push(smooth[i]); }
  }
  if (!closed) R.push(line[line.length - 1]);
  const p = [], f = [], off = around === 4 ? 0.5 : 0, id = R.map(([l, r]) => {
    if (r < 1e-6) { p.push([l, 0, 0]); return [p.length - 1]; }
    return Array.from({ length: around }, (_, k) => { const t = (k + off) / around * TAU; p.push([l, r * Math.cos(t), r * Math.sin(t)]); return p.length - 1; });
  });
  for (let i = 0; i < seg.length; i++) {
    const a = id[i], b = id[(i + 1) % id.length], s = seg[i];
    if (a.length === 1 && b.length === 1) continue;
    if (Math.abs(R[i][0] - R[(i + 1) % R.length][0]) < 1e-6 && (a.length === 1 || b.length === 1)) { f.push({ v: a.length === 1 ? b.slice().reverse() : a.slice(), s: 0 }); continue; }      // an end
    for (let k = 0; k < around; k++) {
      const j = (k + 1) % around;
      f.push({ v: a.length === 1 ? [a[0], b[j], b[k]] : b.length === 1 ? [a[k], a[j], b[0]] : [a[k], a[j], b[j], b[k]], s });
    }
  }
  return { p, f };
}
const Q = Math.SQRT1_2, arc = (n, r, from = 0) => Array.from({ length: n + 1 }, (_, i) => { const t = from + i / n * Math.PI; return [-0.5 * Math.cos(t), r * Math.sin(t)]; });
export const KINDS = {
  cube: { name: 'Cube', make: cut => turned([[-0.5, 0], [-0.5, Q], [0.5, Q], [0.5, 0]], 4, [0, 0, 0], false, cut) },
  ball: { name: 'Ball', make: () => turned(arc(8, 0.5), 12, Array(8).fill(1)) },
  cylinder: { name: 'Cylinder', make: cut => turned([[-0.5, 0], [-0.5, 0.5], [0.5, 0.5], [0.5, 0]], 14, [0, 1, 0], false, cut) },
  tube: { name: 'Tube', make: cut => turned([[-0.5, 0.34], [-0.5, 0.5], [0.5, 0.5], [0.5, 0.34], [-0.5, 0.34]], 14, [0, 1, 0, 2], true, cut) },
  cone: { name: 'Cone', make: cut => turned([[-0.5, 0], [-0.5, 0.5], [0.5, 0]], 14, [0, 1], false, cut) },
  pyramid: { name: 'Pyramid', make: cut => turned([[-0.5, 0], [-0.5, Q], [0.5, 0]], 4, [0, 0], false, cut) },
  wedge: { name: 'Wedge', make: cut => { const c = turned([[-0.5, 0], [-0.5, Q], [0.5, Q], [0.5, 0]], 4, [0, 0, 0], false, cut); for (const p of c.p) if (p[1] > 0) p[1] = 0.5 - (p[0] + 0.5) * 0.999; return c; } },
  ring: { name: 'Ring', make: () => turned(Array.from({ length: 8 }, (_, i) => [0.5 * Math.cos(i / 8 * TAU), 0.36 + 0.14 * Math.sin(i / 8 * TAU)]).concat([[0.5, 0.36]]), 14, Array(8).fill(1), true) },
};
export const fresh = (kind, size, color) => ({ kind, at: [0, 0, 0], turn: [0, 0, 0], size, taper: 0, bend: 0, twist: 0, corners: null, color, low: 158 });

// ---- a piece's corners, from its own box to the weapon ----
export const corner = i => [i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5];      // the eight of the box
export function rotation([a, b, c]) {      // around the way forward, then up, then right; degrees; rows
  const [x, y, z] = [a, b, c].map(v => v * TAU / 360), s = Math.sin, k = Math.cos;
  const X = [[1, 0, 0], [0, k(x), -s(x)], [0, s(x), k(x)]], Y = [[k(y), 0, s(y)], [0, 1, 0], [-s(y), 0, k(y)]], Z = [[k(z), -s(z), 0], [s(z), k(z), 0], [0, 0, 1]];
  const by = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  return by(Y, by(Z, X));
}
export function angles(R) {      // rotation()'s, back
  const z = Math.asin(Math.max(-1, Math.min(1, R[1][0]))), flat = Math.abs(R[1][0]) > 0.99999;
  const y = flat ? Math.atan2(R[0][2], R[2][2]) : Math.atan2(-R[2][0], R[0][0]), x = flat ? 0 : Math.atan2(-R[1][2], R[1][1]);
  return [x, y, z].map(v => Math.round(v * 3600 / TAU) / 10);
}
function shaped(piece, p) {      // bent, twisted and pulled, still in its box, then sized
  let [l, u, w] = p;
  const t = l + 0.5, k = 1 - Math.abs(piece.taper || 0) * (piece.taper > 0 ? t : 1 - t), a = (piece.twist || 0) * TAU / 360 * (t - 0.5);
  [u, w] = [(u * Math.cos(a) - w * Math.sin(a)) * k, (u * Math.sin(a) + w * Math.cos(a)) * k];
  if (piece.corners) {
    const add = [0, 0, 0], q = [l, u, w].map(x => Math.max(0, Math.min(1, x + 0.5)));
    piece.corners.forEach((c, i) => { const f = (i & 1 ? q[0] : 1 - q[0]) * (i & 2 ? q[1] : 1 - q[1]) * (i & 4 ? q[2] : 1 - q[2]); for (let j = 0; j < 3; j++) add[j] += f * c[j]; });
    l += add[0]; u += add[1]; w += add[2];
  }
  const s = piece.size, b = (piece.bend || 0) * TAU / 360;
  [l, u, w] = [l * s[0], u * s[1], w * s[2]];
  if (Math.abs(b) > 0.001) { const r = s[0] / b, g = l / r; [l, u] = [(r - u) * Math.sin(g), r - (r - u) * Math.cos(g)]; }      // along an arc, upwards
  return [l, u, w];
}
export function out(piece) {      // from its own box to the weapon: {p: a place, n: a direction}
  const R = rotation(piece.turn), f = piece.flip ? -1 : 1, by = v => R.map(r => dot(r, [v[0], v[1], v[2] * f]));
  return { p: v => by(v).map((x, i) => x + piece.at[i]), n: by };
}
export const pulled = (piece, i) => out(piece).p(shaped(piece, corner(i)));      // where a corner of its box is

// faces of a piece in its own axes, sized: {v, n, color, team, low, ink}
function own(piece, models) {
  if (piece.kind === 'model') {
    const m = models(piece), s = piece.size, faces = m.faces.map(f => ({ ...f, color: (piece.colors || {})[f.color] || f.color, v: f.v.map(p => shaped(piece, p.map((x, i) => x / m.size[i]))) }));
    const plain = !piece.taper && !piece.twist && !piece.bend && !piece.corners;
    for (const f of faces) f.n = plain ? f.n.map(n => unit(n.map((x, i) => x * m.size[i] / s[i]))) : f.v.map(() => normal(f.v, f.n[0]));
    return faces;
  }
  const bent = piece.bend || piece.twist || piece.corners, { p, f } = KINDS[piece.kind].make(bent ? 8 : 0), at = p.map(x => shaped(piece, x)), sum = new Map(), faces = [];
  for (const q of f) {
    const v = q.v.filter((c, i) => Math.hypot(...sub(at[c], at[q.v[(i + 1) % q.v.length]])) > 1e-4);
    if (v.length < 3) continue;
    const n = flat(v.map(c => at[c]));
    if (!n) continue;
    const even = v.every(c => Math.abs(dot(sub(at[c], at[v[0]]), n)) < 0.01);
    for (const t of even ? [v] : Array.from({ length: v.length - 2 }, (_, i) => [v[0], v[i + 1], v[i + 2]])) {
      const m = even ? n : flat(t.map(c => at[c]));
      if (!m) continue;
      faces.push({ c: t, s: q.s, n: m });
      if (q.s) for (const c of t) { const k = c + '/' + q.s, a = sum.get(k) || [0, 0, 0]; sum.set(k, a.map((x, i) => x + m[i])); }
    }
  }
  return faces.map(q => ({ v: q.c.map(c => at[c]), n: q.c.map(c => { const n = q.s ? unit(sum.get(c + '/' + q.s)) : q.n; return dot(n, q.n) < 0.5 ? q.n : n; }), flat: q.n, color: piece.color, team: 0, low: piece.low ?? 158, ink: true }));
}
function flat(v) {      // the way a face looks; null: it has no surface
  let n = [0, 0, 0];
  for (let i = 1; i + 1 < v.length; i++) n = n.map((x, k) => x + cross(sub(v[i], v[0]), sub(v[i + 1], v[0]))[k]);
  return Math.hypot(...n) < 1e-5 ? null : unit(n);
}
const normal = (v, like) => { const n = flat(v) || like; return dot(n, like) < 0 ? n.map(x => -x) : n; };

// ---- a picture on a piece ----
// pictures: {w, h, at: Uint8Array of the numbers of its colours (255: see-through), colors: ["RRGGBB"]}
export function reduced(rgba, w, h, most = MOST_COLORS) {      // a picture in at most so many colours, by cutting the box of them
  const px = [];
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] > 127) px.push([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], i]);
  const wide = b => { let best = [0, 0]; for (let k = 0; k < 3; k++) { let lo = 255, hi = 0; for (const c of b) { lo = Math.min(lo, c[k]); hi = Math.max(hi, c[k]); } if (hi - lo > best[0]) best = [hi - lo, k]; } return best; };
  let boxes = px.length ? [px] : [];
  while (boxes.length < most) {
    let at = -1, top = 0, k = 0;
    boxes.forEach((b, i) => { const [d, axis] = wide(b), s = d * Math.sqrt(b.length); if (d > 6 && s > top) { top = s; at = i; k = axis; } });
    if (at < 0) break;
    const b = boxes[at].sort((x, y) => x[k] - y[k]), mid = (b[0][k] + b[b.length - 1][k]) / 2, i = Math.max(1, Math.min(b.length - 1, b.findIndex(c => c[k] > mid)));
    boxes.splice(at, 1, b.slice(0, i), b.slice(i));
  }
  const at = new Uint8Array(w * h).fill(255), colors = boxes.map((b, n) => { const m = [0, 1, 2].map(k => Math.round(b.reduce((s, c) => s + c[k], 0) / b.length)); for (const c of b) at[c[3]] = n; return m.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase(); });
  return { w, h, at, colors };
}
function cut(v, k, at, keep) {      // a face's part on one side of a line of the picture; a corner: [place, normal, [u, v]]
  const r = [];
  for (let i = 0; i < v.length; i++) {
    const a = v[i], b = v[(i + 1) % v.length], x = (a[2][k] - at) * keep, y = (b[2][k] - at) * keep;
    if (x >= -1e-7) r.push(a);
    if (x > 1e-7 && y < -1e-7 || x < -1e-7 && y > 1e-7) { const t = x / (x - y); r.push([mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]); }
  }
  return r;
}
// how a picture lies on faces: face -> null: it is not on that one, or a place of the face -> [across, down] of the picture, 0 to 1
function lying(faces, pic, on) {
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const f of faces) for (const p of f.v) { lo = lo.map((x, i) => Math.min(x, p[i])); hi = hi.map((x, i) => Math.max(x, p[i])); }
  const size = hi.map((x, i) => x - lo[i]), mid = hi.map((x, i) => (x + lo[i]) / 2);
  const wide = (on.size || 1) * (on.all ? Math.max(...size) / 2 : Math.min(size[0], size[1] * pic.w / pic.h)), high = wide * pic.h / pic.w;
  return f => {
    if (f.team) return null;
    const a = (f.flat || flat(f.v) || f.n[0]).map(Math.abs), side = on.all ? a.indexOf(Math.max(...a)) : 2;      // the way the picture lies on it: on its end, its top or its side
    if (!on.all && a[2] < 0.12) return null;
    const s = (f.flat && dot(f.flat, f.n[0]) < 0 ? -1 : 1) * Math.sign((f.flat || f.n[0])[side] || 1);
    return p => { const q = p.map((x, i) => x - mid[i]), [x, y] = side === 2 ? [q[0] * s, q[1]] : side === 1 ? [q[0], q[2]] : [q[2] * -s, q[1]]; return [(x - (on.x || 0) * size[0]) / wide + 0.5, 0.5 - (y - (on.y || 0) * size[1]) / high]; };
  };
}
// the picture on faces, as flat pieces of its colours just over them, `fine` pieces to the picture's width
function painted(faces, pic, on, fine) {
  const out = [], whole = !fine, n = Math.max(2, Math.round(fine || 24)), m = Math.max(1, Math.round(n * pic.h / pic.w)), way = lying(faces, pic, on);
  const color = (i, j) => {      // of a piece: its middle's in the picture
    if (on.all) { i = ((i % n) + n) % n; j = ((j % m) + m) % m; } else if (i < 0 || j < 0 || i >= n || j >= m) return 255;
    return pic.at[Math.min(pic.h - 1, Math.floor((j + 0.5) / m * pic.h)) * pic.w + Math.min(pic.w - 1, Math.floor((i + 0.5) / n * pic.w))];
  };
  for (const f of faces) {
    const lies = way(f);
    if (!lies) continue;
    const v = f.v.map((p, i) => { const [x, y] = lies(p); return [p, f.n[i], [x * n, y * m]]; }), us = v.map(c => c[2][0]), vs = v.map(c => c[2][1]);
    const up = f.n[0].map((_, k) => f.n.reduce((x, q) => x + q[k], 0)), lift = unit(f.flat && dot(f.flat, up) > 0 ? f.flat : f.flat ? f.flat.map(x => -x) : up).map(x => x * 0.05);
    let area = 0;
    for (let i = 1; i + 1 < v.length; i++) area += Math.abs((us[i] - us[0]) * (vs[i + 1] - vs[0]) - (us[i + 1] - us[0]) * (vs[i] - vs[0])) / 2;
    if (whole || area < 1.2) {      // smaller than a piece of the picture: all in the colour at its middle
      const c = color(Math.floor(us.reduce((x, y) => x + y) / v.length), Math.floor(vs.reduce((x, y) => x + y) / v.length));
      if (c !== 255) f.color = pic.colors[c];
      continue;
    }
    // the grid of the picture under this face; its commonest colour is the face's own from now on, the others lie over it, in as few rectangles as will do
    const [i0, i1] = [Math.floor(Math.min(...us) + 1e-6), Math.ceil(Math.max(...us) - 1e-6)], [j0, j1] = [Math.floor(Math.min(...vs) + 1e-6), Math.ceil(Math.max(...vs) - 1e-6)], W = Math.max(1, i1 - i0), H = Math.max(1, j1 - j0);
    if (W * H > 20000) continue;
    const grid = [], count = new Map();
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const c = color(i0 + i, j0 + j); grid.push(c); count.set(c, (count.get(c) || 0) + 1); }
    let most = 255;
    if (!count.has(255)) { most = [...count].sort((a, b) => b[1] - a[1])[0][0]; f.color = pic.colors[most]; } else if (count.size === 1) continue;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = grid[j * W + i];
      if (c === most || c === 255 || c === 254 || pic.colors[c] === f.color) continue;
      let e = i + 1, d = j + 1;
      while (e < W && grid[j * W + e] === c) e++;
      while (d < H && grid.slice(d * W + i, d * W + e).every(x => x === c)) d++;
      for (let y = j; y < d; y++) grid.fill(254, y * W + i, y * W + e);
      const q = cut(cut(cut(cut(v, 1, j0 + j, 1), 1, j0 + d, -1), 0, i0 + i, 1), 0, i0 + e, -1);
      if (q.length > 2 && flat(q.map(x => x[0]))) out.push({ v: q.map(x => x[0].map((y, k) => y + lift[k])), n: q.map(x => unit(x[1])), color: pic.colors[c], team: 0, low: f.low, ink: false });
    }
  }
  return out;
}

// the picture itself on faces. Those it lies on get `on`, its id, `uv`, where each corner is in it (0 to 1; beyond, it is beside
// it), and `once`: beside it there is the piece's colour, not the picture again
function pictured(faces, pic, on) {
  const way = lying(faces, pic, on);
  return faces.map(f => {
    const lies = way(f), uv = lies && f.v.map(lies), beside = k => uv.every(c => c[k] <= 0) || uv.every(c => c[k] >= 1);
    return !uv || !on.all && (beside(0) || beside(1)) ? f : { ...f, uv, on: on.id, once: !on.all, holes: false };
  });
}

// the pieces as faces of the weapon. models: piece -> {size, faces} of a drawing; pictures: id -> as reduced() gives it;
// fine: how many pieces across a picture is cut in; 0: every face of the model in one colour of it; 'whole': the picture itself
export function build(pieces, models, pictures = () => null, fine = 32) {
  const all = [];
  pieces.forEach((piece, which) => {
    const { p, n } = out(piece), pic = piece.pic && pictures(piece.pic.id);
    let faces = own(piece, models);
    if (pic && fine === 'whole') faces = pictured(faces, pic, piece.pic);
    else if (pic) faces.push(...painted(faces, pic, piece.pic, fine));
    for (const f of faces) all.push({ v: f.v.map(p), n: f.n.map(x => n(x)), color: f.color, team: f.team || 0, low: f.low, ink: f.ink, piece: which, ...(fine === 'whole' && f.uv && { uv: f.uv, on: f.on, once: !!f.once, holes: !!f.holes }) });
  });
  return all;
}
