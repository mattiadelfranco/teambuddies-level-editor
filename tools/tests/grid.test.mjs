// The grid (web/js/grid.js): where its lines are and what lands on them. Run: node --test tools/tests/grid.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../../web/js/store.js';
import { map } from '../../web/js/size.js';
import { rank, snapped, snappedBy, strength } from '../../web/js/grid.js';

beforeEach(() => { map.n = 64; Object.assign(store.view, { grid: true, snap: true }); });

test('the lines fall the same way on both sides of the middle, on a map of any size', () => {
  for (const n of [64, 72, 120]) {
    map.n = n;
    const lines = Array.from({ length: n + 1 }, (_, i) => rank(i));
    assert.deepEqual(lines, [...lines].reverse());
    assert.deepEqual(lines.flatMap((r, i) => (r === 2 ? [i] : [])), [n / 2]);
    assert.equal(rank(n / 2 + 8), 1);
  }
});

test('a thing lands on a line or in the middle of a tile, and nowhere else', () => {
  assert.deepEqual(snapped(101.7, 98.1), [100, 100]);
  assert.deepEqual(snapped(102.1, 103.9), [104, 104]);
});

test('what stands on whole tiles lands with its own middle where it can be', () => {
  assert.deepEqual(snapped(101.7, 109, 0), [104, 112]);      // a pad of 2 x 2, a crate zone
  assert.deepEqual(snapped(101.7, 105, 4), [100, 108]);      // a pad of 3 x 3: half a tile on
});

test('a drag puts the thing held on the grid; with a pad among them all move by whole tiles', () => {
  const it = { x: 33, z: 50 };
  assert.deepEqual(snappedBy(it, 10, 0, false), [11, 2]);
  assert.deepEqual(snappedBy(it, 10, 3, true), [8, 0]);
});

test('with the grid hidden, or things not landing on it, a place stays as it is', () => {
  store.view.snap = false;
  assert.deepEqual(snapped(101.7, 98.1), [101.7, 98.1]);
  Object.assign(store.view, { grid: false, snap: true });
  assert.deepEqual(snappedBy({ x: 33, z: 50 }, 10, 3, true), [10, 3]);
});

test('from afar the thin lines go, the strong ones and the middle stay', () => {
  assert.equal(strength(0, 3), 0);
  assert.ok(strength(1, 3) > 0.9);
  assert.equal(strength(2, 0.5), 1);
});
