// Black crates and their switches (web/js/specials.js): node --test tools/tests/specials.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { specials } from '../../web/js/specials.js';

const rule = o => ({ t: 1, conds: [], crates: [], anims: [], rearm: [], ...o });
const zone = (...z) => ({ t: 3, mode: 4, zones: [z] });
const cond = (a, op, value = -1) => ({ t: 4, a, op, value, b: -1 });
const script = (rules, grounds = []) => ({ records: [
  zone(62, 11, 2, 2), { t: 3, mode: 5, zones: [] },
  cond(0, 13, 1), cond(0, 5, 1), cond(1, 15), cond(1, 0, 60000), ...grounds, ...rules] });
const GROUND = { t: 10, x: 31, z: 6, w: 1, h: 1 };

test('the square a team takes is the switch of the crate its rule drops, and rests as long as the clock says', () => {
  const s = specials(script([rule({ conds: [0, 1, 2], crates: [[63, 64, 0, 1]], rearm: [1] }), rule({ conds: [3], rearm: [0] })]));
  assert.equal(s.crates.length, 1);
  assert.deepEqual([s.crates[0].x, s.crates[0].z, s.crates[0].kind, s.crates[0].again], [252, 252, 1, 60000]);
  assert.deepEqual(s.crates[0].switches, [0]);
  assert.deepEqual([s.switches[0].x, s.switches[0].z, s.switches[0].w, s.switches[0].h], [252, 460, 8, 8]);
  assert.equal(s.switches[0].painted, false);
});
test('painted when the rule changes the ground there, and only there', () => {
  const s = g => specials(script([rule({ conds: [0], crates: [[1, 1, 0, 0]], anims: [0] })], [g])).switches[0].painted;
  assert.equal(s(GROUND), true);
  assert.equal(s({ ...GROUND, x: 32 }), false);
});
test('a rule that nothing makes ready again runs once; a crate without a zone has no switch; two crates share one', () => {
  const s = specials(script([rule({ conds: [3], crates: [[1, 1, 0, 0]] }), rule({ conds: [0], crates: [[1, 1, 0, 0], [5, 5, 0, 1]] })]));
  assert.equal(s.crates[0].again, null);
  assert.deepEqual(s.crates.map(c => c.switches), [[], [0], [0]]);
  assert.deepEqual(s.switches[0].crates, [1, 2]);
});
test('an action on a zone does not make it a switch', () => {
  assert.equal(specials(script([rule({ conds: [1], crates: [[1, 1, 0, 0]] })])).switches.length, 0);
});
