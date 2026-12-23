// What stands on the ground that is copied (tiles.js), pasted with it when its card says so: scenery, turrets and
// vehicles, units, crate zones, items at the start and power-ups. Not the teams (pads, houses, flag poles: a copy of one
// is made in Teams), nor the paths, tunnels and spots of the computer players.
import { store } from './store.js';
import * as It from './items.js';
import { isFlagPole, isTeamHouse } from './names.js';
import { recordModel } from './statics.js';

const LIST = { hw: 's2', pu: 's12' };
const listOf = k => { const st = store.ed; return k === 'in' ? st.inst : k === 'tr' ? st.extra : k === 's6' ? st.s6.records : k === 'cz' ? st.s3 : st.pts[LIST[k]]; };
const KINDS = ['in', 'tr', 's6', 'cz', 'hw', 'pu'];
const near = (list, x, z) => list.reduce((b, o) => (!b || Math.hypot(o.x - x, o.z - z) < Math.hypot(b.x - x, b.z - z) ? o : b), null);
const teamAt = (x, z) => { const p = near(It.items().filter(o => o.k === 's0'), x, z); return p ? p.i + 1 : 0; };

// those whose place is in the w x h tiles from x0, z0: {k, x, z: from its corner, in canvas world units, rec, and more by kind}
export function take(x0, z0, w, h) {
  const st = store.ed, out = [];
  for (const it of It.items()) {
    const x = it.x - x0 * 8, z = it.z - z0 * 8;
    if (!KINDS.includes(it.k) || x < 0 || z < 0 || x >= w * 8 || z >= h * 8) continue;
    if (it.k === 'in' && (isTeamHouse(it.raw) || isFlagPole(it.raw))) continue;
    const t = { k: it.k, x, z, rec: listOf(it.k)[it.i].slice(), raw: it.raw, col: it.col };
    if (it.k === 'cz') { t.cfg = st.zcfg[it.i] ? st.zcfg[it.i].slice() : null; if (t.rec.length < 3) t.rec[2] = it.i; t.rec[3] = t.rec[3] || 0; }   // the shape the server copies, and its turns
    if (it.k === 'pu') t.timer = JSON.parse(JSON.stringify(st.pts.timers[it.i] || null));
    if (it.k === 's6') t.rec[2] = 0;                                             // its route is not copied
    if (it.k === 'tr') t.own = t.rec[8] > 0 && t.rec[8] === teamAt(it.x, it.z);  // the team it is beside: there, the one it is beside then
    out.push(t);
  }
  return out;
}

// the same a quarter turn on, as turnedCopy (tiles.js) turns the w tiles wide ground under them
export function turnedThings(list, w) {
  return list.map(t => {
    const rec = t.rec.slice();
    if (t.k === 'tr') rec[7] = (rec[7] & ~0xfff | (rec[7] - 1024) & 0xfff) & 0xffff;
    if (t.k === 'cz') rec[3] = (rec[3] + 1) % 4;                                 // the server turns its shape
    if (t.k === 'in') {      // the other way when it is one the game mirrors (view3d.js instYaw)
      const flipped = Math.abs((rec[5] << 16) >> 16) > 500;
      rec[5] = rec[5] & ~0x0fff0000 | (((rec[5] >>> 16) + (flipped ? 1024 : -1024)) & 0xfff) << 16;
    }
    return { ...t, rec, x: t.z, z: w * 8 - t.x };
  });
}

// how they look with the copy's corner at tile x0, z0, up higher: as what is being placed (placing.js), in tiles from there
export const pictures = (list, up) => list.map(t => {
  const at = { dx: t.x / 8, dz: t.z / 8 };
  if (t.k === 'in') return { ...at, model: t.raw, rot: t.rec[5], y: (t.rec[2] + up) / 8 };
  const dat = t.k === 'tr' ? recordModel(t.rec) : t.k === 's6' ? (store.cat.s6Models || {})[t.rec[0]] : null;
  if (dat) return { ...at, dat, yaw: t.k === 'tr' ? ((t.rec[7] + 2048) & 0xfff) / 4096 * 2 * Math.PI : 0 };
  return { ...at, square: t.k === 'cz' ? 4 : 0.35, col: t.col };
});

// puts them on the map (inside store.apply); one that is already there, the same in the same place, is not doubled.
// {put, full}: how many, and how many the map had no room for
export function put(list, x0, z0, up) {
  const st = store.ed, n = { put: 0, full: 0 };
  for (const t of list) {
    const to = listOf(t.k), rec = t.rec.slice(), i = to.length;
    if (i >= (It.MOST[t.k] || Infinity)) { n.full++; continue; }
    const x = x0 * 8 + t.x, z = z0 * 8 + t.z;
    if (t.k === 'in') rec[2] += up;
    if (t.own) rec[8] = teamAt(x, z);
    to.push(rec);
    if (t.k === 'cz') { rec[0] = x / 8; rec[1] = z / 8; } else It.moveItem({ k: t.k, i }, x, z);   // a zone's centre can be between two tiles
    const same = t.k === 'cz' || t.k === 'pu' ? 2 : rec.length;
    if (to.some((r, j) => j < i && rec.slice(0, same).every((v, c) => v === r[c] || t.k === 's6' && c === 2))) { to.pop(); continue; }
    if (t.k === 'cz') { st.zcfg.push(t.cfg ? t.cfg.slice() : null); st.zcfgTouched = true; }
    if (t.k === 'pu') { st.pts.timers.push(JSON.parse(JSON.stringify(t.timer))); st.pts.timersTouched = true; }
    n.put++;
  }
  It.countSides();
  return n;
}
