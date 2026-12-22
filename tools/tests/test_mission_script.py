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
                ".replace(/<input[^>]*value=\"([^\"]*)\"[^>]*>/g, '$1').replace(/<[^>]*>/g, '').replace(/&#39;/g, \"'\");"
                "const say = () => { const d = S.describe(m, {units: {5: 'Farmer', 15: 'Lion'}, battle: true, mode: 1,"
                " teams: 2, nearest: () => ({label: \"Team 2's base\", far: 0})});"
                " return {goals: d.goals.map(g => text(g.title + ' when ' + g.when.join(' and '))),"
                " rules: d.rules.map(r => text(r.when.join(' and ') + ' > ' + r.then.join(', '))), setup: d.setup.map(text)}; };"
                + body)
        r = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def test_sentences(self):
        d = self.run_js("console.log(JSON.stringify(say()))")
        self.assertEqual(d["goals"], ["Win when only 1 team is left alive", "Team 1 loses when clock 1 reaches 1:00"])
        self.assertEqual(d["rules"][0], "Team 2's base is destroyed > drop a hidden weapon crate (kind 3) here, "
                                        "add 1 to counter 1")
        self.assertIn("any team takes zone 1", d["rules"][1])
        self.assertIn("send in 1 Farmer here", d["rules"][2])
        self.assertIn("Health of Lion: 90", d["setup"])

    def test_time_limit_takes_its_clocks_along(self):
        d = self.run_js("S.setValue(m, 'timeLimit', 'time', '5:30');"
                        "console.log(JSON.stringify([m.timeLimit, m.records[3].value, S.setValue(m, 'timeLimit', 'time', 'x')]))")
        self.assertEqual(d, [330000, 329999, False])

    def test_moving_goes_where_the_map_was_clicked(self):
        d = self.run_js("S.moveTo(m, 'records.9.crates.0', 200, 100); S.moveTo(m, 'records.9.objs.0', 200, 100);"
                        "const c = m.records[9].crates[0], o = m.records[9].objs[0];"
                        "console.log(JSON.stringify([S.cellSpot(c[0], c[1]), S.objectSpot(...o), c.slice(2)]))")
        self.assertEqual(d, [{"x": 200, "z": 100}, {"x": 200, "z": 100}, [0, 3]])


if __name__ == "__main__":
    unittest.main()
