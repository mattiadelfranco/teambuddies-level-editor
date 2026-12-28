"""The mission script's model (tb_mission.py) and its words (web/js/script.js): no disc needed, the script is made up."""
import json
import os
import shutil
import struct
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "tools"))
import tb_mission  # noqa: E402


def sensor(n, mode, **kw):
    return {"t": 3, "id": n, "mode": mode, "scope": 0, "enabled": -1, "strength": 0, "owner": -1, "units": [],
            "teams": [], "props": [], "items": [], "zones": [], **kw}


def rule(mode=-1, **kw):
    return {"t": 1, "mode": mode, "ownerPoints": 0, "otherPoints": 0, "unread": [0, 0],
            **{key: [] for key, _, _ in tb_mission.RULE_LISTS}, **kw}


def test(a, op, value=-1, b=-1):
    return {"t": 4, "a": a, "op": op, "value": value, "b": b}


def example():
    """every type of record, and every list of a rule"""
    return {"timeLimit": 60000, "hudSensor": 1, "hudTotal": 3, "powerUps": 1, "start": [0], "records": [
        test(0, 17), test(2, 0, 1), test(1, 4, 1), test(0, 0, 59999), test(3, 13, 1),
        sensor(0, 5), sensor(1, 0), sensor(2, 0, teams=[[0, 0], [1, 0]]),
        sensor(3, 4, scope=1, teams=None, zones=[[10, 20, 4, 6]]),
        rule(objs=[[100, 28]], conds=[2], crates=[[116, 12, 0, 3]], rearm=[0]),
        rule(6, conds=[4], objs=[[12, 22]], ownerPoints=5),
        rule(2, conds=[1], zones=[[1, 2]], unitsRandom=[[3, 4]], unitsAt=[[5, 1, 6, 7]], props=[[8, 9]], anims=[0],
             strengths=[[3, 7]], spawnProps=[[1, 2, 3, 4]]),
        {"t": 2, "unit": 15, "health": 90, "spare": 75}, {"t": 7, "craters": [[1, 2, 25, 60]]},
        {"t": 8, "team": 1, "flags": -360, "extra": 0, "stack": 0, "enemies": [0], "allies": [2, 3]},
        {"t": 9, "angle": 2048, "x": 1, "z": 2}, {"t": 11, "team": 9, "health": -1, "x": 36, "z": 36},
        {"t": 10, "x": 1, "z": 2, "w": 1, "h": 1, "a0": 0, "a1": 0, "b0": 1, "b1": 1},
        {"t": 12, "raw": [131072, 2, 62, 13, 66, 13, 2048, 4]},
        {"t": 5, "conds": [1], "teams": None, "unlocks": [3], "missions": [5], "loseMsg": 255, "winMsg": 255,
         "screen": 255, "unread": [255, 0]},
        {"t": 6, "conds": [3], "teams": [0], "unlocks": [], "missions": [], "loseMsg": 255, "winMsg": 255,
         "screen": 255, "unread": [255, 0]}]}


EMPTY = {"header": bytes(0x38), "indices": [], "records": [], "tail": b""}


class ModelTest(unittest.TestCase):
    def test_model_to_file_and_back(self):
        data = tb_mission.serialize(tb_mission.from_model(example(), EMPTY))
        ms = tb_mission.parse(data)
        self.assertEqual(ms["tail"], b"")
        self.assertEqual(tb_mission.to_model(ms), example())
        self.assertEqual(tb_mission.serialize(tb_mission.from_model(tb_mission.to_model(ms), ms)), data)
        self.assertEqual(struct.unpack_from("<12h", data, 0x10), (3, 1, 4, 5, 1, 1, 1, 1, 1, 1, 1, 1))

    def refused(self, change):
        m = example()
        change(m)
        with self.assertRaises(ValueError):
            tb_mission.from_model(m, EMPTY)

    def test_what_the_engine_would_read_or_write_past_is_refused(self):
        self.refused(lambda m: m["records"][9]["conds"].append(99))
        self.refused(lambda m: m["records"][9]["rearm"].append(3))
        self.refused(lambda m: m["records"][1].update(a=4))
        self.refused(lambda m: m["records"][1].update(a=-1))
        self.refused(lambda m: m["start"].append(5))
        self.refused(lambda m: m["records"][9].update(objs=[[1, 1]] * 3))
        self.refused(lambda m: m["records"][6].update(id=0))
        self.refused(lambda m: m.update(start=[0] * 5))
        self.refused(lambda m: m["records"][9].update(ownerPoints=5))

    def test_relations_keep_the_script_whole(self):
        ms = tb_mission.from_model(example(), EMPTY)
        tb_mission.set_relations(ms, {0: {"nemici": [1], "alleati": []}})
        again = tb_mission.from_model(tb_mission.to_model(ms), ms)
        self.assertEqual(struct.unpack_from("<h", again["header"], 0x1e)[0], 2)
        self.assertEqual(tb_mission.get_relations(again, 2)[0], {"nemici": [1], "alleati": []})


@unittest.skipUnless(shutil.which("node"), "node is not installed")
class WordsTest(unittest.TestCase):
    def run_js(self, body):
        code = (f"import * as S from {json.dumps('file://' + os.path.join(ROOT, 'web/js/script.js'))};"
                f"const m = {json.dumps(example())};"
                "const text = h => h.replace(/<select.*?<\\/select>/g, s => (/selected>([^<]*)/.exec(s) || [])[1])"
                ".replace(/<button[^>]*class=\"ms-(more|out)\".*?<\\/button>/g, '').replace(/<input[^>]*value=\"([^\"]*)\"[^>]*>/g, '$1').replace(/<[^>]*>/g, '').replace(/&#39;/g, \"'\");"
                "let near = \"Team 2's base\"; const say = () => { const d = S.describe(m, {units: {5: 'Farmer', 15: 'Lion'}, battle: true, mode: 1,"
                " teams: 2, nearest: () => ({label: near, far: 0}),"
                " weapon: k => (k === 3 ? 'Shotgun' : '')});"
                " return {goals: d.goals.map(g => text(g.title + ' when ' + g.when.join(' and '))),"
                " rules: d.rules.map(r => text(r.when.join(' and ') + ' > ' + r.then.join(', '))), setup: d.setup.map(text)}; };"
                + body)
        r = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def test_sentences(self):
        d = self.run_js("console.log(JSON.stringify(say()))")
        self.assertEqual(d["goals"], ["Win when only 1 team is left alive", "Team 1 loses when clock 1 reaches 1:00"])
        self.assertEqual(d["rules"][0], "Team 2's base is destroyed > drop a black crate with Shotgun here, "
                                        "add 1 to counter 1")
        self.assertIn("any team takes zone 1", d["rules"][1])
        self.assertIn("send in 1 Farmer here", d["rules"][2])
        self.assertIn("In Capture, Lion comes back 90 steps after it died 25 a second", d["setup"])

    def test_a_counter_says_what_it_counts(self):
        d = self.run_js(
            "const model = JSON.stringify(m.records[9]), rule = (objs, conds) => ({...JSON.parse(model), objs, conds, crates: [], rearm: []});"
            "m.records = m.records.filter(r => r.t === 3 || r.t === 4); m.start = [];"
            "const s = m.records.filter(r => r.t === 3), counter = s.findIndex(r => r.mode !== 5 && [r.units, r.teams, r.props, r.items].every(l => l && !l.length));"
            "const c = m.records.filter(r => r.t === 4).length;"
            "m.records.push({t: 4, a: counter, b: 0, op: 4, value: 1}, {t: 4, a: counter, b: 0, op: 0, value: 2});"
            "m.records.push(rule([[10, 10]], [c]), rule([[20, 10]], [c]), rule([[30, 10]], [c]), rule([], [c + 1]));"
            "near = 'house 1'; const out = [say().rules[3]]; m.records[m.records.length - 5].value = 4; out.push(say().rules[3]);"
            "m.records[m.records.length - 6].value = 2; out.push(say().rules[3]); console.log(JSON.stringify(out))")
        self.assertIn("2 of these houses are destroyed", d[0])
        self.assertNotIn("counter", d[0])
        self.assertIn("only 3 are in the list", d[1])
        self.assertIn("counter 1 is 4 (changed by events 1, 2 and 3)", d[2])

    def test_time_limit_takes_its_clocks_along(self):
        d = self.run_js("S.setValue(m, 'timeLimit', 'time', '5:30');"
                        "console.log(JSON.stringify([m.timeLimit, m.records[3].value, S.setValue(m, 'timeLimit', 'time', 'x')]))")
        self.assertEqual(d, [330000, 329999, False])

    def test_moving_goes_where_the_map_was_clicked(self):
        d = self.run_js("S.moveTo(m, 'records.9.crates.0', 200, 100); S.moveTo(m, 'records.9.objs.0', 200, 100);"
                        "const c = m.records[9].crates[0], o = m.records[9].objs[0];"
                        "console.log(JSON.stringify([S.cellSpot(c[0], c[1]), S.objectSpot(...o), c.slice(2)]))")
        self.assertEqual(d, [{"x": 200, "z": 100}, {"x": 200, "z": 100}, [0, 3]])


# the engine's tick on a script, as far as the templates need it: endings, rules, then sensors (docs/FORMATS.md)
ENGINE = """
const E = await import(EDIT);
function play(m, ticks, at) {
  const of = t => m.records.filter(r => r.t === t), conds = of(4), sensors = of(3);
  const s = sensors.map(() => ({v: 0, on: false, owner: -1})), ran = of(1).map(() => false);
  const act = c => { const q = s[c.a]; if (c.op === 4) q.v += c.value; if (c.op === 17) { q.on = true; q.v = 0; } };
  const holds = c => c.op === 14 ? s[c.a].owner === c.value : c.op === 17 || c.op === 4 ? true
    : (v => c.op === 0 ? v === c.value : c.op === 1 ? v < c.value : v > c.value)(s[c.a].v);
  m.start.forEach(c => act(conds[c]));
  for (let t = 0; t < ticks; t++) {
    const w = at(t);          // {owner: who has the zone, broken: the objects destroyed}
    const end = m.records.find(r => (r.t === 5 || r.t === 6) && r.conds.every(c => holds(conds[c])));
    if (end) return [end.t === 5 ? "win" : "lose", end.teams[0], t];
    of(1).forEach((r, i) => {
      if (ran[i] || r.objs.some(o => !(w.broken || []).includes(o.join())) || !r.conds.every(c => holds(conds[c]))) return;
      ran[i] = true; r.conds.forEach(c => act(conds[c])); r.rearm.forEach(k => { ran[k] = false; });
    });
    s.forEach((q, i) => { if (sensors[i].mode === 5 && q.on) q.v += 40; if (sensors[i].mode === 4 && w.owner !== undefined) q.owner = w.owner; });
  }
  return null;
}
const blank = () => ({timeLimit: -1000, hudSensor: -1, hudTotal: 0, powerUps: 1, start: [], records: []});
const made = (t, places, battle) => { const x = blank(); t.make(x, places, {battle, teams: 4}); return x; };
""".replace("EDIT", json.dumps("file://" + os.path.join(ROOT, "web/js/script_edit.js")))


class TemplatesTest(WordsTest):
    test_sentences = test_time_limit_takes_its_clocks_along = test_moving_goes_where_the_map_was_clicked = None

    def test_goals_end_the_battle_when_they_say(self):
        d = self.run_js(ENGINE + """
          const P = [{x: 40, z: 80}], O = [[10, 108], [20, 108]], o = O.map(p => p.join()), G = E.GOALS;
          console.log(JSON.stringify([
            play(made(G.destroy, O, true), 100, t => ({broken: t < 10 ? [] : t < 50 ? [o[0]] : o})),
            play(made(G.destroy, O, true), 100, t => ({broken: [o[0]]})),
            play(made(G.protect, [O[0]], true), 100, t => ({broken: t < 10 ? [] : [o[0]]})),
            play(made(G.survive, [], false), 9000, t => ({})),
            play(made(G.hold, [P[0]], true), 9000, t => ({owner: t < 1000 ? 2 : 1})),
            play(made(G.hold, [P[0]], true), 9000, t => ({owner: (t / 1000 | 0) % 4})),
            play(made(G.points, [P[0]], true), 9000, t => ({owner: t < 1000 ? -1 : t < 2000 ? 3 : 0}))]))""")
        self.assertEqual([x and x[:2] for x in d], [["win", 0], None, ["lose", 0], ["win", 0], ["win", 1], None, ["win", 0]])
        self.assertAlmostEqual(d[4][2], 2500, delta=4)     # a minute from when team 2 took it, at 25 ticks a second
        self.assertEqual(d[3][2], 4500)

    def test_every_template_is_accepted_and_can_be_taken_out(self):
        d = self.run_js(ENGINE + """
          const all = {...E.GOALS, ...E.ZONES}, out = {};
          const when = {one: {when: 'destroyed', objects: [[10, 10]]}, some: {when: 'destroyed', objects: [[10, 10], [20, 10], [30, 10]], need: 2},
            enters: {when: 'enters', zone: {x: 40, z: 80}}, time: {when: 'time', time: 60000}};
          const then = {crate: {then: 'crate', at: {x: 80, z: 80}, kind: 0}, zone: {then: 'zone', crates: [5, 6]}, units: {then: 'units', at: {x: 80, z: 80}, unit: 35, count: 2}};
          for (const w in when) for (const t in then) all[w + ' ' + t] = {places: [], make: x => E.addEvent(x, {...when[w], ...then[t]})};
          for (const [name, t] of Object.entries(all)) {
            const x = JSON.parse(JSON.stringify(m)), n = x.records.length;
            t.make(x, t.places.map((p, k) => (p.object ? [10 + k, 20] : {x: 40, z: 80})), {battle: true, teams: 4});
            const back = JSON.parse(JSON.stringify(x));
            for (let i; (i = back.records.findIndex((r, k) => k >= n && (r.conds || r.mode === 2 || r.mode === 3))) >= 0;)
              (back.records[i].t === 3 ? E.removeZone : E.removeWhole)(back, i);
            out[name] = [x, back];
          }
          console.log(JSON.stringify(out))""")
        self.assertEqual(len(d), 21)
        for name, (added, back) in d.items():
            with self.subTest(name):
                tb_mission.from_model(added, EMPTY)
                self.assertEqual(back, example())

    def test_an_event_counts_its_objects(self):
        d = self.run_js(ENGINE + """
          const o = [[10, 10], [20, 10], [30, 10]], keys = o.map(p => p.join()), out = [];
          const event = x => x.records.findIndex(r => r.crates && r.crates.length), told = x => { m.records = x.records; m.start = []; near = 'house 1';
            const e = say().rules[x.records.filter(r => r.t === 1).findIndex(r => r.crates.length)]; return e.split(' > ')[0]; };
          // what fires it: a mark of its own that the test's engine can see, an ending on the same count
          const fires = (x, broken) => { const y = JSON.parse(JSON.stringify(x)), r = y.records[event(y)];
            y.records.push({t: 5, conds: r.conds, teams: [0]}); return !!play(y, 10, () => ({broken})); };
          const x = blank(); E.addEvent(x, {when: 'destroyed', objects: o, need: 2, then: 'crate', at: {x: 80, z: 80}, kind: 0});
          out.push(told(x), fires(x, keys.slice(0, 1)), fires(x, keys.slice(1)), fires(x, keys));      // three at the same instant too
          const a = x.records.findIndex(r => r.t === 3); const c = x.records.filter(r => r.t === 3).indexOf(x.records[a]);
          E.takeFromCount(x, c, 0); out.push(told(x), fires(x, keys.slice(1)));
          E.addToCount(x, c, [40, 10]); out.push(told(x), fires(x, keys.slice(1)));
          const y = blank(); E.addEvent(y, {when: 'destroyed', objects: [o[0]], then: 'crate', at: {x: 80, z: 80}, kind: 0});
          out.push(told(y)); E.addToRule(y, event(y), o[1]); out.push(told(y), fires(y, keys.slice(0, 1)), fires(y, keys.slice(0, 2)));
          E.removeWhole(y, event(y)); out.push(y.records.length); console.log(JSON.stringify(out))""")
        self.assertEqual(d, ["2 of these houses are destroyedhouse 1house 1house 1", False, True, True,
                             "all 2 of these houses are destroyedhouse 1house 1", True,
                             "all 3 of these houses are destroyedhouse 1house 1house 1", False,
                             "house 1 is destroyed", "all 2 of these houses are destroyedhouse 1house 1", False, True, 0])

    def test_removing_renumbers_and_copying_keeps_its_own_values(self):
        d = self.run_js(ENGINE + """
          const x = JSON.parse(JSON.stringify(m)); E.removeRecord(x, 9);
          const y = JSON.parse(JSON.stringify(m)), at = E.copyRecord(y, 10);
          console.log(JSON.stringify([x, y, at]))""")
        gone, copied, at = d
        tb_mission.from_model(gone, EMPTY)
        self.assertEqual([r["conds"] for r in gone["records"] if r["t"] in (1, 5, 6)], [[3], [1], [1], [2]])
        tb_mission.from_model(copied, EMPTY)
        conds = [r for r in copied["records"] if r["t"] == 4]
        new = copied["records"][at]
        self.assertEqual((len(conds), new["conds"], conds[5]["a"]), (6, [5], 4))
        self.assertEqual(copied["records"][:10], example()["records"][:10])


if __name__ == "__main__":
    unittest.main()
