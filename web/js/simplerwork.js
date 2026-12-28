// Makes the simpler versions of a level's own HD models with hdsimpler.wasm, the game's own runtime/hd_simpler.cpp (tools/hd).
// Asked with {id, places, pictures, repeats, corners}, it answers {id, versions: [{off, corners}]}, each with half the triangles
// of the one before. Some models take a second or two, so it is a worker, one model after the other.
let ready = null;

async function start() {
  const response = await fetch('/js/hdsimpler.wasm');
  if (!response.ok) throw new Error('hdsimpler.wasm');
  const wasi = new Proxy({}, { get: () => () => 0 });      // the C++ library asks for a system; nothing here uses it
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), { wasi_snapshot_preview1: wasi });
  instance.exports._initialize();
  return instance.exports;
}

function versionsOf(e, { places, pictures, repeats, corners }) {
  const given = [places, pictures, corners].map(list => {
    const at = e.tb_alloc(list.byteLength);
    new Uint8Array(e.memory.buffer).set(new Uint8Array(list.buffer, list.byteOffset, list.byteLength), at);
    return at;
  });
  const count = e.tb_simpler(given[0], given[1], places.length / 3, repeats, given[2], corners.length);
  given.forEach(at => e.tb_free(at));
  return Array.from({ length: count }, (_, i) => {
    const at = e.tb_corners(i);
    return { off: e.tb_off(i), corners: new Uint32Array(e.memory.buffer.slice(at, at + 4 * e.tb_corner_count(i))) };
  });
}

onmessage = async ({ data }) => {
  try {
    const versions = versionsOf(await (ready = ready || start()), data);
    postMessage({ id: data.id, versions }, versions.map(v => v.corners.buffer));
  } catch (error) {
    postMessage({ id: data.id, versions: [], failed: String(error) });      // the model is drawn as it is
  }
};
