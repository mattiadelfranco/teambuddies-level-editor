"""The level generator (docs/LEVELGEN.md): its shapes, plans and scripts, without the disc; with the disc's data in
place (tools/setup.py), whole levels too. python3 -m unittest discover -s tools/tests"""
import json
import os
import shutil
import struct
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
try:
    import numpy as np
except ImportError:
    raise unittest.SkipTest("numpy is not installed")
import tb_mission  # noqa: E402
import tb_paths  # noqa: E402
from levelgen import canvas, check, degrees, design, kit, make, objectives, plans, save, shapes  # noqa: E402

BIND = os.path.join(tb_paths.DATA, "dat_estratto", "bind")
PLAN = {"world": "snow", "teams": 4, "symmetry": 2, "bases": [[12, 12], [52, 12]], "crates": [[32, 32]]}


class ShapesTest(unittest.TestCase):
    def test_symmetry(self):
        rng = np.random.default_rng(1)
        for folds in (2, 4):
            m = shapes.around(shapes.blob(20, 14, 13, 9, rng), folds)
            self.assertTrue((m == np.rot90(m, 4 // folds)).all())
            self.assertEqual(shapes.turn_place(12, 9, folds, folds), (12, 9))

    def test_tidy(self):
        m = np.zeros((65, 65), bool)
        m[10:14, 10:14] = m[14:18, 14:18] = True      # two squares: corners (13, 13) and (14, 14) touch
        m[30, 20:40] = True                           # a line one corner thin
        t = canvas.tidy(m)
        self.assertFalse(t[30].any())
        a, b, c, d = t[:-1, :-1], t[:-1, 1:], t[1:, :-1], t[1:, 1:]
        self.assertFalse(((a & d & ~b & ~c) | (b & c & ~a & ~d)).any())

    def test_turns(self):
        for op in canvas.ALL:
            box = np.zeros((3, 5), int)
            box[0, 4] = 7
            x, z = canvas.moved(4.5, .5, 5, 3, op)
            self.assertEqual(canvas.turned(box, op)[int(z), int(x)], 7)

    def test_shut(self):
        h, s = np.zeros((65, 65), int), np.zeros((128, 128), np.uint8)
        h[20:, :] = 24
        s[80:84, 80:84] = 4                           # lava, tiles 40-41
        wall = canvas.shut(h, s)[::2, ::2]
        self.assertTrue(wall[19].all() and not wall[18].any() and not wall[20].any())
        self.assertTrue(wall[39:43, 39:43].all() and not wall[38, 38:44].any())

    def test_lava_is_open_with_a_line_round_it(self):
        h, s = np.zeros((65, 65), int), np.zeros((128, 128), np.uint8)
        h[20:, :] = 24
        s[80:88, 80:88] = 4
        walk, cl2, outlines = save.ways(h, s, [(32, 50)])
        self.assertTrue((walk[80:88, 80:88] == 4).all() and (walk[38:40] == 0x10).all())
        self.assertEqual([struct.unpack_from("<I", b)[0] for b in (cl2, outlines)], [2, 2])      # the cliff's and the lava's


class PlansTest(unittest.TestCase):
    def test_fills_in(self):
        p = plans.check(PLAN)
        self.assertEqual((p["goal"], p["seed"]), ("deathmatch", 0))

    def test_refuses(self):
        for change, word in (({"world": "moon"}, "world"), ({"bases": [[12, 99]]}, "bases"), ({"teams": 2}, "teams"), ({"teams": 13}, "2 to 12"), ({"teams": 6, "goal": "capture"}, "2 to 4"),
                             ({"crates": []}, "crates"), ({"goal": "domination"}, "points"), ({"hills": 3}, "hills"),
                             ({"regions": [{"kind": "volcano"}]}, "kind"),
                             ({"regions": [{"kind": "hill", "shape": "ring", "at": [3, 3], "size": [9, 9]}]}, "hole")):
            with self.assertRaisesRegex(ValueError, word):
                plans.check({**PLAN, **change})

    def test_designer_writes_valid_plans(self):
        class Any:
            world, entry = kit.WORLDS[0], 512
        for goal in objectives.GOALS:
            for seed in range(40):
                side = (64, 96, 120)[seed % 3]
                teams = 2 + 2 * (seed % (design.most_teams(goal, side) // 2))
                p = design.plan(Any, seed, teams, goal=goal, crazy=degrees.DEGREES[seed % 5], side=side)
                self.assertEqual(plans.check(json.loads(json.dumps(p)))["teams"], teams)

    def test_many_bases_are_apart(self):
        for seed in range(60):
            for teams, side in ((6, 64), (8, 64), (12, 96), (12, 120)):
                half = design.ring_of_bases(np.random.default_rng(seed), teams, 2, side)
                every = half + [[side - x, side - z] for x, z in half]
                self.assertEqual(len(every), teams)
                self.assertGreaterEqual(min(np.hypot(a - x, b - z) for i, (a, b) in enumerate(every) for x, z in every[:i]), 13)


class ScriptsTest(unittest.TestCase):
    def checked(self, recs):
        m = {"start": [], "records": recs, "hudSensor": -1}
        tb_mission.check_model(m)
        for r in recs:
            tb_mission.model_to_record(r)

    def test_scripts(self):
        self.checked(objectives.domination([(32, 32), (20.5, 11), (43.5, 53)], 4))
        many = objectives.domination([(32, 32)], 8)
        self.checked(many)
        self.assertIsNone(next(r for r in many if r["t"] == 3)["teams"])                # any team: a sensor lists four at most
        self.checked(objectives.capture([(9, 55, 2), (55, 9, 2), (9, 9, 2)], 59))
        self.checked(objectives.bombball([(32, 48), (32, 16)]))
        self.checked(objectives.deathmatch())
        recs, start = objectives.black_crates(objectives.domination([(32, 32), (20, 11)], 4, 3), (32.5, 30.5), 60)
        self.checked(recs)
        of = {t: [r for r in recs if r["t"] == t] for t in (1, 4)}
        drops = [(i, r) for i, r in enumerate(of[1]) if r["crates"]]
        self.assertEqual([r["rearm"] for _, r in drops], [[drops[1][0]], [drops[0][0]]])      # each makes the other ready
        self.assertEqual([of[4][r["conds"][0]]["value"] for _, r in drops], [60000, 120000])
        self.assertEqual((of[4][start[0]]["op"], drops[1][1]["conds"][1]), (15, start[0]))      # the clock starts, and starts again
        self.assertEqual([r["ownerPoints"] for r in of[1]].count(3), 1)                         # the flag in the middle

    def test_zones(self):
        self.assertEqual(objectives.zone_at(32, 48, 2), [62, 29, 4, 4])        # Bomb Ball's first goal is its pad
        for x, z, wide in ((9, 55, 2), (24, 17, 4), (32.5, 40.5, 2)):
            self.assertEqual(objectives.zone_middle(objectives.zone_at(x, z, wide)), (x, z, wide))

    def test_route(self):
        r = objectives.route_bytes([(41, 32), (32, 41), (23, 32), (32, 23)])
        self.assertEqual(struct.unpack_from("<3I", r), (1, 0, 4))
        x, z, dx, dz, far = struct.unpack_from("<4hI", r, 12)
        self.assertEqual((x, z, dz, far), (9 * 512, 0, 0, 6516))
        self.assertGreater(dx, 0)                                              # outward


@unittest.skipUnless(os.path.isdir(BIND), "the disc's levels are not here (tools/setup.py)")
class LevelsTest(unittest.TestCase):
    def test_saves_a_map_with_another_levels_name(self):
        """a new map's files are named after the level it was drawn with, not the one it takes the place of"""
        import editor_server
        with tempfile.TemporaryDirectory() as d, mock.patch.object(editor_server, "MODS", d):
            shutil.copytree(os.path.join(BIND, "0528"), os.path.join(d, "0529"))
            pld = next(f for f in os.listdir(os.path.join(d, "0529")) if f.endswith(".PLD"))
            self.assertFalse(os.path.exists(os.path.join(BIND, "0529", pld)))
            self.assertTrue(editor_server.apply_edits("0529", {"s3": [[20, 20], [40, 40]]})["ok"])

    def made(self, world, goal, teams):
        k = make.kit_for(BIND, world, goal=goal)
        b, _, measures = make.make(k, 11, teams, 4, goal=goal)
        self.assertEqual(check.problems(b.canvas, measures["play"]), [])
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "x.tbmap")
            man = save.package(b.canvas, k, path, "X", "t", "t.x", goal=goal)
            with zipfile.ZipFile(path) as z:
                names = z.namelist()
                folder = os.path.join(d, "0512")
                z.extractall(d)
                os.rename(os.path.join(d, "level"), folder)
                back = kit.Level(folder)
        self.assertEqual(sum(n.startswith("level/") for n in names), 7)
        self.assertEqual(f"rules/{goal}.bin" in names, goal != "deathmatch")
        self.assertEqual((back.look == b.canvas.look).mean() > .98, True)      # all but the pads' pictures
        self.assertTrue((back.height == b.canvas.height).all())
        self.assertEqual(sorted(back.pads), sorted(b.canvas.pads))
        self.assertEqual(len(man["zones"]), len(b.canvas.zones))

    def test_death_match(self):
        self.made("snow", "deathmatch", 4)

    def test_six_teams(self):
        self.made("snow", "deathmatch", 6)
        self.made("temple", "domination", 6)

    def test_two_teams(self):
        self.made("space", "deathmatch", 2)

    def test_domination(self):
        self.made("temple", "domination", 4)

    def test_capture(self):
        self.made("farm", "capture", 4)

    def test_bomb_ball(self):
        self.made("desert", "bombball", 4)

    def test_launch_pads_are_free(self):
        """space's launch pads are pieces of the game's with a turret on them: none may stay in a buddy's way"""
        k = make.kit_for(BIND, "space", jumps=True)
        c = make.make(k, 17, 4, 4, special=("jumps",))[0].canvas
        self.assertTrue(c.tunnels)
        self.assertEqual(c.turrets, [])

    def test_same_seed_same_level(self):
        k = make.kit_for(BIND, "park")
        a, b = (make.make(k, 2, 4, 2)[0].canvas for _ in range(2))
        self.assertTrue((a.look == b.look).all() and (a.height == b.height).all() and a.props == b.props)


if __name__ == "__main__":
    unittest.main()
