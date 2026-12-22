"""A pad and its painted picture stay together: python3 -m unittest discover -s tools/tests (no disc needed: the level
here is made up, in the game's formats)."""
import json
import os
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_padart as P  # noqa: E402

GRASS = bytes([1] * 7 + [0] * 21)
PADS = [10 * 64 + 10, 10 * 64 + 40, 40 * 64 + 10]   # first tiles of the pads' squares


def look(k, colour):
    return bytes([100 + k] * 7 + [colour] + [0] * 20)


def make_pld(tiles):
    recs = b"".join(struct.pack("<2h2H", t % 64 * 512 - 16128, t // 64 * 512 - 16128, 512, 512) for t in tiles)
    return b"PLD0" + bytes(4) + struct.pack("<17I", *[68] * 17) + struct.pack("<I", len(tiles)) + recs


def make_pnd(painted, water=()):
    """grass, the pads in painted with their picture and 2 frames per tile, and animated water tiles"""
    tiles = [GRASS] * 4096
    frames, rows = b"", []
    for i, t in enumerate(painted):
        for k, q in enumerate(P.QUAD):
            tiles[t + q] = look(k, i)
            rows.append(struct.pack("<HHIHHI", t + q, 1, 4, 2, 0, len(frames) // 12))
            frames += bytes([i, k, 0] * 4) + bytes([i, k, 1] * 4)
    for t in water:
        rows.append(struct.pack("<HHIHHI", t, 2, 4, 1, 0, 0))
    head = b"PSM0" + struct.pack("<4H", 0, 0, 0, 0) + struct.pack("<H", 0) + bytes(65 * 65 * 2)
    grid = b"".join(tiles).ljust(P.ANIM, b"\0")
    return bytearray(head + grid + struct.pack("<h", len(frames) // 12) + frames
                     + struct.pack("<H", len(rows)) + b"".join(rows))


class PadArtTest(unittest.TestCase):
    def setUp(self):
        self.game = make_pnd(PADS)
        self.art = P.PadArt(self.game, make_pld(PADS))

    def paint(self, d, t, rec):
        o = P.tiles_offset(d) + t * P.REC
        d[o:o + P.REC] = rec

    def tile(self, d, t):
        o = P.tiles_offset(d) + t * P.REC
        return bytes(d[o:o + P.REC])

    def assertWhole(self, d, pads):
        """each pad has its picture, animated with frames of its own, and no other tile looks like one"""
        off = P.tiles_offset(d)
        ent, starts = P._entries(d, off), []
        for t in pads:
            self.assertTrue(self.art.painted(d, t, off), f"no picture at {t}")
            for q in P.QUAD:
                self.assertEqual(ent[t + q][2], 1)
                starts.append(struct.unpack_from("<I", ent[t + q], 12)[0])
        self.assertEqual(len(starts), len(set(starts)), "pads share frames: they would share a colour")
        self.assertLessEqual(max(starts) + 2, struct.unpack_from("<h", d, off + P.ANIM)[0])
        self.assertEqual(sum(self.tile(d, t) != GRASS for t in range(4096)), 4 * len(pads))

    def test_pad_tiles(self):
        self.assertEqual(P.pad_tiles(make_pld(PADS)), PADS)

    def test_good_level_is_left_alone(self):
        d = bytearray(self.game)
        self.assertFalse(P.settle(d, PADS, self.art))
        self.assertEqual(d, self.game)

    def test_pads_without_picture_get_the_games(self):
        """what --new-empty did up to 0.1.6: every pad's picture and animation wiped"""
        d = bytearray(self.game)
        for t in PADS:
            for q in P.QUAD:
                self.paint(d, t + q, GRASS)
        P._drop_entries(d, P.tiles_offset(d), {t + q for t in PADS for q in P.QUAD})
        self.assertTrue(P.settle(d, PADS, self.art))
        self.assertEqual(d, self.game)
        self.assertFalse(P.settle(d, PADS, self.art))

    def test_new_pad_and_water_under_it(self):
        new = 50 * 64 + 50
        d = make_pnd(PADS, water=[new + 1])
        P.settle(d, PADS + [new], self.art)
        self.assertWhole(d, PADS + [new])

    def test_lost_animation(self):
        d = bytearray(self.game)
        P._drop_entries(d, P.tiles_offset(d), {PADS[1] + 64})
        P.settle(d, PADS, self.art)
        self.assertWhole(d, PADS)

    def test_picture_without_pad_goes(self):
        d = bytearray(self.game)
        P.settle(d, PADS[:2], self.art)          # the third pad's record was taken away
        for k, q in enumerate(P.QUAD):           # and a pad's square pasted elsewhere
            self.paint(d, 30 * 64 + 30 + q, look(k, 0))
        P.settle(d, PADS[:2], self.art)
        self.assertWhole(d, PADS[:2])

    def test_rest_of_a_square_painted_over_goes_when_the_pad_moves(self):
        d = bytearray(self.game)
        self.paint(d, PADS[0], GRASS)
        now = [20 * 64 + 20] + PADS[1:]
        P.settle(d, now, self.art, was=PADS)
        self.assertWhole(d, now)

    def test_level_that_paints_no_pads_is_left_alone(self):
        bare = make_pnd([])
        art = P.PadArt(bare, make_pld(PADS[:1]))
        d = bytearray(bare)
        self.assertFalse(P.settle(d, PADS, art))
        self.assertEqual(d, bare)

    def test_bare_pad_stays_bare_in_its_own_level_only(self):
        """a story level can leave a computer team's pad unpainted: kept there, painted in a custom map made from it"""
        with tempfile.TemporaryDirectory() as tmp:
            def level(name, manifest=None):
                f = os.path.join(tmp, name)
                os.mkdir(f)
                files = {"X.PND": make_pnd(PADS[:2]), "X.PLD": make_pld(PADS)}
                if manifest:
                    files["tbmap.json"] = json.dumps(manifest).encode()
                for n, b in files.items():
                    with open(os.path.join(f, n), "wb") as out:
                        out.write(b)
                return f
            level("0516")
            self.assertFalse(P.settle_folder(tmp, level("own"), "0516"))
            custom = level("custom", {"base": 6, "made_from": 4})
            self.assertTrue(P.settle_folder(tmp, custom, "0518"))
            with open(os.path.join(custom, "X.PND"), "rb") as f:
                self.assertWhole(bytearray(f.read()), PADS)


if __name__ == "__main__":
    unittest.main()
