// The painters of the HD look (web/js/hdwork.js, hdmodelwork.js): work sent before they are ready waits for them, and a
// painter that fails says so. In Firefox a painter is ready only after the messages already waiting; not so in Chrome.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = n => readFileSync(new URL('../../web/js/' + n, import.meta.url), 'utf8');
const pause = ms => new Promise(done => setTimeout(done, ms));
// a worker with a painter that is ready only a moment after it was asked for
function start(file, instantiate) {
  const said = [], c = vm.createContext({ said, TextEncoder, performance, postMessage: m => said.push(m), WebAssembly: { instantiate: () => pause(20).then(instantiate) } });
  vm.runInContext(code(file), c);
  return { said, send: data => { c.onmessage({ data }); } };
}
const ground = () => {
  const memory = { buffer: new ArrayBuffer(1 << 16) }, none = () => 0;
  return { exports: { memory, _initialize: none, tb_alloc: none, tb_free: none, tb_atlas: none, tb_trees: none, tb_map: none, tb_layers: none, tb_paint: none, tb_mesh: none, tb_tris: none, tb_mesh_at: none, tb_tris_at: none, tb_has: none, tb_drawn: none, tb_single: none } };
};
const job = { n: 7, atlas: { w: 1, h: 1, idx: new Uint8Array(1), rgb: new Uint8Array(48) }, hm: new Int16Array(1), tiles: new Uint8Array(1), trees: new Float32Array(0), blocks: [0, 1] };

test('a map sent before the painter is ready is painted', async () => {
  const w = start('hdwork.js', ground);
  w.send({ wasm: {} }); w.send(job);
  await pause(80);
  assert.deepEqual(w.said.map(m => m.failed || (m.done === undefined ? m.k : 'done ' + m.done)), [0, 1, 'done 7']);
});
test('a painter that can’t start says so for the map it was given', async () => {
  const w = start('hdwork.js', () => { throw new Error('no room'); });
  w.send({ wasm: {} }); w.send(job);
  await pause(80);
  assert.deepEqual(w.said.map(m => [m.n, m.failed]), [[7, 'Error: no room']]);
});
test('so does the painter of the things', async () => {
  const w = start('hdmodelwork.js', () => { throw new Error('no room'); });
  w.send({ wasm: {}, arms: new ArrayBuffer(0) }); w.send({ id: 3, pads: [] });
  await pause(80);
  assert.deepEqual(w.said.map(m => [m.id, m.failed]), [[3, 'Error: no room']]);
});
