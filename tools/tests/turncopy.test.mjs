// Turning what was copied from the ground (web/js/tiles.js): node --test tools/tests/turncopy.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { ORIENTS, orientIndex, turnedCopy } from '../../web/js/tiles.js';

// 3 x 2 tiles, each with a picture and a way it is turned of its own, on uneven ground
function copy() {
  const w = 3, h = 2, recs = new Uint8Array(w * h * 28), v = new DataView(recs.buffer);
  for (let i = 0; i < w * h; i++) {
    const o = ORIENTS[i + 1];
    v.setUint16(i * 28, i * 64 + o.u0, true);
    recs[i * 28 + 2] = 128 + o.v0;
    o.d.forEach((d, k) => v.setInt8(i * 28 + 3 + k, d));
    recs[i * 28 + 7] = 10 + i;
    recs.fill(128, i * 28 + 8, i * 28 + 24);
    v.setUint32(i * 28 + 24, i % 2 * 3, true);
  }
  return { w, h, recs, hm: Int16Array.from([0, 4, 8, 12, 0, 4, 20, 12, 0, 4, 8, 40]),
    kinds: Uint8Array.from({ length: w * h * 4 }, (_, i) => i % 8), turns: 0, things: [], from: '0512' };
}
// the pixel (px, py) of the copy's picture, 64 to a tile, as [u, v, colours] of the atlas; as renderCell draws it
function pixel(c, px, py) {
  const at = ((py >> 6) * c.w + (px >> 6)) * 28, v = new DataView(c.recs.buffer), x = px & 63, yy = 63 - (py & 63);
  const [a, b, d, e] = [3, 4, 5, 6].map(k => v.getInt8(at + k));
  return [v.getUint16(at, true) + (x * a + yy * d) / 63, c.recs[at + 2] + (x * b + yy * e) / 63, c.recs[at + 7]];
}

test('every pixel and every height goes where a quarter turn takes it', () => {
  const c = copy(), t = turnedCopy(c);
  assert.deepEqual([t.w, t.h, t.turns], [2, 3, 1]);
  for (let y = 0; y < t.h * 64; y += 7) for (let x = 0; x < t.w * 64; x += 7)
    assert.deepEqual(pixel(t, x, y), pixel(c, c.w * 64 - 1 - y, x));
  for (let z = 0; z <= t.h; z++) for (let x = 0; x <= t.w; x++)
    assert.equal(t.hm[z * (t.w + 1) + x], c.hm[x * (c.w + 1) + c.w - z]);
  for (let z = 0; z < t.h * 2; z++) for (let x = 0; x < t.w * 2; x++)      // what each half-tile does
    assert.equal(t.kinds[z * t.w * 2 + x], c.kinds[x * c.w * 2 + c.w * 2 - 1 - z]);
});

test('its tiles are turned the way the game writes them', () => {
  const t = turnedCopy(copy()), v = new DataView(t.recs.buffer);
  for (let i = 0; i < 6; i++) {
    const u0 = v.getUint16(i * 28, true) & 63, v0 = t.recs[i * 28 + 2] & 63, d = [3, 4, 5, 6].map(k => v.getInt8(i * 28 + k));
    const o = ORIENTS[orientIndex(u0, v0, d)];
    assert.deepEqual([o.u0, o.v0, o.d.map(n => n + 0)], [u0, v0, d]);      // + 0: -0 is 0
  }
});

test('the split in two triangles turns with the ground, and flat tiles keep theirs', () => {
  const c = copy(), t = turnedCopy(c), split = (q, x, z) => new DataView(q.recs.buffer).getUint32((z * q.w + x) * 28 + 24, true);
  assert.equal(split(c, 0, 0), 0);      // flat
  assert.equal(split(t, 0, 2), 0);
  assert.equal(split(c, 1, 0), 3);      // a corner up
  assert.equal(split(t, 0, 1), 0);
  assert.equal(split(c, 2, 0), 0);
  assert.equal(split(t, 0, 0), 3);
});

test('what stands on it turns with it', () => {
  const c = { ...copy(), things: [
    { k: 'in', x: 4, z: 2, rec: [0, 4, 0, 510, 1, 300 << 16 | 7, 0] },
    { k: 'in', x: 4, z: 2, rec: [0, 4, 0, 510, 1, 300 << 16 | 1000, 0] },      // one the game mirrors
    { k: 'tr', x: 20, z: 10, rec: [0, 0, 20, 16, 502, 6, 0, 512, 0, 0] },
    { k: 'cz', x: 8, z: 8, rec: [1, 1, 0, 0] }] };
  const t = turnedCopy(c).things;
  assert.deepEqual(t.map(o => [o.x, o.z]), [[2, 20], [2, 20], [10, 4], [8, 16]]);
  assert.equal(t[0].rec[5], (300 - 1024 + 4096) << 16 | 7);
  assert.equal(t[1].rec[5], (300 + 1024) << 16 | 1000);
  assert.equal(t[2].rec[7], 512 - 1024 + 4096);
  assert.equal(t[3].rec[3], 1);
  assert.deepEqual([1, 2, 3, 4].reduce(q => turnedCopy(q), c), c);
});

test('four turns give the copy back', () => {
  const c = copy(), t = [1, 2, 3, 4].reduce(q => turnedCopy(q), c);
  assert.deepEqual(t, c);
});
