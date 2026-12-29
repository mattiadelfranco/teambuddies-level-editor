// The map maker's own textures (web/js/ownpictures.js): where one that blends in ends, and how it lies on a square.
// Made-up values, no game data. Run: node --test tools/tests/ownpictures.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.ImageData = class { constructor(w, h) { Object.assign(this, { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }); } };
globalThis.document = { getElementById: () => null, addEventListener() {}, createElement: () => ({ getContext: () => ({}) }) };
const { inside, edged } = await import('../../web/js/ownpictures.js');

const LEFT = [[-1, 0]], n = 32;
function numbered() {      // every dot says where it is
  const im = new ImageData(n, n);
  for (let i = 0; i < n * n; i++) im.data.set([i % n, i / n | 0, 7, 255], i * 4);
  return im;
}

test('it ends a little inside its square, only towards what is not one', () => {
  assert.ok(inside(5, 5, 0, 0.5, LEFT) < 0);
  assert.ok(inside(5, 5, 0.3, 0.5, LEFT) > 0);
  for (let v = 0; v <= 1; v += 0.1) assert.ok(inside(5, 5, 1, v, LEFT) > 0);
  assert.ok(inside(5, 5, 0.02, 0.02, [[-1, -1]]) < 0);      // a corner of it too
  assert.ok(inside(5, 5, 0.9, 0.02, [[-1, -1]]) > 0);
});

test('its edge goes on from a square to the next', () => {
  for (const u of [0, 0.1, 0.2, 0.4]) assert.ok(Math.abs(inside(5, 5, u, 1, [[-1, 0], [-1, 1]]) - inside(5, 6, u, 0, [[-1, -1], [-1, 0]])) < 1e-9);
});

test('the image is turned as the square is, and see-through beyond its edge', () => {
  const as = turn => edged(numbered(), turn, 5, 5, LEFT), dot = (im, x, y) => [...im.data.slice((y * n + x) * 4, (y * n + x) * 4 + 4)];
  assert.deepEqual(dot(as([0, 1, 2, 3]), 30, 4), [30, 4, 7, 255]);
  assert.deepEqual(dot(as([1, 0, 3, 2]), 30, 4), [1, 4, 7, 255]);
  assert.deepEqual(dot(as([2, 0, 3, 1]), 30, 4), [4, 1, 7, 255]);
  assert.equal(dot(as([0, 1, 2, 3]), 0, 16)[3], 0);
});
