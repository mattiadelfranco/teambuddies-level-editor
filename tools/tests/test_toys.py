"""The crate recipes' toys, with files made up here (no disc needed): python3 -m unittest discover -s tools/tests"""
import base64
import os
import struct
import sys
import tempfile
import unittest
import zlib
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_tbmap  # noqa: E402
import tb_toys  # noqa: E402

# (class, index, icon number): a tank, a turret, a boss, two weapons (the second has no files), a buddy, its super one,
# a mission's buddy, two power-ups (the second has no icon)
TOYS = [(1, 0, 1), (1, 30, -1), (1, 80, -1), (2, 0, 5), (2, 1, 62), (3, 0, 9), (3, 36, 9), (3, 44, -1), (0, 0, 76), (0, 1, 7)]
PAIRS = [[38, 112], [39, 113], [28, 104], [40, 114], [30, 106], [2, 3]]


def tim(rows, colours, wide=False):
    """a TIM of 4 (wide: 8) bits a point"""
    if wide:
        px = b"".join(bytes(r) for r in rows)
        words = len(rows[0]) // 2
    else:
        px = b"".join(bytes(a | b << 4 for a, b in zip(r[::2], r[1::2])) for r in rows)
        words = len(rows[0]) // 4
    clut = struct.pack(f"<{len(colours)}H", *colours)
    return (struct.pack("<2I", 0x10, 9 if wide else 8) + struct.pack("<I4H", 12 + len(clut), 0, 0, len(colours), 1) + clut
            + struct.pack("<I4H", 12 + len(px), 0, 0, words, len(rows)) + px)


def png_points(png):
    """(width, height, [RGBA]) of a PNG as tb_toys writes them (no filters)"""
    w, h = struct.unpack_from(">2I", png, 16)
    at, data = 8, b""
    while at < len(png):
        n, name = struct.unpack_from(">I4s", png, at)
        if name == b"IDAT":
            data += png[at + 8:at + 8 + n]
        at += 12 + n
    raw = zlib.decompress(data)
    return w, h, [tuple(raw[y * (w * 4 + 1) + 1 + x * 4:][:4]) for y in range(h) for x in range(w)]


class ToysTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.bind = tmp.name
        self.icon = tim([[0, 1, 2, 1]], [0, 0x001F, 0x7C00] + [0] * 13)
        self.write("0953/TOYS.BIN", struct.pack("<I", len(TOYS)) + b"".join(struct.pack("<3i", *t) for t in TOYS))
        self.write("0953/WEAPONS.BIN", struct.pack("<I", 2) + b"".join(struct.pack("<I", n).ljust(100, b"\0") for n in (3, 7)))
        for entry in ("1120", "1150", "1200", "1004", "1040"):
            self.write(entry + "/A.LOD", b"")
        self.write("1061/GUN.ICO", self.icon)
        self.write("0000/PU_HEART.TIM", self.icon)
        for n, name in ((10, "ICE"), (2, "PARK_AREA")):
            self.write(f"0953/{n}_BT_{name}.BIN", struct.pack("<I12H", 6, *[n] * 12))

    def write(self, name, data):
        p = os.path.join(self.bind, name)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(data)

    def test_catalog(self):
        c = tb_toys.catalog(self.bind)
        self.assertEqual([t["group"] for t in c],
                         ["vehicle", "turret", "", "weapon", "", "buddy", "buddy", "", "powerup", "powerup"])
        self.assertEqual([t["model"] for t in c], [1120, 1150, 1200, None, None, 1004, 1004, None, None, None])
        self.assertEqual([i for i, t in enumerate(c) if t["super"]], [6])
        self.assertEqual([i for i, t in enumerate(c) if t["vehicle"]], [0, 1, 2])

    def test_icons(self):
        icons = tb_toys.icons(self.bind)
        self.assertEqual(sorted(icons), [3, 8])
        png = base64.b64decode(icons[3].split(",")[1])
        self.assertEqual(png_points(png), (4, 1, [(0, 0, 0, 0), (255, 0, 0, 255), (0, 0, 255, 255), (255, 0, 0, 255)]))

    def test_a_damaged_icon_is_left_out(self):
        self.write("1061/GUN.ICO", self.icon[:-1])
        self.assertEqual(sorted(tb_toys.icons(self.bind)), [8])

    def test_a_tim_of_256_colours(self):
        png = tb_toys.tim_png(tim([[1, 0]], [0, 0x7FFF] + [0] * 254, wide=True))
        self.assertEqual(png_points(png), (2, 1, [(255, 255, 255, 255), (0, 0, 0, 0)]))

    def test_battle_sets_in_the_games_order(self):
        self.assertEqual([s["name"] for s in tb_toys.battle_sets(self.bind)], ["PARK AREA", "ICE"])
        self.assertEqual(tb_toys.battle_sets(self.bind)[0]["pairs"], [[2, 2]] * 6)

    def test_bigger_piles(self):
        toys = [{"group": g} for g in ["weapon"] * 6 + ["buddy"] * 8 + ["vehicle"] * 4]
        one = {"pairs": [[0, 1], [2, 3], [6, 7], [14, 15], [8, 9], [0, 1]]}
        two = {"pairs": [[4, 5], [2, 3], [10, 11], [16, 17], [12, 13], [14, 15]]}
        first, second = tb_toys.bigger_piles([one, two], toys)
        self.assertEqual([toys[p[0]]["group"] for p in first], ["weapon", "buddy", "weapon", "buddy", "buddy", "vehicle", "buddy"])
        self.assertEqual((first[0], first[1], first[3], first[5]), ([4, 5], [12, 13], [10, 11], [16, 17]))
        self.assertEqual(second[0], [0, 1])

    def test_valid_pairs(self):
        self.assertTrue(tb_toys.valid_pairs(PAIRS))
        self.assertTrue(tb_toys.valid_pairs([[1, 183]] * 6))      # a weapon of the map's own
        for bad in (None, [], PAIRS[:5], [[1, 184]] * 6, [[1]] * 6, [[1, "2"]] * 6, [[True, 2]] * 6, "abcdef"):
            self.assertFalse(tb_toys.valid_pairs(bad), bad)


class OwnCratesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        level = os.path.join(tmp.name, "0512")
        os.makedirs(level)
        open(os.path.join(level, "A.PND"), "wb").close()
        p = mock.patch.multiple(tb_tbmap, MODS=tmp.name, level_entry=lambda e: e)
        p.start()
        self.addCleanup(p.stop)

    def test_kept_with_the_level(self):
        self.assertIsNone(tb_tbmap.own_crates("0512"))
        page = [[0, 512, 3], [512, 0, 151], [0, 0, 100]]   # a crate recipe's, and two toys of the map's own: 51 and 0
        pld, own = tb_tbmap.split_hidden(page)
        self.assertEqual((pld, own), ([[0, 512, 3], [512, 0, 2], [0, 0, 2]], [-1, 51, 0]))
        self.assertIsNone(tb_tbmap.split_hidden(page[:1])[1])
        tb_tbmap.settings("0512", {"hidden": own})
        self.assertEqual(tb_tbmap.own_hidden("0512", pld), page)
        tb_tbmap.settings("0512", {"hidden": None})
        self.assertEqual(tb_tbmap.own_hidden("0512", pld), pld)
        tb_tbmap.set_crates("0512", PAIRS)
        self.assertEqual(tb_tbmap.own_crates("0512"), PAIRS)
        tb_tbmap.settings("0512", {"battles": [], "music": 3})   # the Export dialog, which doesn't have them
        self.assertEqual(tb_tbmap.saved_manifest("0512"), {"crates": PAIRS, "music": 3})
        tb_tbmap.set_crates("0512", None)
        self.assertEqual(tb_tbmap.saved_manifest("0512"), {"music": 3})

    def test_the_size_of_the_pads(self):
        more = [[p[1], p[0]] for p in PAIRS]
        self.assertEqual(tb_tbmap.pad_size("0512"), 2)
        tb_tbmap.set_crates("0512", PAIRS + more, 3)
        self.assertEqual((tb_tbmap.pad_size("0512"), tb_tbmap.own_crates("0512")), (3, PAIRS + more))
        self.assertEqual(tb_tbmap.saved_manifest("0512"), {"crates": PAIRS + more, "pad_size": 3})
        tb_tbmap.set_crates("0512", None, 2, more)           # back to the game's pads: the larger piles' are kept
        self.assertEqual((tb_tbmap.pad_size("0512"), tb_tbmap.own_crates("0512"), tb_tbmap.big_crates("0512")), (2, None, more))
        for pairs, size, kept in ((PAIRS, 3, None), (None, 3, None), (PAIRS + more, 2, None), (PAIRS, 4, None), (PAIRS, 2, more[:2])):
            with self.assertRaises(ValueError):
                tb_tbmap.set_crates("0512", pairs, size, kept)

    def test_wrong_ones_are_refused(self):
        with self.assertRaises(ValueError):
            tb_tbmap.set_crates("0512", PAIRS[:3])


if __name__ == "__main__":
    unittest.main()
