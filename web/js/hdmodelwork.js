// The painter of the things on an HD map: hdmodels.wasm (the game's own runtime/hd_model.cpp and hd_arms.cpp; tools/hd). Asked for
// the models of one of the disc's files, it answers with each as triangles, and with the pictures they show.
let e = null, last = '', ready = null;
const sent = new Set();      // the pictures the page has already
const wasi = new Proxy({}, { get: (_, k) => (...a) => {
  const v = new DataView(e.memory.buffer);
  if (k === 'clock_time_get') { v.setBigUint64(a[2], BigInt(Math.round(performance.now() * 1e6)), true); return 0; }
  if (k === 'fd_write') { let n = 0; for (let i = 0; i < a[2]; i++) n += v.getUint32(a[1] + i * 8 + 4, true); v.setUint32(a[3], n, true); return 0; }
  return k === 'fd_prestat_get' ? 8 : 0;
} });
const give = (b, fn) => { const p = e.tb_alloc(b.length); new Uint8Array(e.memory.buffer).set(b, p); const r = fn(p, b.length); e.tb_free(p); return r; };
const text = s => new TextEncoder().encode(s + '\0');
const cut = (at, n) => e.memory.buffer.slice(at, at + n);
const SIZE = 512, OLD = 0, PICTURE = 1;

// the pads' pictures, SIDE x SIDE, as their tiles lie in the 8 ways a square can: the light falls on every way from the same side
const SIDE = 128, GLOW = [-0.8, -0.6]; // hd_land.cpp: where the light on borders comes from
const WAYS = [[0, 1, 2], [1, 0, 3], [2, 3, 0], [3, 2, 1], [0, 2, 1], [2, 0, 3], [1, 3, 0], [3, 1, 2]]; // the corner of the picture that the square's first three show
function pads({ atlas, plain, pads: tiles }) {
  last = '';
  e.tb_start(plain ? 1 : 0);
  give(atlas.idx, i => give(atlas.rgb, c => e.tb_atlas(i, atlas.w, atlas.h, c, atlas.rgb.length / 48)));
  const out = [], n = SIDE - 1;
  for (const [key, u, v, clut] of tiles) for (const way of WAYS) {
    const [o, x, z] = way.map(q => [q & 1, q >> 1]), dx = [x[0] - o[0], x[1] - o[1]], dz = [z[0] - o[0], z[1] - o[1]];
    const p = e.tb_pad(u, v, clut, dx[0] * GLOW[0] + dz[0] * GLOW[1], dx[1] * GLOW[0] + dz[1] * GLOW[1]);
    if (p < 0) break;
    const from = new Uint32Array(cut(e.tb_picture(p, SIDE), SIDE * SIDE * 4)), to = new Uint32Array(SIDE * SIDE);
    for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) to[j * SIDE + i] = from[(o[1] * n + i * dx[1] + j * dz[1]) * SIDE + o[0] * n + i * dx[0] + j * dz[0]];
    out.push([key, way[0] * 4 + way[1], to]);
  }
  return out;
}

async function work(d) {
  if (d.wasm) {
    ready = WebAssembly.instantiate(d.wasm, { wasi_snapshot_preview1: wasi }).then(w => { e = w.instance.exports; e._initialize(); give(new Uint8Array(d.arms), e.tb_arms); });
    return;
  }
  await ready; // from here to the answer nothing waits: one model at a time
  if (d.pads) return postMessage({ id: d.id, pictures: [], pads: pads(d) });
  const from = d.from + (d.plain ? '/plain' : '');
  if (last !== from) {
    last = from;
    e.tb_start(d.plain ? 1 : 0);
    for (const [name, tim] of d.tims) give(text(name), n => give(tim, (p, len) => e.tb_tim(n, p, len)));
  }
  const how = give(d.model, (p, n) => e.tb_model(p, n, d.team ?? -1)), verts = cut(e.tb_verts(), e.tb_count() * 36), n = e.tb_batch_count();
  const i = new Int32Array(cut(e.tb_batches(), n * 32)), f = new Float32Array(i.buffer), parts = [], pictures = [];
  for (let k = 0; k < n; k++) {
    const [kind, tex, first, count] = i.subarray(k * 8, k * 8 + 4);
    const pic = kind === OLD ? from + '/' + tex : kind === PICTURE ? tex : null;
    parts.push({ kind, pic, first, n: count, box: [...f.subarray(k * 8 + 4, k * 8 + 8)] });
    if (pic === null || sent.has(pic)) continue;
    sent.add(pic);
    if (kind === OLD) { const s = e.tb_old_size(tex), w = s & 65535, h = s >> 16; pictures.push({ pic, w, h, old: true, data: cut(e.tb_old(tex), w * h * 4) }); }
    else pictures.push({ pic, w: SIZE, h: SIZE, data: cut(e.tb_picture(tex, SIZE), SIZE * SIZE * 4) });
  }
  postMessage({ id: d.id, how, verts, parts, pictures }, [verts, ...pictures.map(p => p.data)]);
}
onmessage = ({ data: d }) => work(d).catch(x => postMessage({ id: d.id, failed: String(x) })); // told: the page's onerror hears nothing of a promise
