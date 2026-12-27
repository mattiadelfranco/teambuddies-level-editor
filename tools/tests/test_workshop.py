"""The Weapon workshop: weapons of one's own into a set and out of it, with tables made up here (no disc needed)"""
import base64
import json
import os
import struct
import sys
import tempfile
import unittest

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
        self.assertEqual(s["weapons"]["5"].get("shot", 5), 5)      # the place's own shot, which nobody else fires
        self.assertEqual(s["shots"]["5"], {"damage": 90, "trail_like": 3, "launch_effect_like": 3, "end_effect_like": 3})
        self.assertNotIn("3", s["shots"])                 # the game's weapon keeps its own

    def test_a_free_shot_when_the_places_own_is_shared(self):
        g = self.game
        g["shots"][35]["weapons"], g["weapons"][35]["shot"] = [], 0      # weapon 0 fires shot 1, and weapon 1 too
        s = tb_workshop.into({}, mine(base=3, place=30, shot={"damage": 90}), g)
        self.assertEqual(s["weapons"]["0"]["shot"], 35)
        self.assertEqual(tb_workshop.out_of(s, 30, g), {})

    def test_no_room_says_so(self):
        with self.assertRaisesRegex(ValueError, "No room"):
            tb_workshop.into({}, mine(place=30, shot={"damage": 90}), self.game)

    def test_in_its_own_place_it_changes_itself(self):
        s = tb_workshop.into({}, mine(place=33, weapon={"start_ammo": 9}, shot={"damage": 7}), self.game)
        self.assertEqual((s["weapons"], s["shots"]), ({"3": {"start_ammo": 9}}, {"3": {"damage": 7}}))

    def test_look_of_the_model_it_has(self):
        looks = {"3": {"colors": {"DE2A1E": "0000FF", "111111": "111111"}}, "9": {"colors": {"222222": "333333"}}}
        self.assertEqual(tb_workshop.into({}, mine(looks=looks), self.game)["weapons"]["5"]["hd_colors"], {"DE2A1E": "0000FF"})
        self.assertEqual(tb_workshop.into({}, mine(looks=looks, weapon={"model_folder": 9}), self.game)["weapons"]["5"]["hd_colors"], {"222222": "333333"})

    def test_two_of_them(self):
        a, b = mine(), mine(name="Other", place=36)
        s = tb_workshop.set_of([a, b], self.game)
        self.assertEqual(sorted(s["toys"]), ["35", "36"])
        self.assertEqual(tb_workshop.out_of(s, 36, self.game), tb_workshop.into({}, a, self.game))
        with self.assertRaisesRegex(ValueError, "same place"):
            tb_workshop.set_of([a, mine(name="Other")], self.game)
        self.assertEqual(tb_workshop.into(s, mine(name="New"), self.game)["toys"]["35"]["name_en"], "New")      # in the place of the first

    def test_places(self):
        can = tb_workshop.places(self.game)
        self.assertNotIn(37, can["places"])               # no files: nothing to hold
        self.assertNotIn(41, can["places"])               # weapon 11: code of its own
        with self.assertRaises(ValueError):
            tb_workshop.into({}, mine(place=None), self.game)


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
            tb_workshop.delete(sets, "doom-cannon")
            self.assertEqual(len(tb_workshop.all_of(sets, g)), 1)
            for bad in (mine(name="Però"), mine(name=""), mine(base=11), mine(place=37), mine(weapon={"nothing": 1}), mine(weapon={"shot": 4}), mine(weapon={"start_ammo": -1}),
                        mine(id="../x"), dict(mine(), more=1), mine(looks={"3": {"colors": {"red": "000000"}}}), mine(looks={"3": {"models": {"0563BC16": "AAAA"}}}), mine(looks=[1]), mine(weapon=[1])):
                with self.assertRaises(ValueError, msg=str(bad)[:90]):
                    tb_workshop.save(sets, bad, g)
            with self.assertRaises(ValueError):
                tb_workshop.delete(sets, "../sets")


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
