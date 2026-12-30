"""Random maps: their codes, what goes with what, and that a code gives the same map on every PC (docs/LEVELGEN.md)."""
import itertools
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from concurrent.futures import ThreadPoolExecutor
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
try:
    import numpy  # noqa: F401
except ImportError:
    raise unittest.SkipTest("numpy is not installed")
import tb_mapcode  # noqa: E402
import tb_paths  # noqa: E402
import tb_randomdesk  # noqa: E402
import tb_randommap  # noqa: E402
import tb_shelf  # noqa: E402
from levelgen import degrees, extras, kit, objectives  # noqa: E402
from tb_mapcode import Choices, Wrong  # noqa: E402

READY = os.path.isdir(os.path.join(tb_paths.OURS, "estratto", "files"))
ALL = frozenset(tb_mapcode.SPECIAL)
# what the generator makes of a few choices, by their codes. When one of these changes, every code out there gives another map:
# raise tb_mapcode.GENERATOR, then write the new codes here
MADE = ("33JH-Z000-0Q8Q", "2CGB-Z000-153S", "2PG5-Z000-1YAE", "3H1D-Z000-2C1A")


class ShelfTest(unittest.TestCase):
    def test_a_new_map_has_no_code_of_an_older_one_with_its_id(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(tb_shelf, "SHELF", d), mock.patch.object(tb_shelf, "MADE", os.path.join(d, "given.json")):
            os.mkdir(os.path.join(d, "abc"))
            tb_shelf.stored(os.path.join(d, "abc", "info.json"), {"name": "Farm 1"})
            tb_shelf.given("me.random-map", "abc", "1")
            self.assertEqual(tb_shelf.made_here({"id": "me.random-map", "mark": "2"}), ("abc", True))
            tb_shelf.not_given("me.random-map")
            self.assertEqual(tb_shelf.made_here({"id": "me.random-map", "mark": "1"}), ("", False))


class CodeTest(unittest.TestCase):
    ONE = Choices("snow", "domination", 12, 120, 4, ALL - {"items"}, tb_mapcode.SEEDS - 1)

    def test_there_and_back(self):
        for c in (self.ONE, Choices("park", "deathmatch", 2, 64, 0, frozenset(), 0)):
            code = tb_mapcode.encode(c, 201)
            self.assertRegex(code, r"^[0-9A-Z]{4}(-[0-9A-Z]{4}){2}$")
            for typed in (code, code.lower(), code.replace("-", " "), code.replace("-", ""), f" {code} ", code.replace("0", "O").replace("1", "l")):
                self.assertTrue(tb_mapcode.is_code(typed))
                self.assertEqual(tb_mapcode.decode(typed), (c, 201))

    def test_a_wrong_letter_is_noticed(self):
        code = tb_mapcode.encode(self.ONE, 7)
        missed = 0
        for i, was in enumerate(code):
            for ch in tb_mapcode.LETTERS if was != "-" else "":
                if ch != was:
                    try:
                        tb_mapcode.decode(code[:i] + ch + code[i + 1:])
                        missed += 1
                    except Wrong:
                        pass
        self.assertEqual(missed, 0)

    def test_another_generators(self):
        with mock.patch.object(tb_mapcode, "GENERATOR", tb_mapcode.GENERATOR + 1):
            code = tb_mapcode.encode(self.ONE, 7)
        with self.assertRaisesRegex(Wrong, "newer"):
            tb_mapcode.decode(code)

    def test_words_are_seeds(self):
        for word in ("mattia", "a frozen harbour", "123", "harboursnows"):
            self.assertFalse(tb_mapcode.is_code(word))
        self.assertEqual(tb_mapcode.seed_of(" 123 "), 123)
        self.assertEqual(tb_mapcode.seed_of("A  Frozen harbour"), tb_mapcode.seed_of("a frozen Harbour "))

    def test_it_names_what_the_generator_has(self):
        self.assertEqual(tb_mapcode.WORLDS, tuple(w.name for w in kit.WORLDS))
        self.assertEqual(tb_mapcode.GOALS, objectives.GOALS)
        self.assertEqual(set(tb_mapcode.SPECIAL), set(extras.KINDS))


class ChoicesTest(unittest.TestCase):
    def test_what_is_left_open(self):
        can = tb_randommap.limits()
        for seed in range(300):
            c = tb_randommap.choose(seed, seed % 5)
            self.assertIn(c.world, can["worlds"][c.goal])
            self.assertLessEqual(c.teams, can["teams"][c.goal][c.size])
            self.assertEqual(c.size, degrees.DEGREES[c.crazy].side)
            self.assertEqual(tb_randommap.choose(seed, seed % 5, goal="capture").goal, "capture")
        self.assertEqual(tb_randommap.choose(1, 4, goal="capture").teams, 4)
        with self.assertRaises(Wrong):
            tb_randommap.choose(1, 0, "temple", "capture")

    def test_what_is_asked_is_what_is_made(self):
        """every choice of the page with every other: each comes out as it was asked, or is refused in words when no battle has them all"""
        can, refused = tb_randommap.limits(), 0
        limits = mock.patch.object(tb_randommap, "limits", lambda: can)
        with limits:
            for asked in itertools.product(range(5), ("",) + tb_mapcode.WORLDS, ("",) + tb_mapcode.GOALS, (0,) + tb_mapcode.SIZES, (0, 2, 4, 6, 8, 10, 12)):
                crazy, world, goal, size, teams = asked
                possible = any(goal in ("", g) and (not world or world in can["worlds"][g]) and teams <= can["teams"][g][size or 120] for g in tb_mapcode.GOALS)
                for seed in range(12) if possible else (0,):
                    if not possible:
                        refused += 1
                        with self.assertRaisesRegex(Wrong, "There is no|is for up to", msg=asked):
                            tb_randommap.choose(seed, *asked)
                        continue
                    c = tb_randommap.choose(seed, *asked)
                    self.assertEqual((c.world if world else "", c.goal if goal else "", c.size if size else 0, c.teams if teams else 0), asked[1:], asked)
                    self.assertIn(c.world, can["worlds"][c.goal])
                    self.assertLessEqual(c.teams, can["teams"][c.goal][c.size])
        self.assertTrue(refused)

    def test_eight_teams_are_never_a_battle_for_four(self):
        # 64410 is the seed of 2CGH-Z0ZE-D78P: 8 teams were asked, Capture came by chance, and only 4 were made
        self.assertEqual(tb_randommap.choose(64410, 4, size=64, teams=8)[1:4], ("deathmatch", 8, 64))
        self.assertEqual({tb_randommap.choose(s, 4, teams=8).goal for s in range(9)}, {"deathmatch", "domination"})
        self.assertEqual([tb_randommap.choose(1, 0, teams=n).size for n in (4, 8, 10, 12)], [64, 64, 96, 96])
        for asked, words in ((dict(goal="capture", teams=8), "Capture is for up to 4 teams"), (dict(size=64, teams=10), "A battle on a map of 64 × 64 is for up to 8 teams")):
            with self.assertRaisesRegex(Wrong, words):
                tb_randommap.choose(1, **asked)

    def test_the_battle_stays_within_what_a_computer_can_play(self):
        for d in degrees.DEGREES:
            for teams in (2, 4, 8, 12):
                r = degrees.rules(degrees.generator(3), d, "domination", teams, 12, [{"pairs": [[0, 1]] * 6}], [{"group": g} for g in degrees.PILES * 2])
                self.assertLessEqual(r.get("buddies", 4) * teams, degrees.MOST_BUDDIES)


@unittest.skipUnless(READY, "the game's own files are not here (--editor-data)")
class MapsTest(unittest.TestCase):
    def made(self, c, chance):
        """the code of the map that another run of the program makes, with another order of Python's sets"""
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, "map")
            r = subprocess.run([sys.executable, "-W", "ignore", os.path.join(tb_paths.ROOT, "tools", "tb_randommap.py"), c.world, c.goal, str(c.teams), str(c.size),
                                str(c.crazy), ",".join(c.special), str(c.seed), out], env=dict(os.environ, TB_EDITOR_DATA=tb_paths.OURS, PYTHONHASHSEED=chance),
                               capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr[-500:])
            self.assertTrue(r.stdout.startswith(f"PROGRESS 0 {tb_randommap.STEPS}"))
            code = tb_shelf.stored(os.path.join(out, "info.json"))["code"]
            with zipfile.ZipFile(os.path.join(out, "map.tbmap")) as z:
                self.assertIn(code, json.loads(z.read("manifest.json"))["description"])
            return code

    def test_the_codes_still_give_their_maps(self):
        with ThreadPoolExecutor(min(len(MADE), os.cpu_count() or 1)) as many:
            self.assertEqual(tuple(many.map(lambda i: self.made(tb_mapcode.decode(MADE[i])[0], str(i)), range(len(MADE)))), MADE)


class DeskTest(unittest.TestCase):
    def test_says_what_is_wrong(self):
        desk = tb_randomdesk.RandomDesk(mock.Mock(can=lambda: True))
        with mock.patch.object(tb_randomdesk, "OURS", "x"):
            for body, words in (({"seed": "331G-Z060-WGCX"}, "mistake"), ({"world": "moon"}, "choices"), ({"world": "temple", "goal": "capture"}, "There is no Capture in the Temple")):
                with self.assertRaisesRegex((ValueError, tb_shelf.Problem), words):
                    desk.make(body)
        with mock.patch.object(tb_randomdesk, "OURS", ""), self.assertRaisesRegex(tb_shelf.Problem, "launcher"):
            desk.make({})


if __name__ == "__main__":
    unittest.main()
