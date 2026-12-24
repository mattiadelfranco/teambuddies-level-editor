// The black crates a battle's rules drop and the squares of the ground that set them off ("switches"), as things of the
// map: where they are, what sets each off and when it can again. They live in the mission script (docs/FORMATS.md,
// "Mission script"), so another battle of the map can have others. No page here, so node can test it.
import { cellSpot, isAction, ofType, zoneSpot } from './script.js';
import { map as MAP } from './size.js';

const CLOCK = 5, REACHES = 0;

// {crates: [{rule, ri, k, x, z, kind, again, switches}], switches: [{ri, k, x, z, w, h, painted, crates}]}: rule: its place among
// the rules, ri: the record's, k: the place in its list; x, z: canvas world (512), the middle; again: ms until the rule
// can run again, 0 at once, null never; painted: the rule changes the ground there, so the square is part of the ground
export function specials(m) {
  const conds = ofType(m, 4), sensors = ofType(m, 3), rules = ofType(m, 1), grounds = ofType(m, 10);
  const crates = [], switches = [];
  rules.forEach(({ r, ri }, rule) => {
    if (!r.crates.length) return;
    const mine = r.crates.map((q, k) => {
      const at = cellSpot(q[0], q[1]);
      crates.push({ rule, ri, k, x: at.x, z: at.z, kind: q[3], again: again(rule), switches: [] });
      return crates.length - 1;
    });
    const zones = new Set(r.conds.map(c => conds[c] && conds[c].r).filter(c => c && !isAction(c.op)).flatMap(c => [c.a, c.b])
      .filter(s => sensors[s] && sensors[s].r.zones.length));
    for (const s of zones) sensors[s].r.zones.forEach((zone, k) => {
      let i = switches.findIndex(o => o.ri === sensors[s].ri && o.k === k);
      if (i < 0) {
        const q = zoneSpot(zone);
        i = switches.push({ ri: sensors[s].ri, k, x: q.x + q.w / 2, z: q.z + q.h / 2, w: q.w, h: q.h, painted: false, crates: [] }) - 1;
      }
      const o = switches[i];
      o.painted = o.painted || r.anims.some(a => grounds[a] && over(o, grounds[a].r));
      o.crates.push(...mine);
      for (const c of mine) crates[c].switches.push(i);
    });
  });
  return { crates, switches };

  // a rule runs once, until one (itself too) makes it ready again: the wait is that one's clock
  function again(rule) {
    const waits = rules.filter(x => x.r.rearm.includes(rule)).map(({ r }) => {
      const clock = r.conds.map(c => conds[c] && conds[c].r).find(c => c && c.op === REACHES && sensors[c.a] && sensors[c.a].r.mode === CLOCK);
      return clock ? clock.value : 0;
    });
    return waits.length ? Math.min(...waits) : null;
  }
}
// does a ground animation (tiles) cover part of this square?
function over(o, g) {
  const x = g.x * 8, z = (MAP.n - g.h - g.z) * 8;
  return x < o.x + o.w / 2 && o.x - o.w / 2 < x + g.w * 8 && z < o.z + o.h / 2 && o.z - o.h / 2 < z + g.h * 8;
}
