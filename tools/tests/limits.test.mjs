// How much a battle has room for (web/js/limits.js, statics.js): node --test tools/tests/limits.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { cfg } from '../../web/js/api.js';
import { most, room } from '../../web/js/limits.js';
import { store } from '../../web/js/store.js';
import * as ST from '../../web/js/statics.js';

// toys 0-39 vehicles, 40-79 weapons, 80-99 buddies, each vehicle with a model of its own
const toys = Array.from({ length: 100 }, (_, i) => (i < 40 ? { group: 'vehicle', vehicle: true, model: 1120 + i } : { group: i < 80 ? 'weapon' : 'buddy' }));
const map = (crates, hidden = [], placed = []) => {
  store.cat = { toys, specialToys: {}, staticModels: {}, statics: {}, staticVehicles: {} };
  store.ed = { crates, padSize: crates && crates.length > 6 ? 3 : 2, extra: placed.map(v => ST.newRecord(256 + v, 0, 0, 0)), pts: { s2: hidden.map(t => [0, 0, 100 + t]) } };
  store.msn = null;
};
const game = (port, tries) => Object.assign(cfg, { port, try: tries });
const SMALL = [[40, 41], [0, 1], [80, 81], [42, 43], [82, 83], [2, 3]];

test('only a PC game that can try a map has the new limits', () => {
  for (const [port, tries, kinds] of [[true, true, 32], [true, false, 8], [false, false, 8], [false, true, 8]]) {
    game(port, tries);
    assert.equal(room().kinds, kinds);
  }
  assert.deepEqual([most('standing'), most('crates')], [18, 40]);
  game(true, true);
  assert.deepEqual([room().standing, most('standing'), room().crates, most('crates')], [18, 64, 40, 195]);
});

test('kinds of vehicle: 8 on a disc image, 32 in the PC game', () => {
  map(SMALL, [], [10, 11, 12, 13]);
  assert.equal(ST.vehiclePlaces(), 8);
  game(false, false);
  assert.match(ST.tooManyKinds(256 + 14), /room for 8 .*never starts/);
  assert.equal(ST.tooManyKinds(256 + 10), '');
  game(true, true);
  assert.equal(ST.tooManyKinds(256 + 14), '');
  map(SMALL, [], Array.from({ length: 28 }, (_, i) => 10 + i));
  assert.match(ST.tooManyKinds(256 + 39), /room for 32 /);
  assert.doesNotMatch(ST.tooManyKinds(256 + 39), /never starts/);
});

test('a battle on its world\'s toys keeps two places for their vehicles', () => {
  map(null, [], [10, 10, 11]);
  assert.equal(ST.vehiclePlaces(), 4);
  assert.equal(ST.differentVehicles(), 2);
});

test('hidden items: 6 of their own on a disc image, many in the PC game, fewer with the bigger piles', () => {
  map(SMALL, [50, 51, 52]);
  game(false, false);
  assert.equal(ST.ownToys().most, 6);
  game(true, true);
  assert.equal(ST.ownToys().most, 52);
  assert.equal(ST.toysOf('weapon'), 4 + 3);
  map([...SMALL, ...SMALL], [50]);
  assert.equal(ST.ownToys().most, 39);
});

test('the bigger piles leave out what there is no room for', () => {
  const weapons = [44, 45, 46, 47, 48, 49].map(t => [t, t + 10]);
  map([...SMALL, ...weapons]);
  game(false, false);
  assert.equal(ST.leftOut().length, 4);     // 4 + 12 weapons, room for 12
  game(true, true);
  assert.deepEqual(ST.leftOut(), []);
  map([...SMALL, ...Array(6).fill([84, 85])]);
  assert.equal(ST.leftOut().length, 4);     // buddies: 12 in either
});
