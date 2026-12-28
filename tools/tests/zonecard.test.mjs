// The crate zone card (web/js/zonecard.js): node --test tools/tests/zonecard.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_DEFAULT, PRESETS, change, clock, drops, mostWaiting, parseClock, ruleText, timeline, untouched, scriptEffects, sentence } from '../../web/js/zonecard.js';

const row = (init, start, end, rate, max) => [init, 0, start, 0, end, 0, rate, 0, max, 0];

// one crate every 250 ticks until 1500, each picked up as it fell, as the PC port plays a custom level
test('a stop time is only a time: those at the start do not count, and the last ones come no slower', () => {
  assert.equal(drops(row(5, 0, 1500, 250, 20), 0, 4500).length, 5 + 6);
  assert.deepEqual(drops(row(0, 0, 1500, 250, 20), 0, 4500), [0, 251, 502, 753, 1004, 1255]);
});
test('without a stop time: at the start tick, then every rate + 1', () => {
  assert.deepEqual(drops(row(0, 100, -1, 149, 4), 0, 500), [100, 250, 400]);
  assert.deepEqual(drops(GAME_DEFAULT, 1, 130), [0, 61, 122]);
});
test('max caps the crates at the start; end 0 leaves only those; max 0 is none', () => {
  assert.deepEqual(drops(row(10, 0, 0, 0, 6), 0, 4500), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(drops(row(3, 0, -1, 149, 0), 0, 4500), []);
});

test('a rule takes the zone nearest each of its points, never the same one twice', () => {
  const zones = [[10, 10], [12, 10], [50, 50]];
  const rules = [{ mode: 0, zones: [[20, 107], [20, 107]] }, { mode: 1, zones: [[100, 27]] }, { mode: 0, zones: [] }];
  assert.deepEqual(scriptEffects(zones, rules), [
    { zone: 0, starts: true, rule: 0 }, { zone: 1, starts: true, rule: 0 }, { zone: 2, starts: false, rule: 1 }]);
});

test('a zone that a rule starts needs a time to stop at', () => {
  assert.match(ruleText(GAME_DEFAULT, true), /would not fall at all/);
  assert.doesNotMatch(ruleText(PRESETS.Normal, true), /would not/);
});

test('no field makes a row the game cannot run: an end with an interval of 0', () => {
  const fields = [['on', true], ['on', false], ['stop', 'never'], ['stop', 'at'], ['stop', 'start'], ['start', '5:00'],
    ['end', '0:00'], ['end', '9:00'], ['init', '50'], ['init', '0'], ['rate', '0'], ['max', '0'], ['max', '3']];
  let rows = [...Object.values(PRESETS), GAME_DEFAULT, [0, 0, 0, 0, 0, -30, 0, 900, 0, 2]];
  for (let step = 0; step < 3; step++) {
    rows = rows.flatMap(r => fields.flatMap(([f, v]) => (f === 'on' ? [1] : [0, 1]).map(k => change(r, f, k, v))));
    rows = [...new Map(rows.map(r => [r.join(), r])).values()];
    for (const r of rows) for (const k of [0, 1]) {
      assert.ok(r[4 + k] === 0 || r[6 + k] >= 3, r.join());
      assert.ok(r[4 + k] <= 0 || r[4 + k] > r[2 + k], r.join());
    }
  }
});
test('a value that is not one is refused, and only the field changed changes', () => {
  assert.equal(change(PRESETS.Lots, 'start', 0, 'soon'), null);
  assert.equal(change(PRESETS.Lots, 'rate', 0, ''), null);
  assert.deepEqual(change(PRESETS.Crazy, 'start', 1, '1:00'), [10, 0, 0, 1500, -1, -1, 29, 374, 10, 3]);
});
test('the most crates: 40, or what the game has room for, and what a map asks for', () => {
  assert.equal(change(PRESETS.Lots, 'max', 0, '150')[8], 40);
  assert.equal(change(PRESETS.Lots, 'max', 0, '150', 195)[8], 150);
  assert.equal(change(PRESETS.Lots, 'init', 0, '500', 195)[0], 195);
  assert.deepEqual([GAME_DEFAULT, PRESETS.Lots, [6, 0, 0, 0, 0, 0, 0, 0, 9, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]].map(mostWaiting), [10, 10, 6, 0]);
});
test('a tall heap of crates is not drawn whole, and the picture says so', () => {
  assert.ok(timeline([195, 0, 0, 0, 0, 0, 0, 0, 195, 0]).includes('195 red (not all drawn)'));
  assert.ok(!timeline(PRESETS.Crazy).includes('not all drawn'));
});
test('times', () => {
  assert.deepEqual([parseClock('1:30'), parseClock('90'), parseClock('x')], [2250, 2250, null]);
  assert.deepEqual([clock(2250), clock(150), clock(1499)], ['1:30', '0:06', '1:00']);
});
test('the sentence', () => {
  assert.match(sentence(PRESETS.Crazy), /10 red crates<\/b> at the start, then one every 1.2 s, at most 10 on the ground.*From 0:15 also a .*blue crate/);
  assert.equal(sentence([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 'No crates fall here.');
});

test('an endless zone never runs out within an hour: the presets, and any interval chosen', () => {
  const lasts = (r, k) => r[4 + k] >= 0 || drops(r, k, 90000).length >= Math.floor((90000 - r[2 + k]) / (r[6 + k] + 1));
  for (const r of Object.values(PRESETS)) for (const k of [0, 1]) if (r[8 + k]) assert.ok(lasts(r, k), r.join());
  for (let s = 0.2; s < 120; s += 0.2) assert.ok(lasts(change(PRESETS.Lots, 'rate', 0, String(s)), 0), String(s));
});
test('untouched, no more fall once the most are on the ground', () => {
  assert.equal(untouched(PRESETS.Normal, 0, 4500).length, 4);
  assert.deepEqual(untouched(row(0, 0, -1, 149, 1), 0, 4500), [0]);
  assert.match(timeline(PRESETS.Normal), /If nobody touches them<\/span><b>4 red</);
});
test('red crates off and on again', () => {
  const off = change(PRESETS.Normal, 'on', 0, false);
  assert.equal(sentence(off), 'No crates fall here.');
  assert.match(sentence(change(off, 'on', 0, true)), /1 red crate<\/b> at the start/);
});
