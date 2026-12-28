// The level's own HD models read from their bytes (web/js/ownmodels.js): node --test tools/tests
import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../../web/js/ownmodels.js';

const SQUARE = 512, VERTEX_FLOATS = 9;
// a triangle on the ground one square long and wide, seen from above in the game (up is less there), its picture two times across
function record({ outline = 1, extra = 0, corners = [0, 1, 2] } = {}) {
  const png = [1, 2, 3, 4], b = new ArrayBuffer(48 + 3 * 14 + corners.length * 2 + png.length + extra), d = new DataView(b);
  d.setUint32(0, 0x54484254, true); d.setUint16(4, 1, true); d.setUint16(6, outline, true); d.setUint8(8, 158); d.setUint8(9, 2);
  [3, corners.length, png.length].forEach((v, i) => d.setUint32(12 + i * 4, v, true));
  [-256, -SQUARE, 0, SQUARE, SQUARE, SQUARE].forEach((v, i) => d.setFloat32(24 + i * 4, v, true));
  [[0, 65535, 0, 0, 0], [65535, 65535, 0, 32767, 0], [0, 65535, 65535, 0, 32767]].forEach(([x, y, z, u, v], i) => {
    const p = 48 + i * 14;
    [x, y, z].forEach((n, k) => d.setUint16(p + k * 2, n, true));
    d.setInt8(p + 7, -127); d.setInt16(p + 10, u, true); d.setInt16(p + 12, v, true);
  });
  corners.forEach((c, i) => d.setUint16(48 + 42 + i * 2, c, true));
  new Uint8Array(b).set(png, 48 + 42 + corners.length * 2);
  return b;
}
const vertex = (m, i) => [...new Float32Array(m.verts, i * 36, VERTEX_FLOATS - 1)];

test('a model in squares, its feet at 0 and up where the page has up', () => {
  const m = parse(record());
  assert.deepEqual([m.lo, m.hi], [[-0.5, 0, 0], [0.5, 1, 1]]);
  assert.deepEqual(vertex(m, 1), [0.5, 0, 0, 0, 1, 0, 2, 0]);
  assert.deepEqual([...new Uint8Array(m.verts, 32, 4)], [255, 255, 255, 158]);
  assert.deepEqual([[...m.png], m.repeats], [[1, 2, 3, 4], 2]);
});

test('its outline grows away from its faces, on the same places the other way round', () => {
  const m = parse(record()), places = i => vertex(m, i).slice(0, 3);
  assert.deepEqual(m.parts.map(p => [p.first, p.n]), [[0, 3], [3, 3]]);
  assert.deepEqual([places(3), places(4), places(5)], [places(0), places(2), places(1)]);
  for (const i of [3, 4, 5]) assert.equal(vertex(m, i)[4], 1);
  assert.equal(parse(record({ outline: 0 })).parts.length, 1);
});

test('what is not a model is refused', () => {
  for (const b of [new ArrayBuffer(0), new ArrayBuffer(80), record({ extra: 1 }), record({ corners: [0, 1, 3] }), record({ corners: [0, 1] })]) assert.throws(() => parse(b));
});
