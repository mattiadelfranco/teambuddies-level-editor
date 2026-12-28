// A level's own HD models seen from afar: simpler versions of them, made while the page goes on, and which one to draw. The same as
// the game's (runtime/hd_simpler.cpp, runtime/hd_textured.cpp), so that a map with thousands of fine decorations stays smooth here too.
const SIMPLE_ENOUGH = 3000;        // corners: a model of no more is drawn as it is from any distance
const MOST_PIXELS = 0.75;          // so far a version may be off the model on the screen: that is not seen
const SQUARE = 512;                // the record's units along a square of the ground

let worker = null, asked = 0;
const waiting = new Map();

// Fills in mesh.versions once they are made: [{off (squares), faces, outline}], where faces and outline are numbers of its vertices.
// shape: what ownmodels.js read. Corner i is vertex i; in the outline, behind all faces, it is the one that `turned` says.
export function makeSimpler(mesh, shape, outlined, turned) {
  if (shape.corners.length <= SIMPLE_ENOUGH) return;
  if (!worker) {
    worker = new Worker('/js/simplerwork.js');
    worker.onmessage = ({ data }) => {
      if (data.failed) console.error('simpler models', data.failed);
      waiting.get(data.id)(data.versions);
      waiting.delete(data.id);
    };
  }
  const total = shape.corners.length, id = ++asked;
  waiting.set(id, versions => {
    mesh.versions = versions.map(({ off, corners }) => ({
      off: off / SQUARE,
      faces: corners,
      // the outline's faces go the other way round
      outline: outlined ? corners.map((_, i) => total + turned(corners[turned(i)])) : null,
    }));
  });
  worker.postMessage({ id, ...shape });
}

// Which version of its mesh a thing is drawn with: 0 the model as it is, n mesh.versions[n - 1], -1 none, it is out of the picture
export function versionFor(thing, cam) {
  const { lo, hi, versions } = thing.mesh, size = thing.size || 1, m = cam.vp;
  const x = thing.x, y = thing.y + (lo[1] + hi[1]) / 2 * size, z = thing.z;
  const reach = size * Math.hypot(Math.max(-lo[0], hi[0]), (hi[1] - lo[1]) / 2, Math.max(-lo[2], hi[2]));      // however it is turned
  const row = k => m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k];
  const depth = row(3);
  for (const k of [0, 1]) for (const side of [1, -1]) {
    const edge = Math.hypot(m[3] + side * m[k], m[7] + side * m[4 + k], m[11] + side * m[8 + k]);
    if (depth + side * row(k) < -(reach + cam.wide) * edge) return -1;
  }
  const nearest = depth - reach;
  if (nearest <= 0) return 0;
  const pixels = size * cam.scale * cam.h / 2 / nearest;       // of one square, where the thing is nearest
  let best = 0;
  while (best < versions.length && versions[best].off * pixels <= MOST_PIXELS) best++;
  return best;
}
