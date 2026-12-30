"""The Weapon workshop: weapons of one's own into a set and out of it, with tables made up here (no disc needed)"""
import base64
import json
import os
import struct
import sys
import tempfile
import unittest
import zlib

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_hold  # noqa: E402
import tb_weapons  # noqa: E402
import tb_workshop  # noqa: E402

CUBE = "\n".join([*(f"v {x} {y} {z}" for x in (0, 3) for y in (0, 1) for z in (0, 1)), "usemtl a",
                  "f 1 2 4 3", "f 5 7 8 6", "f 1 5 6 2", "f 3 4 8 7", "f 1 3 7 5", "f 2 6 8 4"]).encode()


def game():
    """89 weapons: n has n + 1 rounds and folder n % 62, and fires shot n (0 and 1 the same one); toy 30 + n gives it, up to 50"""
    weapons = [dict(tb_weapons._weapon(n, [n % 62, n + 1, *[0] * 23]), shot=1 if n == 0 else min(n, 81), shots_per_trigger=1, toys=[30 + n] if n < 50 else [],
                    vehicles=[], own_code=n in tb_weapons.OWN_CODE, folder=n != 7) for n in range(89)]
    shots = [dict(tb_weapons._shot(n, [-1, *[0] * 7, n, *[0] * 16, 0xFFFF, 0], 2), weapons=[]) for n in range(82)]
    for n, w in enumerate(weapons):
        shots[w["shot"]]["weapons"].append(n)
    return {"weapons": weapons, "shots": shots, "toys": {30 + n: {"weapon": n, "icon": 36 + n % 27, "name_en": f"GUN {n}", "name_it": "", "name_es": ""} for n in range(50)}}


def mine(**more):
    return {"format": 1, "id": "", "name": "Doom Cannon", "base": 3, "place": 35, "icon": None, "weapon": {}, "shot": {}, "looks": {}, **more}


class IntoTest(unittest.TestCase):
    def setUp(self):
        self.game = game()

    def test_a_copy_in_another_ones_place(self):
        s = tb_workshop.into({}, mine(), self.game)
        self.assertEqual(s["weapons"], {"5": {"start_ammo": 4, "shot": 3, "sounds_like": 3, "model_folder": 3, "thrown": 0}})
        self.assertEqual(s["toys"], {"35": {"name_en": "Doom Cannon", "name_it": "Doom Cannon", "name_es": "Doom Cannon", "icon": 39}})
        self.assertNotIn("shots", s)                      # its shot is as it was: the one it started from fires it too

    def test_a_shot_of_its_own_when_changed(self):
        s = tb_workshop.into({}, mine(shot={"damage": 90}), self.game)
        self.assertEqual((s["weapons"]["5"]["shot"], s["shots"]["82"]), (82, {"like": 3, "damage": 90}))
        self.assertNotIn("3", s["shots"])                 # the game's weapon keeps its own

    def test_a_shared_shot_stays_as_it_is(self):      # weapons 0 and 1 fire shot 1
        s = tb_workshop.into({}, mine(base=0, place=30, shot={"damage": 90}), self.game)
        self.assertEqual((s["weapons"]["0"]["shot"], s["shots"]), (82, {"82": {"like": 1, "damage": 90}}))
        self.assertEqual(tb_workshop.out_of(s, 30, self.game), {})

    def test_no_room_says_so(self):
        with self.assertRaisesRegex(ValueError, "No room"):
            tb_workshop.set_of([mine(name=f"W{k}", place=t, shot={"damage": 90}) for k, t in enumerate((35, 37, 38, 39, 40))], self.game)

    def test_in_its_own_place_it_changes_itself(self):
        s = tb_workshop.into({}, mine(place=33, weapon={"start_ammo": 9}, shot={"damage": 7}), self.game)
        self.assertEqual((s["weapons"], s["shots"]), ({"3": {"start_ammo": 9}}, {"3": {"damage": 7}}))

    def test_look_of_the_model_it_has(self):
        looks = {"3": {"colors": {"DE2A1E": "0000FF", "111111": "111111"}}, "9": {"colors": {"222222": "333333"}}}
        self.assertEqual(tb_workshop.into({}, mine(looks=looks), self.game)["weapons"]["5"]["hd_colors"], {"DE2A1E": "0000FF"})
        self.assertEqual(tb_workshop.into({}, mine(looks=looks, weapon={"model_folder": 9}), self.game)["weapons"]["5"]["hd_colors"], {"222222": "333333"})

    def test_two_of_them(self):
        a, b = mine(), mine(name="Other", place=38)
        s = tb_workshop.set_of([a, b], self.game)
        self.assertEqual(sorted(s["toys"]), ["35", "38"])
        self.assertEqual(tb_workshop.out_of(s, 38, self.game), tb_workshop.into({}, a, self.game))
        with self.assertRaisesRegex(ValueError, "same place"):
            tb_workshop.set_of([a, mine(name="Other")], self.game)
        self.assertEqual(tb_workshop.into(s, mine(name="New"), self.game)["toys"]["35"]["name_en"], "New")      # in the place of the first

    def test_places(self):
        can = tb_workshop.places(self.game)
        self.assertNotIn(37, can["places"])               # no files: nothing to hold
        self.assertNotIn(41, can["places"])               # weapon 11: code of its own

    def test_a_new_one_replaces_nothing(self):
        new = mine(place=None, weapon={"start_ammo": 9}, shot={"damage": 7})
        s = tb_workshop.into({}, new, self.game)
        self.assertEqual((list(s["weapons"]), list(s["shots"]), list(s["toys"])), (["89"], ["82"], ["180"]))
        w, shot, toy = s["weapons"]["89"], s["shots"]["82"], s["toys"]["180"]
        self.assertEqual((w, shot), ({"like": 3, "start_ammo": 9, "shot": 82}, {"like": 3, "damage": 7}))
        self.assertEqual((toy["weapon"], toy["icon"]), (89, 39))
        self.assertEqual(tb_workshop.into({}, mine(place=None), self.game)["weapons"], {"89": {"like": 3, "shot": 3}})      # the game's own shot, as it is
        self.assertEqual(tb_workshop.into({}, mine(place=None, weapon={"model_folder": 7}), self.game)["shots"]["82"], {"like": 3})
        self.assertEqual(tb_workshop.out_of(s, 180, self.game), {})

    def test_room_for_four(self):
        s = tb_workshop.set_of([mine(name=f"W{k}", place=None) for k in range(4)], self.game)
        self.assertEqual(tb_workshop.new_of(s), [180, 181, 182, 183])
        with self.assertRaisesRegex(ValueError, "room for 4"):
            tb_workshop.into(s, mine(place=None), self.game)
        less = tb_workshop.out_of(s, 181, self.game)
        self.assertEqual(tb_workshop.new_of(tb_workshop.into(less, mine(place=None), self.game), "Doom Cannon"), [181])
        again = tb_workshop.into(s, mine(name="Again", place=None), self.game, 182)      # saved once more: its number stays
        self.assertEqual((again["toys"]["182"]["name_en"], len(again["toys"])), ("Again", 4))
        self.assertEqual(len(tb_workshop.into(s, mine(), self.game)["toys"]), 5)         # in a place of the game's: no room taken

    def test_what_it_fires(self):
        looks = {"s12": {"models": {"0563BC16": base64.b64encode(struct.pack("<I", 0x0563BC16) + bytes(20)).decode()}}, "s3": {"models": {"x": ""}}}
        self.game["shots"][9]["flies"] = 12
        s = tb_workshop.into({}, mine(place=None, fires=9, looks=looks), self.game)
        self.assertEqual(s["shots"]["82"], {"like": 9})
        self.assertEqual(list(s["weapons"]["89"]["hd_models"]), ["0563BC16"])      # the look of what it fires, and only of that
        self.assertEqual(tb_workshop.into({}, mine(fires=9), self.game)["shots"]["82"]["like"], 9)

    def test_a_picture_of_its_own(self):
        def png(kind, n):
            part = lambda k, d: struct.pack(">I", len(d)) + k + d + struct.pack(">I", zlib.crc32(k + d))
            return base64.b64encode(b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", 64, 64, 8, kind, 0, 0, 0)) + part(b"IDAT", zlib.compress((b"\0" + b"\x20" * 64 * n) * 64)) + part(b"IEND", b"")).decode()
        good = png(6, 4)
        self.assertEqual(tb_workshop.icon(good), good)
        s = tb_workshop.into({}, mine(place=None, icon_png=png(2, 3), icon_made=True), self.game)      # without alpha, as some browsers write it
        self.assertTrue(tb_weapons.icon_ok(s["toys"]["180"]["icon_png"]))
        with self.assertRaises(ValueError):
            tb_workshop.into({}, mine(icon_png="AAAA"), self.game)


class InMapTest(unittest.TestCase):
    def setUp(self):
        self.game = game()
        self.mine = [mine(id="a", name="New A", place=None, shot={"damage": 90}), mine(id="b", name="New B", place=None, shot={"damage": 80}), mine(id="c", name="Old C", place=35)]

    def change(self, numbers, id_, without=None):
        return tb_workshop.change_map(numbers, self.mine, self.game, id_, without)

    def rows(self, numbers):
        return {r["name"]: (r["id"], r["toy"], r["changed"]) for r in tb_workshop.in_map(numbers, self.mine, self.game)}

    def test_none_and_all(self):
        self.assertEqual(self.rows({}), {"New A": ("a", None, False), "New B": ("b", None, False), "Old C": ("c", None, False)})
        numbers = {}
        for id_, toy in (("a", 180), ("b", 181), ("c", 35)):
            r = self.change(numbers, id_)
            self.assertEqual(r["toy"], toy)
            numbers = r["numbers"]
        self.assertEqual(self.rows(numbers), {"New A": ("a", 180, False), "New B": ("b", 181, False), "Old C": ("c", 35, False)})
        self.assertEqual(self.rows(json.loads(json.dumps(numbers))), self.rows(numbers))      # as the page sends it back

    def test_changed_since_and_brought_up_to_date(self):
        numbers = self.change(self.change({}, "a")["numbers"], "b")["numbers"]
        self.mine[1]["shot"] = {"damage": 10}
        self.assertEqual(self.rows(numbers)["New B"], ("b", 181, True))
        r = self.change(numbers, "b", 181)
        self.assertEqual((r["toy"], self.rows(r["numbers"])["New B"]), (181, ("b", 181, False)))      # its number stays: crates build it by that
        self.mine[2]["weapon"] = {"start_ammo": 99}
        numbers = self.change({}, "c")["numbers"]
        self.mine[2]["weapon"] = {"start_ammo": 50}
        self.assertTrue(self.rows(numbers)["Old C"][2])
        self.assertFalse(self.rows(self.change(numbers, "c", 35)["numbers"])["Old C"][2])

    def test_another_shot_number_is_no_change(self):
        numbers = self.change(self.change(self.change({}, "a")["numbers"], "b")["numbers"], None, 180)
        self.assertEqual(numbers["instead"], 33)            # the toy of weapon 3, that it was made from
        self.assertEqual(self.rows(numbers["numbers"]), {"New B": ("b", 181, False), "New A": ("a", None, False), "Old C": ("c", None, False)})

    def test_one_that_is_not_the_players(self):
        numbers = self.change({}, "a")["numbers"]
        self.mine = []
        self.assertEqual(self.rows(numbers), {"New A": (None, 180, False)})
        self.assertEqual(self.change(numbers, None, 180)["numbers"], {})
        with self.assertRaises(ValueError):
            self.change({}, "a")


class FilesTest(unittest.TestCase):
    def test_saved_and_read_back(self):
        g = game()
        with tempfile.TemporaryDirectory() as sets:
            a = tb_workshop.save(sets, mine(), g)
            b = tb_workshop.save(sets, mine(place=None), g)
            self.assertEqual((a["id"], b["id"]), ("doom-cannon", "doom-cannon-2"))
            tb_workshop.save(sets, dict(a, name="Renamed"), g)
            with open(os.path.join(sets, "mine", "broken.json"), "w") as f:
                f.write("{")
            self.assertEqual({w["id"]: w["name"] for w in tb_workshop.all_of(sets, g)}, {"doom-cannon": "Renamed", "doom-cannon-2": "Doom Cannon"})
            own = tb_weapons.read_set(sets, "doom-cannon-2.tbweapons")      # what the launcher lists
            self.assertEqual((own["name"], list(own["numbers"]["toys"])), ("Doom Cannon", ["180"]))
            tb_workshop.delete(sets, "doom-cannon")
            self.assertEqual([s["file"] for s in tb_weapons.list_sets(sets)], ["doom-cannon-2.tbweapons"])
            self.assertEqual(len(tb_workshop.all_of(sets, g)), 1)
            for bad in (mine(name="Però"), mine(name=""), mine(base=11), mine(place=37), mine(weapon={"nothing": 1}), mine(weapon={"shot": 4}), mine(weapon={"start_ammo": -1}),
                        mine(id="../x"), dict(mine(), more=1), mine(looks={"3": {"colors": {"red": "000000"}}}), mine(looks={"3": {"models": {"0563BC16": "AAAA"}}}), mine(looks=[1]), mine(weapon=[1])):
                with self.assertRaises(ValueError, msg=str(bad)[:90]):
                    tb_workshop.save(sets, bad, g)
            with self.assertRaises(ValueError):
                tb_workshop.delete(sets, "../sets")


class TryTest(unittest.TestCase):
    GAME = "import json, os, sys, time; json.dump([sys.argv[1:], os.environ['TB_WEAPONS'], open(os.environ['TB_INI']).read()], open('ran.json', 'w')); time.sleep(20)"

    def run_of(self, d, code, hd):
        with open(os.path.join(d, "game.ini"), "w") as f:
            f.write(f"volume = 3\nhd_graphics = {hd}\nrenderer = software\n")
        return {"args": [sys.executable, "-c", code, "my disc.cue"], "ini": os.path.join(d, "game.ini"), "cwd": d}

    def test_a_battle_with_it_in_hand(self):
        with tempfile.TemporaryDirectory() as d:
            run = self.run_of(d, self.GAME, "false")
            self.assertTrue(tb_workshop.hd_off(run))
            tb_workshop.try_it(run, os.path.join(d, "try"), mine(id="x"), game())
            first = tb_workshop._trying
            tb_workshop.try_it(run, os.path.join(d, "try"), mine(id="x"), game())      # the one before is closed
            self.assertIsNotNone(first.poll())
            tb_workshop._trying.kill()
            tb_workshop._trying.wait()
            with open(os.path.join(d, "ran.json")) as f:
                args, path, ini = json.load(f)
            self.assertEqual(args[:2], ["my disc.cue", "--battle-now"])
            self.assertIn("give=89", args)                    # a new weapon, which the crate of weapon 1 builds here
            with open(path, "rb") as f:
                numbers = tb_weapons.unpack(f.read())[1]
            self.assertEqual((numbers["weapons"], list(numbers["toys"])), ({"89": {"like": 3, "shot": 3}}, ["31"]))
            self.assertEqual((numbers["toys"]["31"]["weapon"], numbers["toys"]["31"]["name_en"]), (89, "Doom Cannon"))
            self.assertEqual(ini.split("\n"), ["volume = 3", "hd_graphics = true", "renderer = hardware", "skip_intro = true", ""])
            with open(run["ini"]) as f:
                self.assertIn("hd_graphics = false", f.read())      # the player's own settings stay

    def test_a_game_that_does_not_start_says_so(self):
        with tempfile.TemporaryDirectory() as d:
            run = self.run_of(d, "raise SystemExit(1)", "true")
            self.assertFalse(tb_workshop.hd_off(run))
            with self.assertRaisesRegex(ValueError, "closed at once"):
                tb_workshop.try_it(run, os.path.join(d, "try"), mine(id="x"), game())


class ModelTest(unittest.TestCase):
    def test_a_model_becomes_a_drawing_the_set_takes(self):
        r = tb_workshop.model({"mesh": "0563BC16", "obj": base64.b64encode(CUBE).decode(), "mtl": base64.b64encode(b"newmtl a\nKd 1 0 0\n").decode()})
        self.assertEqual(struct.unpack_from("<I", base64.b64decode(r["model"]))[0], 0x0563BC16)
        self.assertEqual(sorted(a for a, _ in r["axes"]), [0, 1, 2])
        self.assertEqual(r["axes"][r["long"]][0], 0)      # its long side along the weapon's
        s = tb_workshop.into({}, mine(looks={"3": {"models": {"0563BC16": r["model"]}}}), game())
        self.assertIn("0563BC16", s["weapons"]["5"]["hd_models"])

    def test_what_it_refuses(self):
        for body in ({"mesh": "00000000", "obj": base64.b64encode(CUBE).decode()}, {"mesh": "0563BC16", "obj": ""}, {"mesh": "0563BC16", "obj": base64.b64encode(b"f 1 2 3").decode()}):
            with self.assertRaises(ValueError):
                tb_workshop.model(body)


class HoldTest(unittest.TestCase):
    def test_firing_ends_where_it_began(self):
        at = lambda y: {"bone_back": [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, y, 0]}
        self.assertEqual(len(tb_hold.firing([at(0), at(0), at(.2), at(.1), at(0), at(.5)])), 4)
        self.assertEqual(tb_hold.firing([]), [])

    def test_place(self):
        self.assertEqual(tb_hold.place(0, 0), [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])


if __name__ == "__main__":
    unittest.main()
