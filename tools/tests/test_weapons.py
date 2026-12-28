"""Weapon sets, with tables made up here (no disc needed): python3 -m unittest discover -s tools/tests"""
import json
import os
import struct
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_tbmap  # noqa: E402
import tb_weapons  # noqa: E402

LEVEL = ("X.TIM", "TIM.BND", "MDL.BND", "X.PLD", "X.PND", "X.CL2", "X.PTH")
SET = {"weapons": {"15": {"start_ammo": 200, "sounds_like": 9}}, "shots": {"9": {"damage": 30}},
       "toys": {"40": {"weapon": 29, "icon": 40, "name_en": "BIG ONE"}}}


def disc(folder):
    """the tables of entry 953 as game() reads them: weapon n has n + 1 rounds, fires shot n % 82 and has folder n % 62"""
    bind = os.path.join(folder, "bind")
    os.makedirs(os.path.join(bind, "0953"))
    weapons = b"".join(struct.pack("<25i", n % 62, n + 1, *([0] * 9), n % 82, *([0] * 13)) for n in range(89))
    shots = b"".join(struct.pack("<27i", -1, *([0] * 7), n, *([0] * 16), 0xFFFF if n else 2 << 16 | 5, 0) for n in range(82))
    toys = [(2, 15, 37) if t == 40 else (1, 3, -1) if t == 7 else (0, t, 62) for t in range(180)]
    vehicles = b"".join(struct.pack("<44i", 0, 13 if v == 3 else 0, -1, -1, *([0] * 40)) for v in range(84))
    for name, data in (("WEAPONS.BIN", struct.pack("<I", 89) + weapons),
                       ("PROJECTILES.BIN", struct.pack("<I", 82) + shots + struct.pack("<82I", *([2] * 82))),
                       ("TOYS.BIN", struct.pack("<I", 180) + b"".join(struct.pack("<3i", *t) for t in toys)),
                       ("VEHICLES.BIN", struct.pack("<I", 84) + vehicles)):
        with open(os.path.join(bind, "0953", name), "wb") as f:
            f.write(data)
    os.makedirs(os.path.join(bind, "1061"))      # weapon 3's files
    raw = os.path.join(folder, "raw")
    os.makedirs(raw)
    for lang, word in enumerate(("GUN", "ARMA", "ARMA")):
        with open(os.path.join(raw, f"{15 + lang:04d}.bin"), "wb") as f:
            f.write(("first line\n" + "".join(f"_C{word} {t}\n" for t in range(180))).encode("latin-1"))
    return bind, raw


class GameTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.game = tb_weapons.game(*disc(tmp.name))

    def test_the_games_own_values(self):
        g = self.game
        self.assertEqual((len(g["weapons"]), len(g["shots"])), (89, 82))
        w = g["weapons"][15]
        self.assertEqual((w["start_ammo"], w["shot"], w["model_folder"], w["sounds_like"], w["toys"]), (16, 15, 15, 15, [40]))
        self.assertEqual((w["lasting_sound"], w["upgraded"], w["thrown"]), (0, 0, 0))
        self.assertEqual((g["weapons"][8]["lasting_sound"], g["weapons"][38]["upgraded"], g["weapons"][2]["thrown"]), (1, 1, 1))
        self.assertTrue(g["weapons"][3]["folder"])
        self.assertFalse(g["weapons"][4]["folder"])
        self.assertEqual(g["weapons"][13]["vehicles"], [7])           # vehicle 3 is toy 7
        self.assertEqual(g["toys"], {40: {"weapon": 15, "icon": 37, "name_en": "GUN 40", "name_it": "ARMA 40", "name_es": "ARMA 40"}})
        s = g["shots"]
        self.assertEqual((s[9]["damage"], s[9]["class"], s[9]["child_shot"], s[9]["trail_like"]), (9, 2, None, 9))
        self.assertEqual((s[0]["child_shot"], s[0]["child_count"]), (5, 2))
        self.assertEqual(s[15]["weapons"], [15])
        self.assertEqual(g["fields"]["weapons"]["start_ammo"], [0, 9999])

    def test_what_is_the_games_anyway_is_left_out(self):
        same = {"weapons": {"15": {"start_ammo": 16, "shot": 9}, "3": {"thrown": 0}}, "shots": {"9": {"damage": 9}},
                "toys": {"40": {"weapon": 15, "name_en": "X"}}}
        self.assertEqual(tb_weapons.tidy(same, self.game),
                         {"weapons": {"15": {"shot": 9}}, "toys": {"40": {"name_en": "X"}}})
        self.assertTrue(tb_weapons.is_empty({"weapons": {"3": {}}, "shots": {}}))


class SetTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name

    def test_what_the_game_would_refuse(self):
        tb_weapons.check(SET)
        tb_weapons.check({})
        for bad in ([], {"weapons": []}, {"weapons": {"93": {}}}, {"weapons": {"x": {}}}, {"weapons": {"1": {"speed": 1}}},
                    {"weapons": {"1": {"start_ammo": 10000}}}, {"weapons": {"1": {"start_ammo": 1.0}}},
                    {"weapons": {"1": {"thrown": True}}}, {"shots": {"86": {}}}, {"shots": {"1": {"damage": 256}}},
                    {"shots": {"1": {"child_shot": 2}, "2": {"child_shot": 1}}}, {"toys": {"180": {}}},
                    {"toys": {"40": {"icon": 35}}}, {"toys": {"40": {"name_en": ""}}}, {"toys": {"40": {"name_en": "x" * 29}}},
                    {"toys": {"40": {"name_it": "caff\u00e8"}}}, {"toys": {"40": {"model": 1}}}, {"sounds": {}},
                    {"weapons": {"\u0661": {}}}):
            with self.assertRaises(ValueError, msg=bad):
                tb_weapons.check(bad)

    def test_a_file_there_and_back(self):
        data = tb_weapons.pack("Heavy bazookas", "me", SET)
        manifest, numbers = tb_weapons.unpack(data)
        self.assertEqual((manifest, numbers), ({"format": 1, "name": "Heavy bazookas", "author": "me"}, SET))
        with self.assertRaises(ValueError):
            tb_weapons.pack("", "me", SET)
        with self.assertRaises(ValueError):
            tb_weapons.pack("x", "", {"weapons": {"1": {"start_ammo": -1}}})

    def zipped(self, files):
        path = os.path.join(self.dir, "z")
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
            for n, b in files.items():
                z.writestr(n, b)
        with open(path, "rb") as f:
            return f.read()

    def test_files_that_are_not_a_set(self):
        ok = json.dumps({"format": 1, "name": "x"})
        for data in (b"not a zip", self.zipped({"manifest.json": ok}), self.zipped({"manifest.json": "[1]", "weapons.json": "{}"}),
                     self.zipped({"manifest.json": json.dumps({"format": 2}), "weapons.json": "{}"}),
                     self.zipped({"manifest.json": ok, "weapons.json": "{"}),
                     self.zipped({"manifest.json": ok, "weapons.json": json.dumps({"weapons": {"99": {}}})}),
                     self.zipped({"manifest.json": ok, "weapons.json": " " * (300 << 10)}),     # small, unpacks to a lot
                     b"x" * ((1 << 20) + 1)):
            with self.assertRaises(ValueError):
                tb_weapons.unpack(data)

    def test_the_folder_of_sets(self):
        folder = os.path.join(self.dir, "weapons")
        self.assertEqual(tb_weapons.list_sets(folder), [])
        first = tb_weapons.write_set(folder, "Heavy Bazookas!", "me", SET)
        self.assertEqual(first, "heavy-bazookas.tbweapons")
        self.assertEqual(tb_weapons.write_set(folder, "Heavy Bazookas!", "", {}), "heavy-bazookas-2.tbweapons")   # another one
        self.assertEqual(tb_weapons.write_set(folder, "Renamed", "me", SET, first), first)                       # the same one
        with open(os.path.join(folder, "junk.tbweapons"), "wb") as f:
            f.write(b"junk")
        self.assertEqual([(s["file"], s["name"], s["weapons"], s["toys"]) for s in tb_weapons.list_sets(folder)],
                         [("heavy-bazookas-2.tbweapons", "Heavy Bazookas!", 0, 0), (first, "Renamed", 1, 1)])
        self.assertEqual(tb_weapons.read_set(folder, first)["numbers"], SET)
        tb_weapons.delete_set(folder, first)
        self.assertFalse(os.path.exists(os.path.join(folder, first)))
        for name in ("../x.tbweapons", "a/b.tbweapons", "x.zip", "", ".tbweapons", "A.tbweapons"):
            for use in (tb_weapons.read_set, tb_weapons.delete_set):
                with self.assertRaises(ValueError):
                    use(folder, name)
            with self.assertRaises(ValueError):
                tb_weapons.write_set(folder, "x", "", SET, name) if name else tb_weapons._path(folder, name)

    def test_a_levels_own_set(self):
        self.assertEqual(tb_weapons.level_set(self.dir), {})
        self.assertEqual(tb_weapons.save_level_set(self.dir, SET), SET)
        self.assertEqual(tb_weapons.level_set(self.dir), SET)
        with open(os.path.join(self.dir, "weapons.json"), "w") as f:
            f.write('{"weapons": {"99": {}}}')
        self.assertEqual(tb_weapons.level_set(self.dir), {})          # one the game would refuse
        tb_weapons.save_level_set(self.dir, {"weapons": {}})
        self.assertFalse(os.path.exists(os.path.join(self.dir, "weapons.json")))
        with self.assertRaises(ValueError):
            tb_weapons.save_level_set(self.dir, {"weapons": {"1": {"start_ammo": -1}}})

    def test_it_travels_in_the_levels_package(self):
        mods = os.path.join(self.dir, "mods")
        path = os.path.join(self.dir, "x.tbmap")
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("manifest.json", json.dumps({"format": 2, "id": "a.b", "base": 3}))
            for n in LEVEL:
                z.writestr("level/" + n, b"x")
            z.writestr("weapons.json", json.dumps(SET))
        with mock.patch.multiple(tb_tbmap, MODS=mods, CACHE=self.dir), mock.patch.object(tb_tbmap.tb_padart, "settle_folder"):
            tb_tbmap.import_(path)
        self.assertEqual(tb_weapons.level_set(os.path.join(mods, "0515")), SET)


if __name__ == "__main__":
    unittest.main()
