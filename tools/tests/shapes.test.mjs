// The shapes a weapon's own model is built from (web/js/shapes.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, angles, build, fresh, pulled, reduced, rotation } from '../../web/js/shapes.js';
import { rows } from '../../web/js/sheet.js';

const none = () => null, near = (a, b, e = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < e, `${a} ${b}`));
const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const box = f => [Math.min, Math.max].map(m => [0, 1, 2].map(k => m(...f.flatMap(q => q.v.map(p => p[k])))));

test('every shape fills its box and looks outwards', () => {
  for (const kind of Object.keys(KINDS)) {
    const f = build([fresh(kind, [40, 20, 10], 'FF0000')], none), [lo, hi] = box(f);
    near(lo, [-20, kind === 'ball' ? -10 : -10, -5], 0.4); near([hi[0]], [20], 0.4);
    assert.ok(f.length < 130, kind + f.length);
    if (kind === 'tube' || kind === 'ring') continue;
    for (const q of f) { const m = [0, 1, 2].map(k => q.v.reduce((s, p) => s + p[k], 0) / q.v.length); for (const n of q.n) assert.ok(dot(n, m) > -1e-6, kind + JSON.stringify(q)); }
  }
});
test('moved, turned, mirrored', () => {
  const c = { ...fresh('cube', [40, 20, 10], 'FF0000'), at: [5, 6, 7], turn: [0, 90, 0] }, [lo, hi] = box(build([c], none));
  near(lo, [0, -4, -13]); near(hi, [10, 16, 27]);
  for (const t of [[10, 20, 30], [-170, 60, -45], [0, 90, 0], [15, -120, 80]]) { const R = rotation(t), S = rotation(angles(R)); R.forEach((r, i) => near(r, S[i], 0.01)); }
  const w = { ...fresh('wedge', [10, 10, 10], 'FF0000'), corners: Array.from({ length: 8 }, (_, i) => (i === 7 ? [0, 0, 1] : [0, 0, 0])) };
  near([pulled(w, 7)[2], pulled({ ...w, flip: true }, 7)[2]], [15, -15]);
});
test('a bent piece keeps its faces flat', () => {
  for (const kind of Object.keys(KINDS)) for (const q of build([{ ...fresh(kind, [40, 20, 10], 'FF0000'), bend: 80, twist: 120, taper: -0.6 }], none)) {
    let n = [0, 0, 0];
    for (let i = 2; i < q.v.length; i++) { const a = sub(q.v[i - 1], q.v[0]), b = sub(q.v[i], q.v[0]); n = [n[0] + a[1] * b[2] - a[2] * b[1], n[1] + a[2] * b[0] - a[0] * b[2], n[2] + a[0] * b[1] - a[1] * b[0]]; }
    const l = Math.hypot(...n) || 1;
    for (const p of q.v) assert.ok(Math.abs(dot(sub(p, q.v[0]), n)) / l < 0.05, kind);
  }
});
test('a picture is laid in its own colours, and reads the right way from both sides', () => {
  const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]), pic = reduced(px, 2, 1);
  assert.deepEqual([...pic.colors].sort(), ['0000FF', 'FF0000']);
  const f = build([{ ...fresh('cube', [40, 20, 10], '00FF00'), pic: { id: 'a' } }], none, () => pic, 8).filter(q => !q.ink);
  for (const side of [1, -1]) {      // red is at the picture's left: at the back seen from the right, at the front from the left; one of the two is the face's own colour
    const over = f.filter(q => q.n[0][2] * side > 0.9), x = over.reduce((s, q) => s + q.v.reduce((a, p) => a + p[0], 0), 0);
    assert.ok(over.length && over.every(q => q.color === over[0].color));
    assert.ok(x * side * (over[0].color === 'FF0000' ? 1 : -1) < 0);
  }
  assert.equal(reduced(new Uint8ClampedArray(16), 2, 2).colors.length, 0);
  assert.ok(build([{ ...fresh('ball', [40, 20, 10], '00FF00'), pic: { id: 'a', all: true, size: 0.5 } }], none, () => pic, 8).some(q => !q.ink && Math.abs(q.n[0][1]) > 0.8));
});
test('a drawing of the game is one more piece', () => {
  const m = { size: [10, 10, 10], faces: [{ v: [[-5, 5, -5], [5, 5, -5], [5, 5, 5]], n: Array(3).fill([0, 1, 0]), color: 'AAAAAA', team: 1, low: 90, ink: true }] };
  const [f] = build([{ ...fresh('model', [20, 10, 10]), colors: { AAAAAA: 'BBBBBB' } }], () => m);
  near(f.v[1], [10, 5, -5]); assert.equal(f.color, 'BBBBBB'); assert.equal(f.team, 1); near(f.n[0], [0, 1, 0]);
});
test('a picture itself goes on whole faces, with where each corner is in it', () => {
  const pic = { w: 2, h: 1 }, on = more => build([{ ...fresh('cube', [40, 20, 10], '00FF00'), pic: { id: 'a', ...more } }], none, () => pic, 'whole');
  const once = on({}), sides = once.filter(q => q.uv);
  assert.equal(once.length, 6); assert.equal(sides.length, 2);      // nothing is cut; only its two sides have it
  for (const q of sides) {
    assert.deepEqual([q.on, q.once, q.uv.length], ['a', true, q.v.length]);
    q.v.forEach((p, i) => near(q.uv[i], [0.5 + p[0] / 40 * q.n[0][2], 0.5 - p[1] / 20]));      // read the right way from both
  }
  assert.ok(on({ all: true }).every(q => q.uv && !q.once));
  assert.equal(on({ x: 1.2 }).filter(q => q.uv).length, 0);      // moved off the piece
});
test('the cells of a sheet do not touch', () => {
  const cells = [[100, 40], [4, 4], [60, 90], [4, 4], [33, 7]], { w, h, at } = rows(cells);
  at.forEach(([x, y], i) => {
    assert.ok(x >= 2 && y >= 2 && x + cells[i][0] + 2 <= w && y + cells[i][1] + 2 <= h);
    at.forEach(([a, b], j) => { if (i < j) assert.ok(x + cells[i][0] + 4 <= a || a + cells[j][0] + 4 <= x || y + cells[i][1] + 4 <= b || b + cells[j][1] + 4 <= y); });
  });
});
