// Symmetry (web/js/symmetry.js, turns.js): what is done on a part of the map is on the others too.
// Run: node --test tools/tests/symmetry.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { store, CORNER } from '../../web/js/store.js';
import { map } from '../../web/js/size.js';
import * as It from '../../web/js/items.js';
import { ORIENTS, orientIndex, record } from '../../web/js/tiles.js';
import * as SY from '../../web/js/symmetry.js';
import { HALF, LEFT_RIGHT, QUARTER, THREE, TOP_BOTTOM, cellTo, facing, movedTile } from '../../web/js/turns.js';
import { beginStroke, brush, endStroke, moveStroke } from '../../web/js/terrain.js';

const N = 64, MODELS = ['tree', 'BSE_A', 'base_flag'];
const pad = (x, z) => [x, z].map(v => ((v - 1 - N / 2) * 512 + CORNER[2]) & 0xffff).concat(0x200, 0x200);      // its middle at tile corner x, z
const tree = (x, z, turn = 0, m = 0) => [m, x * 8, 0, (N - z) * 8, 1, turn << 16, 0];
function level(over = {}) {
  map.n = N;
  store.entry = '0512';
  store.cat = { s6Names: [], statics: {}, staticVehicles: {}, staticModels: {}, toys: [], toyNames: {} };
  store.lvl = { models: MODELS, animTiles: [], s0: [], padSize: 2 };
  store.msn = null; store.msns = {}; store.sel = null; store.group = []; store._undo = []; store._redo = [];
  const tiles = new Uint8Array(N * N * 28);
  for (let i = 0; i < N * N; i++) tiles.set(record(0, 0, 0, 16), i * 28);
  store.ed = {
    s0: [pad(10, 10)], s3: [[14, 14]], zcfg: [[3, 0, 0, 0, 45000, 0, 150, 0, 4, 0]], s10: [], s6: { extra: 0, records: [] }, extra: [], inst: [],
    pts: { s1: [[0, 0]], s2: [], s12: [], s14: [], s15: [], s16: [], timers: [] }, scene: { models: {}, instead_of: [], placed: [] },
    hm: new Int16Array((N + 1) ** 2), tiles, pth: new Uint8Array(4 * N * N), addModels: [], scripts: {}, crates: null, bigCrates: null, padSize: 2, weapons: {},
    teams: { room: 12, allies: 'none', battles: [] }, ...over,
  };
  store.hm = store.ed.hm;
}
SY.wire();
beforeEach(() => { level(); Object.assign(store.view, { hd: true, grid: false, symmetry: 'off' }); });
const at = k => It.items().filter(o => o.k === k).map(o => [o.x / 8, o.z / 8]);
const sorted = list => [...list].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const even = (values, side, name, same = v => v) => {      // every place has what its images have
  for (let i = 0; i < values.length; i++) for (const way of SY.WAYS[name]) assert.equal(values[cellTo(way, i, side)], same(values[i]), `${name} ${i}`);
};

test('with symmetry off nothing else changes', () => {
  store.apply(() => It.addObject(0, 80, 80));
  assert.deepEqual(at('in'), [[10, 10]]);
});

test('a thing placed is on every part, looking the way its image does, and one Undo takes them all', () => {
  const places = { sides: [[20, 12], [44, 12]], ends: [[20, 12], [20, 52]], half: [[20, 12], [44, 52]],
    mirrored: [[20, 12], [20, 52], [44, 12], [44, 52]], turned: [[12, 44], [20, 12], [44, 52], [52, 20]] };
  for (const [name, want] of Object.entries(places)) {
    level(); SY.choose(name);
    store.apply(() => It.addObject(0, 160, 96));
    assert.deepEqual(sorted(at('in')), want, name);
    store.undo();
    assert.deepEqual(at('in'), [], name);
  }
  assert.equal(facing(HALF, 100, 4096), 2148);
  assert.equal(facing(QUARTER, 100, 4096), 100 + 3072);
  assert.equal(facing(THREE, 100, 4096), 1124);
  assert.equal(facing(LEFT_RIGHT, 100, 4096), 3996);
  assert.equal(facing(TOP_BOTTOM, 100, 4096), 1948);
});

test('one in the middle stays alone', () => {
  SY.choose('turned');
  store.apply(() => It.addObject(0, 256, 256));
  assert.deepEqual(at('in'), [[32, 32]]);
});

test('dragging, turning and deleting one does it to its images, across the middle too', () => {
  SY.choose('half');
  store.apply(() => It.addObject(0, 160, 96));
  const it = It.items().find(o => o.k === 'in' && o.i === 0);
  store.beginGesture();
  for (const x of [200, 250, 256, 262, 400]) store.apply(() => It.moveItem(it, x, 256));
  store.endGesture();
  assert.deepEqual(at('in'), [[50, 32], [14, 32]]);
  store.apply(s => { s.ed.inst[1][5] = 1000 << 16; });
  assert.equal(store.ed.inst[0][5] >>> 16, 3048);
  store.apply(() => { store.sel = { k: 'in', i: 1 }; It.deleteSelection(); });
  assert.deepEqual(at('in'), []);
});

test('one with no image of its kind moves alone', () => {
  store.ed.inst.push(tree(20, 12), tree(44, 52, 0, 1));
  SY.choose('half');
  store.apply(() => It.moveItem({ k: 'in', i: 0 }, 80, 80));
  assert.deepEqual(at('in'), [[10, 10], [44, 52]]);
});

test('a team comes with its images, and a turret is of the team on its own part', () => {
  SY.choose('mirrored');
  store.apply(() => It.moveItem({ k: 's0', i: 0 }, 96, 96));      // alone: it has none yet
  store.apply(() => { store.ed.s0.push(pad(12, 20)); });
  assert.equal(store.ed.s0.length, 5);
  assert.deepEqual(sorted(at('s0').slice(1)), [[12, 20], [12, 44], [52, 20], [52, 44]]);
  store.apply(() => It.addExtra(6, 2, 112, 160));
  const pads = at('s0');
  for (const t of It.items().filter(o => o.k === 'tr')) {
    const [x, z] = pads[store.ed.extra[t.i][8] - 1];
    assert.deepEqual([Math.abs(x - t.x / 8), z], [2, t.z / 8]);
  }
  assert.equal(store.ed.extra.length, 4);
});

test('the map has room for so many teams, and says so', async () => {
  store.ed.teams.room = 2;
  SY.choose('turned');
  store.apply(() => { store.ed.s0.push(pad(12, 20)); });
  assert.equal(store.ed.s0.length, 2);
  await null;
  assert.match(store.log, /no room for 3/);
});

test('a crate zone has the same settings on the other parts, changed there too', () => {
  SY.choose('half');
  store.apply(() => It.addZoneAt(160, 96, [6, 0, 0, 0, -1, -1, 74, 0, 8, 2]));
  assert.deepEqual(at('cz').slice(1), [[20, 12], [44, 52]]);
  store.apply(s => { s.ed.zcfg[1] = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]; });
  assert.deepEqual(store.ed.zcfg[2], store.ed.zcfg[1]);
});

test('the ends of a tunnel lead to each other on every part', () => {
  SY.choose('turned');
  store.apply(() => It.addTeleportPair(80, 40));
  const s = store.ed.s10;
  assert.equal(s.length, 8);
  s.forEach((r, i) => { assert.equal(s[r[0]][0], i); assert.equal(r[1] & 0x100, s[r[0]][1] & 0x100 ? 0 : 0x100); });
  assert.equal(new Set(s.map(r => r.slice(2).join())).size, 8);
});

test('a brush leaves the ground even, over the middle too, and Undo takes it all back', () => {
  for (const name of Object.keys(SY.WAYS)) {
    level(); SY.choose(name);
    Object.assign(brush, { mode: 'raise', radius: 4, strength: 6, snap4: true });
    beginStroke(20, 25);
    for (let i = 0; i < 12; i++) moveStroke(20 + i, 25 + i);
    endStroke();
    const hm = store.ed.hm;
    assert.ok(hm.some(v => v > 0));
    if (name !== 'off') for (let z = 0; z <= N; z++) for (let x = 0; x <= N; x++) for (const [a, b, c, d] of SY.WAYS[name]) {
      const X = 32 + a * (x - 32) + b * (z - 32), Z = 32 + c * (x - 32) + d * (z - 32);
      assert.equal(hm[Z * 65 + X], hm[z * 65 + x], `${name} ${x} ${z}`);
    }
    store.undo();
    assert.ok(store.ed.hm.every(v => v === 0));
  }
});

test('a tile painted is on the other parts with its picture mirrored or turned, and does the same there', () => {
  const pixel = (r, x, y) => {      // as renderCell draws it
    const v = new DataView(r.buffer, r.byteOffset), yy = 63 - y, [a, b, c, d] = [3, 4, 5, 6].map(k => v.getInt8(k));
    return [v.getUint16(0, true) + (x * a + yy * c) / 63, r[2] + (x * b + yy * d) / 63];
  };
  for (const way of [LEFT_RIGHT, TOP_BOTTOM, HALF, QUARTER, THREE]) for (let o = 0; o < 8; o++) {
    const was = record(5, 3, o, 16), now = movedTile(way, was, true), v = new DataView(now.buffer), [a, b, c, d] = way;
    for (const [x, y] of [[0, 0], [63, 0], [0, 63], [10, 41]]) {
      const [p, q] = [x - 31.5, y - 31.5];
      assert.deepEqual(pixel(now, 31.5 + a * p + b * q, 31.5 + c * p + d * q), pixel(was, x, y));
    }
    const u0 = v.getUint16(0, true) & 63, v0 = now[2] & 63, turn = [3, 4, 5, 6].map(k => v.getInt8(k)), like = ORIENTS[orientIndex(u0, v0, turn)];
    assert.deepEqual([like.u0, like.v0, like.d.map(n => n + 0)], [u0, v0, turn]);      // one of the eight the game has
    assert.equal(v.getUint32(24, true), way === HALF ? 0 : 3);
  }
  SY.choose('turned');
  store.apply(s => { s.ed.tiles.set(record(5, 3, 2, 16), (12 * N + 20) * 28); }, 'tiles');
  store.apply(s => { s.ed.pth[24 * 128 + 41] = 4; }, 'pth');
  even(Array.from({ length: N * N }, (_, i) => store.ed.tiles[i * 28 + 7]), N, 'turned');
  even(store.ed.pth, 128, 'turned');
  assert.equal(store.ed.pth.filter(v => v === 4).length, 4);
});

test('a map already begun is made even from one part', () => {
  level({ s0: [pad(10, 10), pad(50, 30), pad(40, 50)], inst: [tree(20, 12), tree(8, 8, 300, 1), tree(40, 40), tree(41, 41), tree(50, 12), tree(32, 5)] });
  store.ed.hm[5 * 65 + 6] = 40; store.ed.hm[50 * 65 + 50] = 80;
  SY.choose('half');
  SY.evenOut([0, -1]);
  assert.deepEqual(sorted(at('s0')), [[10, 10], [14, 34], [50, 30], [54, 54]]);
  assert.deepEqual(sorted(at('in')), sorted([[20, 12], [8, 8], [50, 12], [32, 5], [44, 52], [56, 56], [14, 52], [32, 59]]));
  assert.equal(store.ed.hm[59 * 65 + 58], 40);
  assert.equal(store.ed.hm[50 * 65 + 50], 0);
  store.undo();
  assert.equal(store.ed.inst.length, 6);
  assert.equal(store.ed.hm[50 * 65 + 50], 80);
});
