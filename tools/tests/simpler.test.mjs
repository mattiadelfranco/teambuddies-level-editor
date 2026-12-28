// Which version of an HD model of the level's own is drawn (web/js/simpler.js), and that hdsimpler.wasm makes them: node --test tools/tests
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { versionFor } from '../../web/js/simpler.js';

// a camera at the origin that looks along z, a picture of 90 degrees and 1000 points each way
const cam = { vp: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, -1, 0], scale: 1, w: 1000, h: 1000, wide: 0.03 };
const mesh = { lo: [-0.5, 0, -0.5], hi: [0.5, 1, 0.5], versions: [{ off: 0.01 }, { off: 0.1 }] };
const at = (x, z, size = 1) => versionFor({ mesh, x, y: 0, z, size }, cam);

test('the farther away, the simpler, and a larger one stays fine for longer', () => {
  assert.deepEqual([at(0, 3), at(0, 10), at(0, 100)], [0, 1, 2]);
  assert.equal(at(0, 10, 2), 0);
});
test('what is out of the picture is not drawn, what is at its edge or around the camera is, as it is', () => {
  assert.deepEqual([at(30, 10), at(-30, 10), at(0, -5)], [-1, -1, -1]);
  assert.equal(at(10.5, 10), 1);
  assert.equal(at(0, 0), 0);
});

test('hdsimpler.wasm makes a flat sheet of many triangles into one of few', async () => {
  const wasi = new Proxy({}, { get: () => () => 0 });
  const wasm = readFileSync(new URL('../../web/js/hdsimpler.wasm', import.meta.url));
  const e = (await WebAssembly.instantiate(wasm, { wasi_snapshot_preview1: wasi })).instance.exports;
  e._initialize();
  const SIDE = 20, line = SIDE + 1, places = [], pictures = [], corners = [];
  for (let z = 0; z <= SIDE; z++) for (let x = 0; x <= SIDE; x++) { places.push(x * 64, 0, z * 64); pictures.push(x * 1600, z * 1600); }
  for (let z = 0; z < SIDE; z++) for (let x = 0; x < SIDE; x++) { const o = z * line + x; corners.push(o, o + 1, o + line, o + 1, o + line + 1, o + line); }
  const give = list => { const p = e.tb_alloc(list.byteLength); new Uint8Array(e.memory.buffer).set(new Uint8Array(list.buffer), p); return p; };
  const count = e.tb_simpler(give(new Float32Array(places)), give(new Int16Array(pictures)), places.length / 3, 1, give(new Uint32Array(corners)), corners.length);
  assert.ok(count >= 2);
  assert.ok(e.tb_corner_count(count - 1) < corners.length / 4);
  assert.ok(e.tb_off(count - 1) < 0.5);
});
