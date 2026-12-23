"""A pad and its painted picture stay together: python3 -m unittest discover -s tools/tests (no disc needed: the level
here is made up, in the game's formats)."""
import json
import os
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import editor_server as E  # noqa: E402
import tb_padart as P  # noqa: E402

def make_tim(cells):
    """an atlas of 16 colours: 4 columns by 4 rows of cells, the first ones as given (64 rows of 64 colour numbers)"""
    row = 128
    px = bytearray(row * 256)
    for c, rows in enumerate(cells):
        for y, line in enumerate(rows):
            for x in range(0, 64, 2):
                px[(c // 4 * 64 + y) * row + c % 4 * 32 + x // 2] = line[x] | line[x + 1] << 4
    clut = bytes(32 * 8)
    return (struct.pack("<2I", 0x10, 8) + struct.pack("<I4H", 12 + len(clut), 0, 0, 16, 8) + clut
            + struct.pack("<I4H", 12 + len(px), 0, 0, row // 2, 256) + bytes(px))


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

    def big_level(self):
        """a level whose pads have the game's picture: one cell, turned for the 4 tiles, lit in the second frame"""
        cell = [[2 if x < 32 or y < 32 else 5 for x in range(64)] for y in range(64)]
        lit = [[7 if v == 5 else v for v in row] for row in cell]
        base = bytes(8) + bytes([128, 128, 128, 0]) * 4 + bytes(4)
        turns = ("same", "mirror", "flip", "both")
        d, frames = bytearray(self.game), P.tiles_offset(self.game) + P.ANIM + 2
        for t in range(4096):
            if self.tile(d, t) == GRASS:
                self.paint(d, t, P.turn_tile(base, 2, 0, "same"))
        for i, t in enumerate(PADS):
            for k, q in enumerate(P.QUAD):
                rec = bytearray(P.turn_tile(base, 0, 0, turns[k]))
                rec[7] = i
                self.paint(d, t + q, bytes(rec))
                for n in range(8):
                    o = frames + ((i * 4 + k) * 8 + n) * 12
                    d[o:o + 12] = P.turn_tile(bytes(7) + bytes([i]) + bytes(4), 0 if n < 4 else 1, 0, turns[k])
        ent = P.anim_desc(d, P.tiles_offset(d))
        for n in range(ent[1]):                      # 8 frames a tile
            struct.pack_into("<HHI", d, ent[0] + 2 + n * 16 + 8, 8, 0, n * 8)
        return d, bytearray(make_tim([cell, lit, [[1] * 64] * 64]))

    def test_goals_and_grass(self):
        d = bytearray(self.game)
        P._drop_entries(d, P.tiles_offset(d), set(range(4096)))
        art = P.PadArt(d, make_pld(PADS))                    # one picture without animations on every pad
        self.assertTrue(art.pads and art.goal and not art.grass)
        for t in range(4096):
            self.paint(d, t, self.tile(d, PADS[0]))
        art = P.PadArt(d, make_pld(PADS))                    # the same all over the map
        self.assertTrue(art.pads and art.grass and not art.goal)

    def test_pads_of_3_by_3(self):
        off = P.tiles_offset(self.game)
        # room for 8 frames a tile
        n2 = P.anim_desc(self.game, off)[0]
        self.game[n2:n2] = bytes(12 * (12 * 8 - 12 * 2))
        struct.pack_into("<h", self.game, off + P.ANIM, 96)
        level, tim = self.big_level()
        small, before = make_pld(PADS), bytes(level)
        art = P.PadArt(level, small)
        self.assertEqual(len(art.pads), 3)
        self.assertFalse(P.enlarge(art, tim, level))         # not there yet, and the atlas is left alone
        self.assertTrue(art.room)
        self.assertEqual(art.sized(3).pads, {})
        self.assertTrue(P.enlarge(art, tim, level, True))
        self.assertFalse(P.enlarge(art, tim, level, True))   # they are found again
        big = bytearray(small)
        o = struct.unpack_from("<I", big, 8)[0] + 12
        for i in range(3):
            x, z = struct.unpack_from("<2h", big, o + i * 8)
            struct.pack_into("<2h", big, o + i * 8, x + 128, z + 128)
        self.assertEqual((P.pad_size(small), P.pad_size(big)), (2, 3))
        self.assertEqual(P.pad_tiles(big), PADS)
        self.assertTrue(P.settle_pads(level, big, art))
        self.assertFalse(P.settle_pads(level, big, art))
        three = art.sized(3)
        self.assertTrue(all(three.painted(level, t, off) for t in PADS))
        starts = [struct.unpack_from("<I", r, 12)[0] for r in P._entries(level, off).values()]
        self.assertEqual((len(starts), len(set(starts))), (27, 27))      # frames of their own, 9 tiles for each pad
        crates = [row[16:48] for row in P._pixels(tim, three.for_pad(0)["recs"][4])[16:48]]
        self.assertEqual({v for row in crates for v in row}, {5})        # the middle crate's square is in the middle
        # an atlas with too few free cells: the 2 x 2 picture's own are used, once only pads show it, and come back
        art.tim, full = bytes(tim), bytearray(tim)
        self.assertEqual(P._free_cells(full, before, art), P._free_cells(full, before))
        self.assertEqual(P._free_cells(full, before, art, PADS), P._free_cells(full, before) + [0, 1])
        for o, line in zip(P._cell(full, 0), art.cells[2]):
            full[o:o + 32] = line
        self.assertEqual(len(P.small_for_page(art, full, 3)[1]), 1)
        self.assertTrue(P.restore_small(art, full))
        self.assertEqual(full, tim)
        self.assertIsNone(P.small_for_page(art, full, 3))
        self.assertFalse(P.restore_small(art, full))
        # and back: only the 2 x 2 pictures are left
        self.assertTrue(P.settle_pads(level, small, art))
        self.assertEqual([self.tile(level, t) for t in range(4096)], [bytes(before[off + t * 28:off + t * 28 + 28]) for t in range(4096)])
        self.assertEqual(len(P._entries(level, off)), 12)
        n1 = struct.unpack_from("<h", level, off + P.ANIM)[0]
        for pld in (big, small) * 5:                                     # the frames left behind are used again
            P.settle_pads(level, pld, art)
        self.assertEqual(struct.unpack_from("<h", level, off + P.ANIM)[0], n1)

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

    def test_only_the_4_tiles_go(self):
        """a pad moved, copied or taken away: the ground around it (here a frame) stays, there and at the new place"""
        x, z = PADS[0] % 64, PADS[0] // 64
        around = [b * 64 + a for b in range(z - 1, z + 3) for a in range(x - 1, x + 3)
                  if (b * 64 + a) - PADS[0] not in P.QUAD]
        off_hm = P.tiles_offset(self.game) - 65 * 65 * 2
        old, new = (x + 0.5, z + 0.5), (30.5, 30.5)
        t = 30 * 64 + 30
        for what in ("move", "copy", "delete"):
            d = bytearray(self.game)
            for i in around:
                self.paint(d, i, look(9, i % 5))
            before, off = bytes(d), P.tiles_offset(d)
            if what == "move":
                E._repaint_pads(d, off_hm, off, [(old, new)])
            elif what == "copy":
                d = E._clone_pad(d, off_hm, off, old, new)
            else:
                d = E._erase_pad(d, off, old)
            changed = {i for i in range(4096) if self.tile(d, i) != self.tile(before, i)}
            here, there = {PADS[0] + q for q in P.QUAD}, {t + q for q in P.QUAD}
            self.assertEqual(changed, {"move": here | there, "copy": there, "delete": here}[what], what)
            if what != "copy":
                self.assertEqual({self.tile(d, i) for i in here}, {GRASS})
            if what != "delete":
                self.assertTrue(self.art.painted(d, t, off))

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

    def test_level_without_pad_tiles_borrows_them(self):
        """Ewe Fiend, Bossa Nova: no pad picture in the atlas, a pad between tiles; a custom map made from one gets both"""
        def tim(cells):   # 4 x 4 cells, one CLUT; cells: number -> its byte
            rows = b"".join(bytes([cells.get(r // 64 * 4 + c, 0)]) * 32 for r in range(256) for c in range(4))
            return (struct.pack("<II", 0x10, 8) + struct.pack("<I4H", 12 + 32, 0, 0, 16, 1) + bytes([cells[0]] * 32)
                    + struct.pack("<I4H", 12 + len(rows), 0, 0, 64, 256) + rows)

        def frame(cell, k):   # as the game's: every quadrant the same cell, turned
            return struct.pack("<HB", cell % 4 * 64 + 63 * (k & 1), cell // 4 * 64 + 63 * (k >> 1)) + bytes([k] * 4 + [0] * 5)

        lender = make_pnd([])
        rows, frames = [], b""
        off = P.tiles_offset(lender)
        for k, q in enumerate(P.QUAD):
            o = off + (PADS[0] + q) * P.REC
            lender[o:o + P.REC] = frame(5, k) + bytes(16)
            rows.append(struct.pack("<HHIHHI", PADS[0] + q, 1, 4, 8, 0, k * 8))
            frames += b"".join(frame(5 + n % 5, k) for n in range(8))
        lender[off + P.ANIM:] = struct.pack("<h", 32) + frames + struct.pack("<H", 4) + b"".join(rows)
        with tempfile.TemporaryDirectory() as tmp:
            def folder(name, **files):
                os.mkdir(os.path.join(tmp, name))
                for n, b in files.items():
                    with open(os.path.join(tmp, name, "tbmap.json" if n == "json" else "X." + n), "wb") as f:
                        f.write(b)
                return os.path.join(tmp, name)

            def read(ext):
                with open(os.path.join(custom, "X." + ext), "rb") as f:
                    return f.read()
            grass = make_pnd([], water=[20 * 64 + 20])
            between = bytearray(make_pld([20 * 64 + 20]))
            struct.pack_into("<2h", between, 80, 20 * 512 - 16384 + 512, 20 * 512 - 16384 + 512)
            level = dict(PND=grass, PLD=bytes(between), TIM=tim({0: 7}), PTH=bytes(128 * 128))
            folder(P.LENDER, PND=lender, PLD=make_pld(PADS[:1]), TIM=tim({0: 9, 5: 50, 9: 90}))
            folder("0526", **level)
            custom = folder("custom", json=b'{"base": 6, "made_from": 14}', **level)
            self.assertTrue(P.settle_folder(tmp, custom, P.LENDER))
            self.assertEqual(P.without_picture(tmp, custom, P.LENDER), [])
            t = P.pad_tiles(read("PLD"))[0]
            self.assertNotIn(20 * 64 + 20, [t + q for q in P.QUAD])   # not in the water
            colours, *_ = P._tim(read("TIM"))
            self.assertEqual(colours, 2)                              # its own and the pad's
            before = read("PND"), read("PLD"), read("TIM")
            self.assertFalse(P.settle_folder(tmp, custom, P.LENDER))
            self.assertEqual(before, (read("PND"), read("PLD"), read("TIM")))


if __name__ == "__main__":
    unittest.main()
