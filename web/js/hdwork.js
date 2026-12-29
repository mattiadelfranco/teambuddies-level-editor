// one painter: hd.wasm (the game's own runtime/hd_land.cpp) on this level; asked for blocks of squares, 8 x 8 each
let e = null, ready = null;
const wasi = new Proxy({}, { get: (_, k) => (...a) => {
  const v = new DataView(e.memory.buffer);
  if (k === 'clock_time_get') { v.setBigUint64(a[2], BigInt(Math.round(performance.now() * 1e6)), true); return 0; }
  if (k === 'fd_write') { let n = 0; for (let i = 0; i < a[2]; i++) n += v.getUint32(a[1] + i * 8 + 4, true); v.setUint32(a[3], n, true); return 0; }
  return k === 'fd_prestat_get' ? 8 : 0;
} });
const put = b => { const u = new Uint8Array(b.buffer, b.byteOffset, b.byteLength), p = e.tb_alloc(u.length); new Uint8Array(e.memory.buffer).set(u, p); return p; };
const give = (b, fn) => { const p = put(b); fn(p); e.tb_free(p); };
function send(k, n) {
  const x = (k & 7) * 8, z = (k >> 3) * 8, np = e.tb_mesh(x, z, x + 8, z + 8), nt = e.tb_tris(), has = [], single = [], drawn = [];
  for (let j = z; j < z + 8; j++) for (let i = x; i < x + 8; i++) { if (e.tb_has(j * 64 + i)) has.push(j * 64 + i); if (e.tb_drawn(j * 64 + i)) drawn.push(j * 64 + i); const one = e.tb_single(j * 64 + i); if (one) single.push([j * 64 + i, one]); }
  const v = e.memory.buffer.slice(e.tb_mesh_at(), e.tb_mesh_at() + np * 16), t = e.memory.buffer.slice(e.tb_tris_at(), e.tb_tris_at() + nt * 4);
  postMessage({ k, n, v, t, nt, np, has, single, drawn }, [v, t]);
}
async function work(d) {
  if (d.wasm) { ready = WebAssembly.instantiate(d.wasm, { wasi_snapshot_preview1: wasi }).then(w => { e = w.exports; e._initialize(); }); return; }
  await ready; // the first map comes before the painter is there: Firefox starts it only after the messages already waiting
  give(d.atlas.idx, i => give(d.atlas.rgb, c => e.tb_atlas(i, d.atlas.w, d.atlas.h, c, d.atlas.rgb.length / 48)));
  give(d.trees, p => e.tb_trees(p, d.trees.length / 3));
  give(d.hm, h => give(d.tiles, t => e.tb_map(h, t)));
  const plain = !!e.tb_layers(d.sheet ? 1 : 0); // a virtual map
  for (const k of d.blocks) {
    const x = (k & 7) * 8, z = (k >> 3) * 8;
    e.tb_paint(x, z, x + 8, z + 8);
    send(k, d.n);
  }
  postMessage({ done: d.n, plain });
}
// what goes wrong in here never reaches the page's onerror by itself (it is in a promise): told, or the page would wait for ever
onmessage = ({ data: d }) => work(d).catch(x => postMessage({ n: d.n, failed: String(x) }));
