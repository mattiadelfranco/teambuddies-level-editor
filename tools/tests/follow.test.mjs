// The places of a rule's objects and crate zones (web/js/follow.js): node --test tools/tests/follow.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { follow, links, placeOf, taken, zonesTaken } from '../../web/js/follow.js';

const rule = o => ({ t: 1, mode: -1, conds: [], objs: [], zones: [], ...o });
const flat = () => 0;
const thing = (x, z, y = 0) => ({ row: [x, z], x, z, y });
const world = (objects, zones = []) => ({ objects, zones, ground: flat });
const move = (t, x, z) => { t.x = x; t.z = z; };

test('the game takes the nearest object, its height too', () => {
  const low = thing(100, 100), high = thing(96, 96, 40);
  assert.equal(taken([low, high], [24, 104], flat).thing, low);
  assert.equal(taken([low, high], [24, 104], () => 40).thing, high);
});

test('the place written is one where the game finds that object', () => {
  const a = thing(100, 100), b = thing(103, 100);      // both round to neighbouring half-tiles
  for (const t of [a, b]) assert.equal(taken([a, b], placeOf([a, b], t, flat), flat).thing, t);
  const c = thing(200, 200), d = thing(200, 200);
  assert.deepEqual([placeOf([c, d], c, flat) !== null, placeOf([c, d], d, flat)], [true, null]);      // one on the other
});

test('a rule goes after its object, and only then', () => {
  const house = thing(100, 100), tree = thing(140, 100), w = world([house, tree]);
  const m = { records: [rule({ objs: [[26, 103]] }), { t: 11, x: 25, z: 103, team: 9, health: -1 }] }, was = links(m, w);
  assert.equal(follow(m, was, w).model, null);
  move(tree, 101, 101);      // another one comes nearer to the place
  assert.equal(taken(w.objects, follow(m, was, w).model.records[0].objs[0], flat).thing, house);
  move(tree, 140, 100);
  move(house, 300, 200);
  const { model } = follow(m, was, w);
  assert.deepEqual(model.records[0].objs, [[75, 78]]);
  assert.deepEqual([model.records[1].x, model.records[1].z], [75, 78]);
  assert.deepEqual(m.records[0].objs, [[26, 103]]);
  move(house, 100, 100);
  assert.deepEqual(follow(model, was, w).model.records, m.records);      // dragged back: the place it had
});

test('one that is gone is told, one far from its place is left alone', () => {
  const house = thing(100, 100), tree = thing(300, 300), w = world([house, tree]);
  const m = { records: [rule({ objs: [[25, 103]] }), rule({ objs: [[60, 60]] })] }, was = links(m, w);
  assert.deepEqual(was.map(l => l.ri), [0]);
  const r = follow(m, was, world([tree]));
  assert.deepEqual([r.model, r.lost.length], [null, 1]);
});

test('crate zones too: each place of a rule has its own', () => {
  const a = thing(80, 80), b = thing(160, 80), w = world([], [a, b]);
  const m = { records: [rule({ mode: 0, zones: [[20, 107], [21, 107]] })] };
  assert.deepEqual(zonesTaken(w.zones, m.records[0].zones).map(q => q.thing), [a, b]);
  const was = links(m, w);
  assert.equal(was.length, 1);      // the second is 9 tiles from its place
  move(a, 240, 160);
  assert.deepEqual(follow(m, was, w).model.records[0].zones[0], [60, 87]);
});
