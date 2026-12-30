// Play area: make a map smaller. The engine's grid stays as it is, 64 x 64 tiles on the game's maps (a smaller one is engine work), so the
// part you keep stays where it is (or is moved to the middle) and everything around it is cut away: the ground there
// drops into a pit (or rises into a wall), the objects, units, crate zones and teleports out there go, and the pads (with
// their bases and flags) out there come inside. The save makes the walls and the AI's no-go cells again from the new heights (tb_walls.py), so
// nobody can leave the area. One undo step.
import { store } from './store.js';
import { items, moveItem, deleteSelection } from './items.js';
import * as TL from './tiles.js';
import { alone } from './symmetry.js';
import { map as MAP } from './size.js';

export const PA = {
  rect: null,        // [x0, z0, x1, z1] in tiles, the corners inclusive of x0/z0, exclusive of x1/z1
  drawing: false,    // the next drag on the map draws it
  border: 'pit',     // 'pit' or 'wall'
  centre: false,     // move the kept part to the middle of the map
};

export function setRect(ax, az, bx, bz) {
  const x0 = Math.max(0, Math.min(MAP.n - 1, Math.floor(Math.min(ax, bx)))), z0 = Math.max(0, Math.min(MAP.n - 1, Math.floor(Math.min(az, bz))));
  const x1 = Math.max(x0 + 1, Math.min(MAP.n, Math.ceil(Math.max(ax, bx)))), z1 = Math.max(z0 + 1, Math.min(MAP.n, Math.ceil(Math.max(az, bz))));
  PA.rect = [x0, z0, x1, z1];
}

const inside = (r, tx, tz) => tx >= r[0] && tx <= r[2] && tz >= r[1] && tz <= r[3];

// the cut; returns a line for the page to say, or throws with the reason. It is of the whole map: symmetry has nothing to add
export const apply = () => alone(cut);
function cut() {
  let r = PA.rect;
  if (!r) throw new Error('Draw the part to keep first.');
  if (r[2] - r[0] < 12 || r[3] - r[1] < 12) throw new Error('Too small: keep at least 12 x 12 tiles.');
  const ed = store.ed, hm = ed.hm, tl = ed.tiles;
  let moved = 0, gone = 0;
  store.beginGesture();
  store.apply(() => {
    // 1. to the middle: tiles, heights and what stands on them, shifted together
    if (PA.centre) {
      const dx = Math.round(MAP.m - (r[0] + r[2]) / 2), dz = Math.round(MAP.m - (r[1] + r[3]) / 2);
      if (dx || dz) {
        const w = r[2] - r[0], h = r[3] - r[1];
        const recs = new Uint8Array(w * h * 28), hs = new Int16Array((w + 1) * (h + 1));
        for (let z = 0; z < h; z++) for (let x = 0; x < w; x++)
          recs.set(tl.subarray(((r[1] + z) * MAP.n + r[0] + x) * 28, ((r[1] + z) * MAP.n + r[0] + x) * 28 + 28), (z * w + x) * 28);
        for (let z = 0; z <= h; z++) for (let x = 0; x <= w; x++) hs[z * (w + 1) + x] = hm[(r[1] + z) * MAP.c + r[0] + x];
        const moveNow = items().filter(it => inside(r, it.x / 8, it.z / 8));
        const nr = [r[0] + dx, r[1] + dz, r[2] + dx, r[3] + dz];
        for (let z = 0; z < h; z++) for (let x = 0; x < w; x++)
          tl.set(recs.subarray((z * w + x) * 28, (z * w + x) * 28 + 28), ((nr[1] + z) * MAP.n + nr[0] + x) * 28);
        for (let z = 0; z <= h; z++) for (let x = 0; x <= w; x++) hm[(nr[1] + z) * MAP.c + nr[0] + x] = hs[z * (w + 1) + x];
        if (ed.pth) {      // what the ground does goes with it (surface.js)
          const was = ed.pth.slice();
          for (let z = 0; z < h * 2; z++) ed.pth.set(was.subarray((r[1] * 2 + z) * MAP.h + r[0] * 2, (r[1] * 2 + z) * MAP.h + r[2] * 2), (nr[1] * 2 + z) * MAP.h + nr[0] * 2);
          ed.pthTouched = true;
        }
        for (const it of moveNow) moveItem(it, it.x + dx * 8, it.z + dz * 8);
        r = PA.rect = nr;
        ed.tilesTouched = true;
      }
    }
    // 2. the ground around it: a pit below the lowest point kept, or a wall above the highest
    let lo = 32767, hi = -32768;
    for (let z = r[1]; z <= r[3]; z++) for (let x = r[0]; x <= r[2]; x++) {
      const v = hm[z * MAP.c + x];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const out = PA.border === 'wall' ? Math.min(32767, hi + 120) : Math.max(-32768, lo - 120);
    for (let z = 0; z <= MAP.n; z++) for (let x = 0; x <= MAP.n; x++)
      if (!(x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3])) hm[z * MAP.c + x] = out;
    ed.hmTouched = true;
    // 3. what is out there: the pads, crate zones and finale spots come inside (a level needs them), the rest goes
    const drop = [];
    for (const it of items()) {
      const tx = it.x / 8, tz = it.z / 8;
      if (inside(r, tx, tz)) continue;
      if (it.k === 's0') {
        const edge = ed.padSize === 3 ? 2 : 1.5;
        moveItem(it, Math.max(r[0] + edge, Math.min(r[2] - edge, tx)) * 8, Math.max(r[1] + edge, Math.min(r[3] - edge, tz)) * 8);
        moved++;
      } else if (it.k === 'cz') {
        moveItem(it, Math.max(r[0] + 4, Math.min(r[2] - 4, tx)) * 8, Math.max(r[1] + 4, Math.min(r[3] - 4, tz)) * 8);
        moved++;
      } else if (it.k === 'in' && /^(BSE|base_flag)/i.test(store.lvl.models[ed.inst[it.i][0]] || '')) {
        // a team's base and its flag come inside with the pads (a pad claims the nearest base)
        moveItem(it, Math.max(r[0] + 2, Math.min(r[2] - 2, tx)) * 8, Math.max(r[1] + 2, Math.min(r[3] - 2, tz)) * 8);
        moved++;
      } else if (it.k === 'fs') {
        moveItem(it, Math.max(r[0] + 4, Math.min(r[2] - 4, tx)) * 8, Math.max(r[1] + 4, Math.min(r[3] - 4, tz)) * 8);
        moved++;
      } else drop.push({ k: it.k, i: it.i });
    }
    if (drop.length) {
      store.group = drop.length > 1 ? drop : [];
      store.sel = drop[0];
      deleteSelection();
      gone = drop.length;
    }
    store.sel = null;
    store.group = [];
  }, 'hm');
  store.emit('tiles-restored');
  store.endGesture();
  return `The map is now ${r[2] - r[0]} x ${r[3] - r[1]} tiles.${gone ? ` ${gone} thing${gone > 1 ? 's' : ''} outside went away.` : ''}${
    moved ? ' Teams, crate zones and ending spots came inside.' : ''}`;
}
