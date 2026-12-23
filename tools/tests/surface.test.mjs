// What the ground does (web/js/surface.js): what is written in the zone map, and what is learned from the pictures.
// Made-up values, no game data. Run: node --test tools/tests/surface.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../../web/js/store.js';
import * as SF from '../../web/js/surface.js';

const at = (x, z) => z * 128 + x;
function level() {
  store.ed = { pth: new Uint8Array(16384 + 32).fill(0x20), hm: new Int16Array(65 * 65), tiles: new Uint8Array(4096 * 28) };
  return store.ed;
}

test('painting changes only what the ground does, and opens it where computer players were kept out', () => {
  const { pth, hm } = level();
  pth[at(10, 10)] = 0x30;
  SF.put(at(10, 10), 0);
  assert.equal(pth[at(10, 10)], 0x30);      // plain ground stays closed
  SF.put(at(10, 10), 4);
  assert.equal(pth[at(10, 10)], 0x24);      // closed, the game would take the lava for plain ground
  SF.put(at(10, 10), 0);
  assert.equal(pth[at(10, 10)], 0x20);
  hm[5 * 65 + 6] = 16;                      // tile (5, 5) is a cliff now
  pth[at(10, 10)] = 0x30;
  SF.put(at(10, 10), 4);
  assert.equal(pth[at(10, 10)], 0x34);
  assert.equal(pth.reduce((n, v) => n + (v !== 0x20), 0), 1);
});

test('a picture goes with what most of its tiles have under them, corner by corner', () => {
  const { pth, tiles } = level();
  for (let i = 0; i < 4096; i++) tiles.set([64, 0, 0, 63, 0, 0, 63], i * 28);      // all the same cell, the second
  for (let i = 0; i < 3000; i++) pth[SF.cellOf(i, 0)] = 0x27;                      // poison in the north-west
  const k = SF.learn(tiles, pth, 4);
  assert.deepEqual([...k.keys()], [1]);
  const { corner } = SF.look(tiles, 0, 4);
  assert.deepEqual([...corner].sort(), [0, 1, 2, 3]);
  assert.deepEqual(corner.map(c => k.get(1)[c]), [7, 0, 0, 0]);
});
